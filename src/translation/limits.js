// ============================================================
// Translation usage limits (abuse + cost protection)
//   - per member: N translations per rolling hour (in memory —
//     resets on restart, same as the existing cooldowns)
//   - whole server: N translations per UTC day. Seeded from the
//     api_usage table on first use each day so a restart can't be
//     used to reset the budget.
//   - one translation in flight per member at a time
//   - hard cap on characters per request
// Only the *count* of requests is tracked. No message text,
// ever. Usage is only counted when a translation is attempted.
// ============================================================
const db = require('../config/db');
const configManager = require('../config/configManager');

const HOUR_MS = 60 * 60 * 1000;
const perUser = new Map();   // userId -> [timestamps]
const inFlight = new Set();  // userIds
let day = null;
let dayCount = 0;

function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

function globalCountToday() {
  const today = utcDay();
  if (day !== today) {
    day = today;
    // Seed from what's already been logged today (covers restarts).
    dayCount = db.prepare("SELECT COUNT(*) AS c FROM api_usage WHERE purpose = 'translate' AND timestamp >= date('now')").get().c;
  }
  return dayCount;
}

function recent(userId) {
  const now = Date.now();
  const list = (perUser.get(userId) || []).filter(t => now - t < HOUR_MS);
  perUser.set(userId, list);
  return list;
}

/**
 * Checks limits and, if allowed, reserves a slot (counts it and marks the
 * member as in flight). Call release() when the attempt ends.
 * @returns {{ok: true} | {ok: false, reason: 'busy'|'user'|'global', limit?: number, minutes?: number}}
 */
function reserve(userId) {
  if (inFlight.has(userId)) return { ok: false, reason: 'busy' };

  const userLimit = Math.max(1, configManager.getNumber('translation_user_hourly_limit') || 20);
  const list = recent(userId);
  if (list.length >= userLimit) {
    const minutes = Math.max(1, Math.ceil((list[0] + HOUR_MS - Date.now()) / 60000));
    return { ok: false, reason: 'user', limit: userLimit, minutes };
  }

  const globalLimit = Math.max(1, configManager.getNumber('translation_global_daily_limit') || 500);
  if (globalCountToday() >= globalLimit) return { ok: false, reason: 'global' };

  list.push(Date.now());
  dayCount++;
  inFlight.add(userId);
  return { ok: true };
}

/** Ends an attempt. Pass refund=true if it failed on our side so the member isn't charged for it. */
function release(userId, { refund = false } = {}) {
  inFlight.delete(userId);
  if (refund) {
    const list = perUser.get(userId);
    if (list && list.length) list.pop();
    if (dayCount > 0) dayCount--;
  }
}

function status(userId) {
  const userLimit = Math.max(1, configManager.getNumber('translation_user_hourly_limit') || 20);
  const globalLimit = Math.max(1, configManager.getNumber('translation_global_daily_limit') || 500);
  return {
    userUsed: recent(userId).length,
    userLimit,
    globalUsed: globalCountToday(),
    globalLimit
  };
}

module.exports = { reserve, release, status };
