// ============================================================
// Translation usage limits — layered, with the free quota as the ultimate limit
//
//   1. Per member (generous): reading 100/hour + 500/24 h; writing 100/hour + 500/24 h
//   2. Fair share: one member can't use more than 25% of the server's daily allocation
//   3. Pool caps (percent of the free quota, see allocations.js): writing; automatic translation
//   4. Server allocation: 60% of the free quota per day (reading + writing + automatic together)
//   5. Bot-wide per-minute cap (extra requests wait a few seconds instead of failing)
//   6. Free-tier guard (freeQuota): quota pause, SOFT limit (automatic translation stops first),
//      HARD stop before the quota runs out
//   + one translation in flight per member
//
// Kinds:  'in' reading (menu, 🌐, /translate) · 'out' writing (/write, Reply, Back-translate)
//         'auto' automatic/background translation (not used by any feature yet; the pool exists so
//         it can never crowd out manual translation)
//
// Every counter is stored in SQLite (member ID, time, kind, server — never text), so nothing resets on
// restart. A slot is reserved BEFORE the AI call and handed back if the call fails on our side.
// ============================================================
const db = require('../config/db');
const config = require('../config/configManager');
const freeQuota = require('./freeQuota');
const { allocations } = require('./allocations');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const inFlight = new Map(); // userId -> event row id

const num = (key, fallback) => Math.max(1, config.getNumber(key) || fallback);
const KEYS = {
  in: { hour: ['translation_user_hourly_limit', 100], day: ['translation_user_daily_limit', 500], counts: ['in', 'auto'] },
  auto: { hour: ['translation_user_hourly_limit', 100], day: ['translation_user_daily_limit', 500], counts: ['in', 'auto'] },
  out: { hour: ['write_user_hourly_limit', 100], day: ['write_user_daily_limit', 500], counts: ['out'] }
};

const marks = list => list.map(() => '?').join(',');
const countSince = (userId, since, kinds) =>
  db.global.prepare(`SELECT COUNT(*) AS c FROM translation_events WHERE discord_id = ? AND ts >= ? AND kind IN (${marks(kinds)})`).get(userId, since, ...kinds).c;
const oldestSince = (userId, since, kinds) =>
  db.global.prepare(`SELECT MIN(ts) AS t FROM translation_events WHERE discord_id = ? AND ts >= ? AND kind IN (${marks(kinds)})`).get(userId, since, ...kinds).t;
const serverCount = (since, guild, kinds) =>
  db.global.prepare(`SELECT COUNT(*) AS c FROM translation_events WHERE ts >= ? AND guild_id = ? AND kind IN (${marks(kinds)})`).get(since, guild, ...kinds).c;
const memberToday = (userId, since, guild) =>
  db.global.prepare('SELECT COUNT(*) AS c FROM translation_events WHERE discord_id = ? AND ts >= ? AND guild_id = ?').get(userId, since, guild).c;

/**
 * @param {string} userId
 * @param {'in'|'out'|'auto'} [kind]
 * @returns {{ok: true} | {ok: false, reason: 'busy'|'paused'|'budget'|'constrained'|'user_hour'|'user_day'|'member_share'|'rpm'|'out_global'|'auto_global'|'global', ...}}
 */
