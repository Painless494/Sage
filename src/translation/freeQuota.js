// ============================================================
// Free-tier guard
// Translation must never cost money. Three layers:
//   1. Provider lock  - translation only ever calls Gemini, only a Flash-Lite
//                       model (see geminiModels.js, providerManager.js).
//   2. Our own budget - stop before the free allowance runs out, leaving headroom
//                       for normal UNAI answers.
//   3. Quota pause    - if Google answers "quota exceeded" anyway, translation
//                       stops until the quota resets (midnight Pacific for the daily
//                       quota, ~1 minute for the per-minute one) and resumes by itself.
// None of this can see your Google billing setup — see docs/MULTILINGUAL.md:
// the API key's project must have NO billing account for a hard $0 guarantee.
// ============================================================
const db = require('../config/db');
const config = require('../config/configManager');
const { CHAT_MODEL, isFreeTranslationModel } = require('../ai/geminiModels');
const { allocations } = require('./allocations');

const PACIFIC = 'America/Los_Angeles';
const DAY_MS = 24 * 60 * 60 * 1000;

// ---------- Pacific-time day boundaries (Gemini's daily quota resets at midnight Pacific) ----------
function pacificParts(date) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: PACIFIC, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  const o = {};
  for (const p of f.formatToParts(date)) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return o;
}
function pacificOffsetMs(date) {
  const p = pacificParts(date);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000;
}
/** UTC milliseconds of the most recent Pacific-time midnight. */
function pacificDayStart(date = new Date()) {
  const p = pacificParts(date);
  const guess = Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0);
  const first = guess - pacificOffsetMs(date);
  return guess - pacificOffsetMs(new Date(first)); // second pass handles the DST-change day
}
/** UTC milliseconds of the next Pacific-time midnight (when the free daily quota resets). */
function nextReset(date = new Date()) {
  return pacificDayStart(new Date(pacificDayStart(date) + 30 * 60 * 60 * 1000));
}
function pacificDayKey(date = new Date()) {
  const p = pacificParts(date);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
const sqliteTs = ms => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const unix = ms => Math.floor(ms / 1000);

// ---------- which model does translation use? ----------
function translationModel() {
  const configured = config.get('translation_model');
  return isFreeTranslationModel(configured) ? configured.trim() : CHAT_MODEL;
}
/** True when translation and chat draw from the same per-model free quota. */
function sharesQuotaWithChat() {
  return translationModel() === CHAT_MODEL;
}

// ---------- quota pauses (persisted so a restart can't make us hammer a dead quota) ----------
const pauses = new Map(); // model -> untilMs
function loadPauses() {
  try {
    const saved = JSON.parse(config.get('quota_pauses') || '{}');
    for (const [model, until] of Object.entries(saved)) if (until > Date.now()) pauses.set(model, until);
  } catch { /* ignore a corrupt value */ }
}
function savePauses() {
  config.set('quota_pauses', JSON.stringify(Object.fromEntries(pauses)));
}
loadPauses();

function pauseUntil(model, untilMs) {
  pauses.set(model, untilMs);
  savePauses();
}
function pausedUntil(model) {
  const until = pauses.get(model) || 0;
  if (until && until <= Date.now()) { pauses.delete(model); savePauses(); return 0; }
  return until;
}
function clearPauses() {
  pauses.clear();
  savePauses();
}

/** Called by providerManager for every failed AI call. Only quota errors matter here. */
function noteError(err) {
  if (!err?.isQuota) return;
  const model = err.model || '*';
  const until = err.quotaKind === 'per_minute' ? Date.now() + 65 * 1000 : nextReset();
  pauseUntil(model, until);
  console.warn(`[UNAI] Free quota reached for ${model} (${err.quotaKind}); translation paused until ${new Date(until).toISOString()}.`);
}

// ---------- usage counting ----------
const TRANSLATION_PURPOSES = ['translate', 'translate_ui', 'translate_write'];

function callsToday() {
  const since = sqliteTs(pacificDayStart());
  const rows = db.global.prepare('SELECT purpose, COUNT(*) AS c FROM api_usage WHERE timestamp >= ? GROUP BY purpose').all(since);
  let translation = 0, chat = 0;
  for (const r of rows) {
    if (TRANSLATION_PURPOSES.includes(r.purpose)) translation += r.c;
    else if (r.purpose !== 'embed') chat += r.c; // embeddings use a different model's quota
  }
  return { translation, chat };
}

/** Requests counted against the bucket translation draws from. */
function budgetUsed() {
  const { translation, chat } = callsToday();
  return sharesQuotaWithChat() ? translation + chat : translation;
}

/**
 * Can a translation call be made right now without risking the free quota?
 *   - paused    : Google said "quota exceeded" -> everything waits for the reset
 *   - budget    : HARD STOP at free_tier_stop_percent (default 90%) of the quota: all translation pauses
 *   - constrained: above free_tier_soft_percent (default 75%) only MANUAL translation continues;
 *                  automatic translation ('auto') stops first so people's own requests keep working
 * @param {'in'|'out'|'auto'} [kind]
 * @returns {{ok: true} | {ok: false, reason: 'paused'|'budget'|'constrained', until: number}}
 */
function availability(kind = 'in') {
  const until = pausedUntil(translationModel());
  if (until) return { ok: false, reason: 'paused', until };

  const a = allocations();
  const used = budgetUsed();
  if (used >= Math.floor(a.quota * a.stopPercent / 100)) return { ok: false, reason: 'budget', until: nextReset() };
  if (kind === 'auto' && used >= Math.floor(a.quota * a.softPercent / 100)) return { ok: false, reason: 'constrained', until: nextReset() };
  return { ok: true };
}

// ---------- daily counters ----------
function bump(field) {
  if (!['cache_hits', 'limit_blocks', 'quota_blocks', 'failures', 'local_skips'].includes(field)) return;
  const day = pacificDayKey();
  const guild = db.currentGuildId() || '0';
  db.global.prepare('INSERT OR IGNORE INTO translation_stats (day, guild_id) VALUES (?, ?)').run(day, guild);
  db.global.prepare(`UPDATE translation_stats SET ${field} = ${field} + 1 WHERE day = ? AND guild_id = ?`).run(day, guild);
}

/** Everything the admin usage view shows. */
function snapshot() {
  const alloc = allocations();
  const budget = alloc.quota;
  const { translation, chat } = callsToday();
  const guild = db.currentGuildId() || '0';
  const day = db.global.prepare('SELECT * FROM translation_stats WHERE day = ? AND guild_id = ?').get(pacificDayKey(), guild) || {};
  const serverToday = db.global.prepare('SELECT COUNT(*) AS c FROM translation_events WHERE ts >= ? AND guild_id = ?').get(pacificDayStart(), guild).c;
  const serverOutToday = db.global.prepare("SELECT COUNT(*) AS c FROM translation_events WHERE ts >= ? AND kind = 'out' AND guild_id = ?").get(pacificDayStart(), guild).c;
  return {
    model: translationModel(), sharesQuota: sharesQuotaWithChat(),
    freeBudget: budget, translationCalls: translation, chatCalls: chat,
    bucketUsed: budgetUsed(), stopAt: Math.floor(budget * alloc.stopPercent / 100), softAt: Math.floor(budget * alloc.softPercent / 100), alloc,
    serverToday, serverOutToday, cacheHits: day.cache_hits || 0, limitBlocks: day.limit_blocks || 0,
    quotaBlocks: day.quota_blocks || 0, failures: day.failures || 0, localSkips: day.local_skips || 0,
    pausedUntil: pausedUntil(translationModel()), resetsAt: nextReset()
  };
}

// ---------- one-time migrations ----------
const FREE_PROFILE = {
  translation_max_chars: '1500', translation_user_hourly_limit: '100', translation_user_daily_limit: '500',
  write_user_hourly_limit: '100', write_user_daily_limit: '500', translation_global_daily_limit: '0', write_global_daily_limit: '0'
};
/** Servers (or a migrated legacy install) created before the free-tier work get the profile once. Per server. */
function applyFreeProfileOnce() {
  if (config.get('free_profile_v1') === 'true') return false;
  for (const [k, v] of Object.entries(FREE_PROFILE)) config.set(k, v);
  config.set('free_profile_v1', 'true');
  config.set('limits_v2', 'true');
  return true;
}

// The first free-tier defaults were very restrictive (4/h, 10/day …). Raise them ONCE, but only where the
// stored value is still exactly the old default, so a limit an admin chose on purpose is never overwritten.
const OLD_TO_NEW = {
  translation_user_hourly_limit: ['4', '100'], translation_user_daily_limit: ['10', '500'],
  write_user_hourly_limit: ['6', '100'], write_user_daily_limit: ['15', '500'],
  translation_global_daily_limit: ['150', '0'], write_global_daily_limit: ['50', '0']
};
function applyLimitsV2Once() {
  if (config.get('limits_v2') === 'true') return false;
  for (const [k, [old, fresh]] of Object.entries(OLD_TO_NEW)) if (String(config.get(k)) === old) config.set(k, fresh);
  config.set('limits_v2', 'true');
  return true;
}
/** Bot-wide: the old per-minute default of 4 becomes 8 (once, and only if untouched). */
function applyGlobalLimitsV2Once() {
  if (config.get('limits_v2_global') === 'true') return false;
  if (String(config.get('translation_rpm_limit')) === '4') config.set('translation_rpm_limit', '8');
  config.set('limits_v2_global', 'true');
  return true;
}
applyGlobalLimitsV2Once();

db.onGuildOpen(() => { applyFreeProfileOnce(); applyLimitsV2Once(); });

module.exports = {
  pacificDayStart, nextReset, pacificDayKey, sqliteTs, unix,
  translationModel, sharesQuotaWithChat,
  pausedUntil, pauseUntil, clearPauses, noteError,
  callsToday, budgetUsed, availability, bump, snapshot, applyFreeProfileOnce, applyLimitsV2Once
};
