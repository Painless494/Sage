// ============================================================
// Playing the question games (Daily Brain Challenge, TUN Trivia).
// Everything that decides an outcome — correctness, attempts, points, who solved —
// happens here on the server, synchronously, in one database transaction. Buttons and
// forms only carry "which event, which choice / what text"; they never carry results.
// ============================================================
const db = require('../config/db');
const settings = require('./settings');
const answers = require('./answers');
const state = require('./state');
const store = require('./contentStore');

const SLOW_MS = 3000;               // minimum gap between a member's attempts on one question
const PERSONAL_LIFETIME_MS = 30 * 60 * 1000;
const MAX_TEXT = 200;

function shuffle(array, rng = Math.random) {
  const a = [...array];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const pointsFor = difficulty => settings.get(`engage_points_${['easy', 'medium', 'hard'].includes(difficulty) ? difficulty : 'medium'}`);

/** Freezes a content item into the question that will be asked (the answers stay on the server). */
function buildSnapshot(feature, item, rng = Math.random) {
  const d = item.data;
  const snap = {
    feature, key: item.key, category: item.category, difficulty: d.difficulty || 'medium', question: d.question,
    explanation: d.explanation || '', context: d.context || '', points: pointsFor(d.difficulty || 'medium'),
    status: d.status || '', as_of: d.as_of || '', source: d.source || ''
  };
  if (d.choices && d.choices.length) {
    const order = shuffle(d.choices.map((text, i) => ({ text, correct: i === 0 })), rng);
    snap.mode = 'choice';
    snap.choices = order.map(o => o.text);
    snap.correctIndex = order.findIndex(o => o.correct);
    snap.maxAttempts = 1;                         // multiple choice: one guess, or it could be brute-forced
  } else {
    snap.mode = 'text';
    snap.answers = d.answers;
    snap.maxAttempts = settings.get('engage_challenge_max_attempts');
  }
  return snap;
}

/** Opens a question: records it, and remembers the content as used. */
function openEvent({ feature, item, kind, ownerId = null, channelId = null, now = Date.now(), rng = Math.random }) {
  const snapshot = buildSnapshot(feature, item, rng);
  let revealAt = null;
  if (kind === 'public') revealAt = now + settings.get(feature === 'trivia' ? 'engage_trivia_reveal_hours' : 'engage_challenge_reveal_hours') * 3600 * 1000;
  else revealAt = now + PERSONAL_LIFETIME_MS;
  const id = state.createEvent({ feature, key: item.key, kind, ownerId, channelId, revealAt, snapshot, now });
  store.recordPosted(feature, item.key, now);
  return { id, snapshot, revealAt };
}

/**
 * Judges and scores one attempt. Synchronous, so two clicks can never both score.
 * @param {{eventId: number, userId: string, choiceIndex?: number, text?: string, now?: number}} args
 * @returns {{status: 'correct'|'wrong'|'solved'|'locked'|'slow'|'closed'|'missing'|'not_owner'|'bad_input', ...}}
 */
function submitAnswer({ eventId, userId, choiceIndex, text, now = Date.now() }) {
  return db.transaction(() => {
    const event = state.getEvent(eventId);
    if (!event) return { status: 'missing' };
    const snap = event.snapshot;
    if (event.status !== 'open' || (event.reveal_at && now > event.reveal_at)) return { status: 'closed', event };
    if (event.kind === 'personal' && event.owner_id !== userId) return { status: 'not_owner' };

    const row = state.getAnswerRow(eventId, userId) || { attempts: 0, correct: 0, last_attempt_at: null };
    if (row.correct) return { status: 'solved', event };
    if (row.attempts >= snap.maxAttempts) return { status: 'locked', event };
    if (row.last_attempt_at && now - row.last_attempt_at < SLOW_MS) return { status: 'slow', event };

    // Validate the submission before it can cost an attempt.
    let isCorrect;
    if (snap.mode === 'choice') {
      if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= snap.choices.length) return { status: 'bad_input', event };
      isCorrect = choiceIndex === snap.correctIndex;
    } else {
      const t = String(text ?? '').trim();
      if (!t || t.length > MAX_TEXT) return { status: 'bad_input', event };
      isCorrect = answers.matches(t, snap.answers, { typoTolerance: settings.get('engage_typo_tolerance') });
    }

    const attempts = row.attempts + 1;
    db.prepare(`
      INSERT INTO engage_answers (event_id, user_id, attempts, correct, last_attempt_at, solved_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(event_id, user_id) DO UPDATE SET attempts = excluded.attempts, correct = excluded.correct, last_attempt_at = excluded.last_attempt_at, solved_at = excluded.solved_at
    `).run(eventId, userId, attempts, isCorrect ? 1 : 0, now, isCorrect ? now : null);

    if (!isCorrect) return { status: 'wrong', attemptsLeft: snap.maxAttempts - attempts, event };

    // ----- scoring (each award key can only ever be granted once per member) -----
    let points = snap.points, bonus = 0, capped = false;
    const first = event.kind === 'public' && state.solvers(eventId).length === 1; // this member is the only solver so far
    if (first) { bonus = settings.get('engage_first_solver_bonus'); points += bonus; }

    let awardKey;
    if (event.kind === 'public') awardKey = `${event.feature}:event:${eventId}`;
    else {
      awardKey = `trivia:q:${event.content_key}`;                     // a personal question pays once, ever
      const cap = settings.get('engage_trivia_daily_cap');
      const room = Math.max(0, cap - state.pointsToday(userId, 'trivia', now));
      if (points > room) { points = room; capped = true; }
    }
    let awarded = 0, alreadyScored = false;
    if (points > 0) {
      if (state.award({ userId, feature: event.feature, points, awardKey, eventId, now })) awarded = points;
      else alreadyScored = true;                                       // this exact award was already granted
    }
    return { status: 'correct', points: awarded, bonus: awarded ? bonus : 0, first, capped, alreadyScored, event };
  })();
}

/** Closes a public question and gathers what the reveal needs. @returns {null | {event, solvers, participants}} */
function closeEvent(eventId, now = Date.now()) {
  const event = state.getEvent(eventId);
  if (!event || !state.markRevealed(eventId, now)) return null;
  return { event: { ...event, status: 'revealed', revealed_at: now }, solvers: state.solvers(eventId), participants: state.participantCount(eventId) };
}

module.exports = { buildSnapshot, openEvent, submitAnswer, closeEvent, shuffle, pointsFor, SLOW_MS, PERSONAL_LIFETIME_MS };
