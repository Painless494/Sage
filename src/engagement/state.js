// ============================================================
// Engagement state: schedule bookkeeping, posted questions ("events"), answers and the
// points ledger. All plain SQL on the current server's database. No AI.
// ============================================================
const db = require('../config/db');
const tz = require('./tz');
const settings = require('./settings');

// ---------- small key/value state ----------
const getState = name => db.prepare('SELECT value FROM engage_state WHERE name = ?').get(name)?.value ?? null;
const setState = (name, value) => db.prepare('INSERT INTO engage_state (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value').run(name, String(value));
const delState = name => db.prepare('DELETE FROM engage_state WHERE name = ?').run(name);

/** Day / week / month keys in the server's own timezone. */
function periodKeys(ms) {
  const zone = settings.raw('engage_timezone');
  const d = new Date(ms);
  return { day: tz.dayKey(d, zone), week: tz.weekKey(d, zone), month: tz.monthKey(d, zone) };
}

function postsToday(ms) {
  return Number(getState(`posts:${periodKeys(ms).day}`) || 0);
}
function countPost(ms) {
  const key = `posts:${periodKeys(ms).day}`;
  setState(key, Number(getState(key) || 0) + 1);
  db.prepare("DELETE FROM engage_state WHERE name LIKE 'posts:%' AND name != ?").run(key);
  setState('last_any', ms);
}
const lastAnyPost = () => Number(getState('last_any') || 0);

