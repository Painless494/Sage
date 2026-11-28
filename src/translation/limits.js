// ============================================================
// Translation usage limits (cost + fairness protection)
// All counters live in SQLite (translation_events: member ID + timestamp only,
// never text), so NOTHING resets when the bot restarts:
//   - per member: N per rolling hour and M per rolling 24 hours
//   - whole server: P per Pacific-time day (when Gemini's free quota resets)
//   - whole server: R per minute (free tiers cap requests/minute)
//   - the free-tier guard (freeQuota): quota pause + 90% budget stop
//   - one translation in flight per member
// A slot is reserved BEFORE the AI call and handed back (refund) if the call
// fails on our side, so errors never cost a member their allowance.
// ============================================================
const db = require('../config/db');
const config = require('../config/configManager');
const freeQuota = require('./freeQuota');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const inFlight = new Map(); // userId -> event row id

const num = (key, fallback) => Math.max(1, config.getNumber(key) || fallback);
const countSince = (userId, since) =>
  db.prepare('SELECT COUNT(*) AS c FROM translation_events WHERE discord_id = ? AND ts >= ?').get(userId, since).c;
const oldestSince = (userId, since) =>
  db.prepare('SELECT MIN(ts) AS t FROM translation_events WHERE discord_id = ? AND ts >= ?').get(userId, since).t;

/**
 * @returns {{ok: true} | {ok: false, reason: 'busy'|'paused'|'budget'|'user_hour'|'user_day'|'rpm'|'global', ...}}
 */
function reserve(userId) {
  if (inFlight.has(userId)) return { ok: false, reason: 'busy' };

  const free = freeQuota.availability();
  if (!free.ok) return { ok: false, reason: free.reason, until: free.until };

  const now = Date.now();
  db.prepare('DELETE FROM translation_events WHERE ts < ?').run(now - 2 * DAY); // housekeeping

  const hourLimit = num('translation_user_hourly_limit', 4);
  if (countSince(userId, now - HOUR) >= hourLimit) {
    const oldest = oldestSince(userId, now - HOUR);
    return { ok: false, reason: 'user_hour', limit: hourLimit, minutes: Math.max(1, Math.ceil((oldest + HOUR - now) / 60000)) };
  }
  const dayLimit = num('translation_user_daily_limit', 10);
  if (countSince(userId, now - DAY) >= dayLimit) {
    const oldest = oldestSince(userId, now - DAY);
    return { ok: false, reason: 'user_day', limit: dayLimit, hours: Math.max(1, Math.ceil((oldest + DAY - now) / HOUR)) };
  }

  const rpmLimit = num('translation_rpm_limit', 4);
  const lastMinute = db.prepare('SELECT COUNT(*) AS c, MIN(ts) AS t FROM translation_events WHERE ts >= ?').get(now - 60 * 1000);
  if (lastMinute.c >= rpmLimit) {
    return { ok: false, reason: 'rpm', seconds: Math.max(5, Math.ceil((lastMinute.t + 60 * 1000 - now) / 1000)) };
  }

  const globalLimit = num('translation_global_daily_limit', 150);
  const today = db.prepare('SELECT COUNT(*) AS c FROM translation_events WHERE ts >= ?').get(freeQuota.pacificDayStart()).c;
  if (today >= globalLimit) return { ok: false, reason: 'global', until: freeQuota.nextReset() };

  const id = db.prepare('INSERT INTO translation_events (discord_id, ts) VALUES (?, ?)').run(userId, now).lastInsertRowid;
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
  return {
    userHour: countSince(userId, now - HOUR), userHourLimit: num('translation_user_hourly_limit', 4),
    userDay: countSince(userId, now - DAY), userDayLimit: num('translation_user_daily_limit', 10),
    serverToday: db.prepare('SELECT COUNT(*) AS c FROM translation_events WHERE ts >= ?').get(freeQuota.pacificDayStart()).c,
    serverLimit: num('translation_global_daily_limit', 150)
  };
}

module.exports = { reserve, release, isBusy, status };