function reserve(userId, kind = 'in') {
  if (inFlight.has(userId)) return { ok: false, reason: 'busy' };

  const free = freeQuota.availability(kind);
  if (!free.ok) return { ok: false, reason: free.reason, until: free.until };

  const now = Date.now();
  db.global.prepare('DELETE FROM translation_events WHERE ts < ?').run(now - 2 * DAY); // housekeeping
  const spec = KEYS[kind];
  const alloc = allocations();
  const guild = db.currentGuildId() || '0';
  const dayStart = freeQuota.pacificDayStart();

  // 1. the member's own generous limits
  const hourLimit = num(spec.hour[0], spec.hour[1]);
  if (countSince(userId, now - HOUR, spec.counts) >= hourLimit) {
    const oldest = oldestSince(userId, now - HOUR, spec.counts);
    return { ok: false, reason: 'user_hour', limit: hourLimit, minutes: Math.max(1, Math.ceil((oldest + HOUR - now) / 60000)) };
  }
  const dayLimit = num(spec.day[0], spec.day[1]);
  if (countSince(userId, now - DAY, spec.counts) >= dayLimit) {
    const oldest = oldestSince(userId, now - DAY, spec.counts);
    return { ok: false, reason: 'user_day', limit: dayLimit, hours: Math.max(1, Math.ceil((oldest + DAY - now) / HOUR)) };
  }

  // 2. fair share of the server's daily allocation (all kinds together) — the real protection against monopolising
  if (memberToday(userId, dayStart, guild) >= alloc.memberShare) {
    return { ok: false, reason: 'member_share', limit: alloc.memberShare, until: freeQuota.nextReset() };
  }

  // 5. bot-wide per-minute cap
  const rpmLimit = num('translation_rpm_limit', 8);
  const lastMinute = db.global.prepare('SELECT COUNT(*) AS c, MIN(ts) AS t FROM translation_events WHERE ts >= ?').get(now - 60 * 1000);
  if (lastMinute.c >= rpmLimit) {
    return { ok: false, reason: 'rpm', seconds: Math.max(2, Math.ceil((lastMinute.t + 60 * 1000 - now) / 1000)) };
  }

  // 3. pool caps (these count INSIDE the server allocation)
  if (kind === 'out' && serverCount(dayStart, guild, ['out']) >= alloc.write) return { ok: false, reason: 'out_global', until: freeQuota.nextReset() };
  if (kind === 'auto' && serverCount(dayStart, guild, ['auto']) >= alloc.auto) return { ok: false, reason: 'auto_global', until: freeQuota.nextReset() };

  // 4. the server allocation covers reading + writing + automatic together
  if (serverCount(dayStart, guild, ['in', 'out', 'auto']) >= alloc.translation) return { ok: false, reason: 'global', until: freeQuota.nextReset() };

  const id = db.global.prepare('INSERT INTO translation_events (discord_id, ts, kind, guild_id) VALUES (?, ?, ?, ?)').run(userId, now, kind, guild).lastInsertRowid;
  inFlight.set(userId, id);
  return { ok: true };
}

let sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const setSleepForTests = fn => { sleep = fn; };

/**
 * Like reserve(), but when only the bot-wide per-minute cap is in the way it waits a few seconds
 * (the member's reply is already "thinking") instead of refusing. Gives up after ~maxWaitSeconds.
 * Returns the result SYNCHRONOUSLY unless it has to wait, so callers that check a shared cache first
 * don't lose their place in line (see translateFlow).
 * @returns {object | Promise<object>}
 */
function reserveOrWait(userId, kind = 'in', { maxWaitSeconds = 20 } = {}) {
  const first = reserve(userId, kind);
  if (first.ok || first.reason !== 'rpm' || first.seconds > maxWaitSeconds) return first;
  return (async () => {
    let waited = 0, r = first;
    while (!r.ok && r.reason === 'rpm' && waited + r.seconds <= maxWaitSeconds) {
      await sleep(r.seconds * 1000 + 250);
      waited += r.seconds;
      r = reserve(userId, kind);
    }
    return r;
  })();
}
const reserveWithWait = async (userId, kind, opts) => reserveOrWait(userId, kind, opts);

/** Ends an attempt. refund=true removes the usage row so a failure on our side is free for the member. */
function release(userId, { refund = false } = {}) {
  const id = inFlight.get(userId);
  inFlight.delete(userId);
  if (refund && id) db.global.prepare('DELETE FROM translation_events WHERE id = ?').run(id);
}

/** Whether a member currently has a translation running (used to ignore reaction spam). */
function isBusy(userId) { return inFlight.has(userId); }

function status(userId) {
  const now = Date.now();
  const dayStart = freeQuota.pacificDayStart();
  const guild = db.currentGuildId() || '0';
  const alloc = allocations();
  const read = KEYS.in, write = KEYS.out;
  return {
    userHour: countSince(userId, now - HOUR, read.counts), userHourLimit: num(read.hour[0], read.hour[1]),
    userDay: countSince(userId, now - DAY, read.counts), userDayLimit: num(read.day[0], read.day[1]),
    outHour: countSince(userId, now - HOUR, write.counts), outHourLimit: num(write.hour[0], write.hour[1]),
    outDay: countSince(userId, now - DAY, write.counts), outDayLimit: num(write.day[0], write.day[1]),
    shareUsed: memberToday(userId, dayStart, guild), shareLimit: alloc.memberShare,
    serverToday: serverCount(dayStart, guild, ['in', 'out', 'auto']), serverLimit: alloc.translation,
    serverOutToday: serverCount(dayStart, guild, ['out']), serverOutLimit: alloc.write,
    serverAutoToday: serverCount(dayStart, guild, ['auto']), serverAutoLimit: alloc.auto,
    alloc
  };
}

module.exports = { reserve, reserveOrWait, reserveWithWait, release, isBusy, status, setSleepForTests };