// ---------- events (a posted question) ----------
function createEvent({ feature, key, kind, ownerId = null, channelId = null, revealAt = null, snapshot, now = Date.now() }) {
  return Number(db.prepare(`
    INSERT INTO engage_events (feature, content_key, kind, owner_id, channel_id, posted_at, reveal_at, snapshot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(feature, key, kind, ownerId, channelId, now, revealAt, JSON.stringify(snapshot)).lastInsertRowid);
}
const setEventMessage = (id, channelId, messageId) => db.prepare('UPDATE engage_events SET channel_id = ?, message_id = ? WHERE id = ?').run(channelId, messageId, id);
const deleteEvent = id => { db.prepare('DELETE FROM engage_answers WHERE event_id = ?').run(id); db.prepare('DELETE FROM engage_events WHERE id = ?').run(id); };

function parseEvent(row) {
  return row ? { ...row, snapshot: JSON.parse(row.snapshot) } : null;
}
const getEvent = id => parseEvent(db.prepare('SELECT * FROM engage_events WHERE id = ?').get(id));
const openPublicEvent = feature => parseEvent(db.prepare("SELECT * FROM engage_events WHERE kind = 'public' AND status = 'open' AND feature = ? ORDER BY id DESC LIMIT 1").get(feature));
const latestPublicEvent = feature => parseEvent(db.prepare("SELECT * FROM engage_events WHERE kind = 'public' AND feature = ? ORDER BY id DESC LIMIT 1").get(feature));
const anyOpenPublicEvents = () => db.prepare("SELECT * FROM engage_events WHERE kind = 'public' AND status = 'open' ORDER BY id").all().map(parseEvent);
const dueReveals = now => db.prepare("SELECT * FROM engage_events WHERE kind = 'public' AND status = 'open' AND reveal_at IS NOT NULL AND reveal_at <= ?").all(now).map(parseEvent);
const markRevealed = (id, now) => db.prepare("UPDATE engage_events SET status = 'revealed', revealed_at = ? WHERE id = ? AND status = 'open'").run(now, id).changes > 0;

/** Housekeeping: personal questions live a day; revealed public ones are kept 90 days (scores are kept forever). */
function cleanup(now) {
  const personal = db.prepare("SELECT id FROM engage_events WHERE kind = 'personal' AND posted_at < ?").all(now - 24 * 3600 * 1000);
  const old = db.prepare("SELECT id FROM engage_events WHERE kind = 'public' AND status = 'revealed' AND revealed_at < ?").all(now - 90 * 24 * 3600 * 1000);
  for (const e of [...personal, ...old]) deleteEvent(e.id);
}

// ---------- answers ----------
const getAnswerRow = (eventId, userId) => db.prepare('SELECT * FROM engage_answers WHERE event_id = ? AND user_id = ?').get(eventId, userId);
const solvers = eventId => db.prepare('SELECT user_id FROM engage_answers WHERE event_id = ? AND correct = 1 ORDER BY solved_at, rowid').all(eventId).map(r => r.user_id);
const participantCount = eventId => db.prepare('SELECT COUNT(*) AS c FROM engage_answers WHERE event_id = ?').get(eventId).c;

// ---------- the points ledger ----------
/** Adds points once per (member, award key). @returns {boolean} false if that award already exists */
function award({ userId, feature, points, awardKey, eventId = null, now = Date.now() }) {
  const k = periodKeys(now);
  return db.prepare(`
    INSERT OR IGNORE INTO engage_scores (user_id, feature, points, award_key, event_id, awarded_at, day, week, month)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(userId, feature, points, awardKey, eventId, now, k.day, k.week, k.month).changes > 0;
}
const pointsToday = (userId, feature, now) => db.prepare('SELECT COALESCE(SUM(points), 0) AS p FROM engage_scores WHERE user_id = ? AND feature = ? AND day = ?').get(userId, feature, periodKeys(now).day).p;
const hasAward = (userId, awardKey) => !!db.prepare('SELECT 1 FROM engage_scores WHERE user_id = ? AND award_key = ?').get(userId, awardKey);
const solvedTriviaKeys = userId => new Set(db.prepare("SELECT award_key FROM engage_scores WHERE user_id = ? AND award_key LIKE 'trivia:q:%'").all(userId).map(r => r.award_key.slice('trivia:q:'.length)));

const BOARD_FEATURES = { brain: ['challenge'], trivia: ['trivia'], all: ['challenge', 'trivia'] };
const PERIODS = ['daily', 'weekly', 'monthly', 'overall'];

function periodClause(period, now) {
  const k = periodKeys(now);
  if (period === 'daily') return { sql: 'AND day = ?', args: [k.day] };
  if (period === 'weekly') return { sql: 'AND week = ?', args: [k.week] };
  if (period === 'monthly') return { sql: 'AND month = ?', args: [k.month] };
  return { sql: '', args: [] };
}

/** Top members for a board and period. Ties go to whoever reached the total first. */
function leaderboard({ board = 'all', period = 'overall', limit = 10, now = Date.now(), month = null } = {}) {
  const feats = BOARD_FEATURES[board] || BOARD_FEATURES.all;
  const p = month ? { sql: 'AND month = ?', args: [month] } : periodClause(period, now);
  const marks = feats.map(() => '?').join(',');
  return db.prepare(`
    SELECT user_id, SUM(points) AS points, COUNT(*) AS entries, MAX(awarded_at) AS reached_at
    FROM engage_scores WHERE feature IN (${marks}) ${p.sql}
    GROUP BY user_id HAVING SUM(points) > 0
    ORDER BY points DESC, reached_at ASC LIMIT ?
  `).all(...feats, ...p.args, limit);
}

function rankOf(userId, { board = 'all', period = 'overall', now = Date.now() } = {}) {
  const all = leaderboard({ board, period, limit: 100000, now });
  const i = all.findIndex(r => r.user_id === userId);
  return i === -1 ? null : { rank: i + 1, points: all[i].points, of: all.length };
}

function resetScores(scope, now) {
  if (scope === 'all') return db.prepare('DELETE FROM engage_scores').run().changes;
  return db.prepare('DELETE FROM engage_scores WHERE month = ?').run(periodKeys(now).month).changes;
}

const winnerAnnounced = month => !!db.prepare('SELECT 1 FROM engage_monthly_winners WHERE month = ?').get(month);
const recordWinner = (month, top, now) => db.prepare('INSERT OR IGNORE INTO engage_monthly_winners (month, announced_at, top) VALUES (?, ?, ?)').run(month, now, JSON.stringify(top));

module.exports = {
  getState, setState, delState, periodKeys, postsToday, countPost, lastAnyPost,
  createEvent, setEventMessage, deleteEvent, getEvent, openPublicEvent, latestPublicEvent, anyOpenPublicEvents, dueReveals, markRevealed, cleanup,
  getAnswerRow, solvers, participantCount,
  award, pointsToday, hasAward, solvedTriviaKeys, leaderboard, rankOf, resetScores, winnerAnnounced, recordWinner,
  BOARD_FEATURES, PERIODS
};
