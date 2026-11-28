// ============================================================
// Translation usage limits (cost + fairness protection)
// All counters live in SQLite (translation_events: member ID, time, kind — never
// text), so NOTHING resets when the bot restarts. Two kinds of use:
//   'in'  — reading: Apps → Translate Message, 🌐 reaction, /translate
//   'out' — writing: /write, Reply in their language, and Back-translate
//
//   per member, incoming : N per rolling hour and M per rolling 24 hours
//   per member, outgoing : own pool (default 6/hour, 15/day)
//   server, outgoing     : own daily pool (default 50/day) — carved OUT of the overall cap
//   server, everything   : overall daily cap (default 150, Pacific-time day), per-minute cap
//   free-tier guard      : quota pause + 90% budget stop (freeQuota)
//   one translation in flight per member
// The outgoing pool never adds to the overall cap: outgoing + incoming together can
// never exceed it, and outgoing can never exceed its own share. A slot is reserved
// BEFORE the AI call and handed back if the call fails on our side.
// ============================================================
const db = require('../config/db');
const config = require('../config/configManager');
const freeQuota = require('./freeQuota');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const inFlight = new Map(); // userId -> event row id

const num = (key, fallback) => Math.max(1, config.getNumber(key) || fallback);
const countSince = (userId, since, kind) =>
  db.prepare('SELECT COUNT(*) AS c FROM translation_events WHERE discord_id = ? AND ts >= ? AND kind = ?').get(userId, since, kind).c;
const oldestSince = (userId, since, kind) =>
  db.prepare('SELECT MIN(ts) AS t FROM translation_events WHERE discord_id = ? AND ts >= ? AND kind = ?').get(userId, since, kind).t;

const KEYS = {
  in: { hour: ['translation_user_hourly_limit', 4], day: ['translation_user_daily_limit', 10] },
  out: { hour: ['write_user_hourly_limit', 6], day: ['write_user_daily_limit', 15] }
};

/**
 * @param {string} userId
 * @param {'in'|'out'} [kind]
 * @returns {{ok: true} | {ok: false, reason: 'busy'|'paused'|'budget'|'user_hour'|'user_day'|'rpm'|'out_global'|'global', ...}}
 */
function reserve(userId, kind = 'in') {
  if (inFlight.has(userId)) return { ok: false, reason: 'busy' };

  const free = freeQuota.availability();
  if (!free.ok) return { ok: false, reason: free.reason, until: free.until };

  const now = Date.now();
  db.prepare('DELETE FROM translation_events WHERE ts < ?').run(now - 2 * DAY); // housekeeping

  const [hourKey, hourDefault] = KEYS[kind].hour;
  const hourLimit = num(hourKey, hourDefault);
  if (countSince(userId, now - HOUR, kind) >= hourLimit) {
    const oldest = oldestSince(userId, now - HOUR, kind);
    return { ok: false, reason: 'user_hour', limit: hourLimit, minutes: Math.max(1, Math.ceil((oldest + HOUR - now) / 60000)) };
  }
  const [dayKey, dayDefault] = KEYS[kind].day;
  const dayLimit = num(dayKey, dayDefault);
  if (countSince(userId, now - DAY, kind) >= dayLimit) {
    const oldest = oldestSince(userId, now - DAY, kind);
    return { ok: false, reason: 'user_day', limit: dayLimit, hours: Math.max(1, Math.ceil((oldest + DAY - now) / HOUR)) };
  }

  const rpmLimit = num('translation_rpm_limit', 4);
  const lastMinute = db.prepare('SELECT COUNT(*) AS c, MIN(ts) AS t FROM translation_events WHERE ts >= ?').get(now - 60 * 1000);
  if (lastMinute.c >= rpmLimit) {
    return { ok: false, reason: 'rpm', seconds: Math.max(5, Math.ceil((lastMinute.t + 60 * 1000 - now) / 1000)) };
  }

  const dayStart = freeQuota.pacificDayStart();
  if (kind === 'out') {
    const outToday = db.prepare("SELECT COUNT(*) AS c FROM translation_events WHERE ts >= ? AND kind = 'out'").get(dayStart).c;
    if (outToday >= num('write_global_daily_limit', 50)) return { ok: false, reason: 'out_global', until: freeQuota.nextReset() };
  }

  // The overall cap covers incoming AND outgoing together.
  const today = db.prepare('SELECT COUNT(*) AS c FROM translation_events WHERE ts >= ?').get(dayStart).c;
  if (today >= num('translation_global_daily_limit', 150)) return { ok: false, reason: 'global', until: freeQuota.nextReset() };

  const id = db.prepare('INSERT INTO translation_events (discord_id, ts, kind) VALUES (?, ?, ?)').run(userId, now, kind).lastInsertRowid;
  inFlight.set(userId, id);
  return { ok: true };
}

/** Ends an attempt. refund=true removes the usage row so a failure on our side is free for the member. */
function release(userId, { refund = false } = {}) {
  const id = inFlight.get(userId);
  inFlight.delete(userId);
  if (refund && id) db.prepare('DELETE FROM translation_events WHERE id = ?').run(id);
}

/** Whether a member currently has a translation running (used to ignore reaction spam). */
function isBusy(userId) { return inFlight.has(userId); }

function status(userId) {
  const now = Date.now();
  const dayStart = freeQuota.pacificDayStart();
  return {
    userHour: countSince(userId, now - HOUR, 'in'), userHourLimit: num('translation_user_hourly_limit', 4),
    userDay: countSince(userId, now - DAY, 'in'), userDayLimit: num('translation_user_daily_limit', 10),
    outHour: countSince(userId, now - HOUR, 'out'), outHourLimit: num('write_user_hourly_limit', 6),
    outDay: countSince(userId, now - DAY, 'out'), outDayLimit: num('write_user_daily_limit', 15),
    serverToday: db.prepare('SELECT COUNT(*) AS c FROM translation_events WHERE ts >= ?').get(dayStart).c,
    serverLimit: num('translation_global_daily_limit', 150),
    serverOutToday: db.prepare("SELECT COUNT(*) AS c FROM translation_events WHERE ts >= ? AND kind = 'out'").get(dayStart).c,
    serverOutLimit: num('write_global_daily_limit', 50)
  };
}

module.exports = { reserve, release, isBusy, status };
