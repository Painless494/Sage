// ============================================================
// Content library for the engagement module (local; no AI anywhere).
//
//   built-in items   - src/engagement/content/*.js (ship with the bot; admins can
//                      switch individual ones off per server)
//   custom items     - added by a server's admins with /engage content …, stored in
//                      that server's own database; no rebuild or redeploy needed
//
// A "pool" is built-in + custom, minus anything switched off. Picking avoids
// repeating recent items, and can be limited to chosen categories.
// Keys: built-in  b:<feature>:<id>      custom  c:<row id>
// ============================================================
const db = require('../config/db');

const FEATURES = ['joke', 'challenge', 'fact', 'word', 'trivia'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];

const CATEGORIES = {
  joke: ['politics_war', 'alliance', 'diplomacy', 'economics', 'military', 'tech', 'general'],
  challenge: ['logic', 'riddle', 'math', 'lateral', 'general', 'history', 'geography', 'science', 'pnw', 'strategy'],
  fact: ['history', 'science', 'geography', 'economics', 'language', 'technology', 'psychology', 'military_history', 'political_systems', 'general'],
  word: ['advanced_english', 'diplomacy', 'academic', 'political', 'foreign', 'misused'],
  trivia: ['tun', 'constitution', 'institutions', 'history', 'pnw_mechanics', 'general']
};

// ---------- built-in content ----------
const pad = n => String(n).padStart(3, '0');
const prefix = { joke: 'j', challenge: 'c', fact: 'f', word: 'w' };

function loadBuiltin() {
  const out = { joke: [], challenge: [], fact: [], word: [], trivia: [] };
  require('./content/jokes').forEach(([category, text], i) => out.joke.push({ key: `b:joke:${prefix.joke}${pad(i + 1)}`, feature: 'joke', category, data: { text }, source: 'builtin' }));
  require('./content/challenges').forEach((c, i) => out.challenge.push({ key: `b:challenge:${prefix.challenge}${pad(i + 1)}`, feature: 'challenge', category: c.category, data: { ...c }, source: 'builtin' }));
  require('./content/facts').forEach(([category, text, note], i) => out.fact.push({ key: `b:fact:${prefix.fact}${pad(i + 1)}`, feature: 'fact', category, data: { text, note: note || '' }, source: 'builtin' }));
  require('./content/words').forEach((w, i) => out.word.push({ key: `b:word:${prefix.word}${pad(i + 1)}`, feature: 'word', category: w.category, data: { ...w }, source: 'builtin' }));
  return out;
}
const BUILTIN = loadBuiltin();   // trivia has none: TUN content must come from the server's own admins

// ---------- validation (shared by the forms, imports and the tests) ----------
const clean = (v, max) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
const categoryOk = c => /^[a-z][a-z0-9_]{1,29}$/.test(c);
const list = (v, max, itemMax) => (Array.isArray(v) ? v : String(v ?? '').split(/\n|;/)).map(x => clean(x, itemMax)).filter(Boolean).slice(0, max);

/**
 * Checks and normalises one item. Never trusts its input.
 * @returns {{ok: true, category: string, data: object} | {ok: false, error: string}}
 */
function validate(feature, input) {
  if (!FEATURES.includes(feature)) return { ok: false, error: `Unknown feature "${feature}".` };
  const category = clean(input.category || 'general', 30).toLowerCase().replace(/[\s-]+/g, '_');
  if (!categoryOk(category)) return { ok: false, error: 'Category must be letters, numbers or underscores (e.g. diplomacy).' };

  switch (feature) {
    case 'joke': {
      const text = clean(input.text, 500);
      if (text.length < 8) return { ok: false, error: 'The joke is too short.' };
      return { ok: true, category, data: { text } };
    }
    case 'fact': {
      const text = clean(input.text, 600);
      if (text.length < 15) return { ok: false, error: 'The fact is too short.' };
      return { ok: true, category, data: { text, note: clean(input.note, 200) } };
    }
    case 'word': {
      const word = clean(input.word, 60), definition = clean(input.definition, 400), example = clean(input.example, 300);
      if (!word || !definition || !example) return { ok: false, error: 'A word needs the word, a definition and an example sentence.' };
      return { ok: true, category, data: { word, pos: clean(input.pos || 'word', 30), pron: clean(input.pron, 60), definition, example } };
    }
    case 'challenge':
    case 'trivia': {
      const question = clean(input.question, 600);
      if (question.length < 10) return { ok: false, error: 'The question is too short.' };
      const explanation = clean(input.explanation, 600);
      const difficulty = DIFFICULTIES.includes(String(input.difficulty || 'medium').toLowerCase()) ? String(input.difficulty || 'medium').toLowerCase() : null;
      if (!difficulty) return { ok: false, error: 'Difficulty must be easy, medium or hard.' };
      const choices = list(input.choices, 5, 200);
      const answers = list(input.answers, 10, 100);
      if (choices.length === 1) return { ok: false, error: 'Multiple choice needs at least two choices (put the correct one first).' };
      if (choices.length === 0 && answers.length === 0) return { ok: false, error: 'Give either accepted answers, or two or more choices (correct one first).' };
      if (new Set(choices.map(c => c.toLowerCase())).size !== choices.length) return { ok: false, error: 'Choices must all be different.' };
      const data = { question, explanation, difficulty };
      if (choices.length) data.choices = choices; else data.answers = answers;
      if (feature === 'trivia') data.context = clean(input.context, 160);
      return { ok: true, category, data };
    }
  }
}

// ---------- custom items ----------
function parseRow(row) {
  return { key: `c:${row.id}`, feature: row.feature, category: row.category, data: JSON.parse(row.data), source: 'custom', enabled: !!row.enabled, id: row.id };
}

function addCustom(feature, input, userId) {
  const v = validate(feature, input);
  if (!v.ok) return v;
  const count = db.prepare('SELECT COUNT(*) AS c FROM engage_content').get().c;
  if (count >= 5000) return { ok: false, error: 'This server has reached the limit of 5,000 custom items.' };
  const id = db.prepare('INSERT INTO engage_content (feature, category, data, added_by) VALUES (?, ?, ?, ?)').run(feature, v.category, JSON.stringify(v.data), userId || null).lastInsertRowid;
  return { ok: true, key: `c:${id}`, id };
}

function updateCustom(id, input) {
  const row = db.prepare('SELECT * FROM engage_content WHERE id = ?').get(id);
  if (!row) return { ok: false, error: 'No such custom item.' };
  const v = validate(row.feature, input);
  if (!v.ok) return v;
  db.prepare("UPDATE engage_content SET category = ?, data = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(v.category, JSON.stringify(v.data), id);
  return { ok: true };
}

function removeCustom(id) {
  return db.prepare('DELETE FROM engage_content WHERE id = ?').run(id).changes > 0;
}

function builtinEnabled(key) {
  const r = db.prepare('SELECT enabled FROM engage_builtin_state WHERE key = ?').get(key);
  return r ? !!r.enabled : true;
}

/** Switches any item (built-in or custom) on or off. @returns {boolean} false if it doesn't exist */
function setEnabled(key, enabled) {
  if (key.startsWith('c:')) {
    return db.prepare('UPDATE engage_content SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, Number(key.slice(2))).changes > 0;
  }
  if (!getBuiltin(key)) return false;
  db.prepare('INSERT INTO engage_builtin_state (key, enabled) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET enabled = excluded.enabled').run(key, enabled ? 1 : 0);
  return true;
}

function getBuiltin(key) {
  const m = /^b:([a-z]+):/.exec(key);
  return m && BUILTIN[m[1]] ? BUILTIN[m[1]].find(i => i.key === key) || null : null;
}

/** Any item by key, built-in or custom, with its enabled state. */
function getByKey(key) {
  if (key.startsWith('c:')) {
    const row = db.prepare('SELECT * FROM engage_content WHERE id = ?').get(Number(key.slice(2)));
    return row ? parseRow(row) : null;
  }
  const b = getBuiltin(key);
  return b ? { ...b, enabled: builtinEnabled(key) } : null;
}

// ---------- pools and picking ----------
function pool(feature, { categories = [] } = {}) {
  const items = [];
  const off = new Set(db.prepare('SELECT key FROM engage_builtin_state WHERE enabled = 0').all().map(r => r.key));
  for (const b of BUILTIN[feature] || []) if (!off.has(b.key)) items.push(b);
  for (const row of db.prepare('SELECT * FROM engage_content WHERE feature = ? AND enabled = 1').all(feature)) items.push(parseRow(row));
  return categories.length ? items.filter(i => categories.includes(i.category)) : items;
}

function recordPosted(feature, key, now = Date.now()) {
  db.prepare('INSERT INTO engage_history (feature, content_key, posted_at) VALUES (?, ?, ?)').run(feature, key, now);
  db.prepare('DELETE FROM engage_history WHERE feature = ? AND id NOT IN (SELECT id FROM engage_history WHERE feature = ? ORDER BY id DESC LIMIT 500)').run(feature, feature);
}

/**
 * Picks a random item that hasn't been used recently.
 * @param {string} feature
 * @param {{categories?: string[], window?: number, exclude?: Set<string>, rng?: () => number}} [opts]
 *   window - don't repeat any of the last N used items (capped so something is always left)
 *   exclude - extra keys to skip (e.g. questions a member already solved)
 * @returns {object|null} null only when the pool is empty
 */
function pick(feature, { categories = [], window = 40, exclude = new Set(), rng = Math.random } = {}) {
  let items = pool(feature, { categories });
  if (items.length === 0 && categories.length) items = pool(feature); // a category filter that matches nothing falls back to everything
  items = items.filter(i => !exclude.has(i.key));
  if (items.length === 0) return null;

  const keep = Math.min(window, items.length - 1);
  if (keep > 0) {
    const recent = db.prepare('SELECT content_key FROM engage_history WHERE feature = ? ORDER BY id DESC LIMIT ?').all(feature, keep).map(r => r.content_key);
    const recentSet = new Set(recent);
    const fresh = items.filter(i => !recentSet.has(i.key));
    if (fresh.length) items = fresh;
  }
  return items[Math.floor(rng() * items.length)];
}

function counts(feature) {
  const builtin = (BUILTIN[feature] || []).length;
  const off = db.prepare("SELECT key FROM engage_builtin_state WHERE enabled = 0 AND key LIKE ?").all(`b:${feature}:%`).length;
  const custom = db.prepare('SELECT COUNT(*) AS c FROM engage_content WHERE feature = ?').get(feature).c;
  return { builtin, builtinOff: off, custom, active: pool(feature).length };
}

function listCustom(feature, { offset = 0, limit = 10 } = {}) {
  const total = db.prepare('SELECT COUNT(*) AS c FROM engage_content WHERE feature = ?').get(feature).c;
  const rows = db.prepare('SELECT * FROM engage_content WHERE feature = ? ORDER BY id DESC LIMIT ? OFFSET ?').all(feature, limit, offset).map(parseRow);
  return { total, rows };
}

// ---------- export / import ----------
function exportCustom() {
  const rows = db.prepare('SELECT * FROM engage_content ORDER BY id').all().map(parseRow);
  return {
    version: 1,
    note: 'UNAI engagement content. Edit and re-import with /engage content import. Remove the "_example" flag from entries you want imported.',
    items: rows.map(r => ({ feature: r.feature, category: r.category, enabled: r.enabled, ...r.data }))
  };
}

function importItems(json, userId) {
  if (!json || !Array.isArray(json.items)) return { ok: false, error: 'The file must look like {"items": [ … ]}.' };
  if (json.items.length > 500) return { ok: false, error: 'At most 500 items can be imported at once.' };
  let added = 0;
  const skipped = [];
  const run = db.transaction(() => {
    json.items.forEach((item, i) => {
      if (!item || typeof item !== 'object' || item._example) { skipped.push(`#${i + 1}: example or empty entry`); return; }
      const res = addCustom(String(item.feature || '').toLowerCase(), item, userId);
      if (res.ok) { added++; if (item.enabled === false) setEnabled(res.key, false); }
      else skipped.push(`#${i + 1}: ${res.error}`);
    });
  });
  run();
  return { ok: true, added, skipped };
}

module.exports = {
  FEATURES, CATEGORIES, DIFFICULTIES, BUILTIN,
  validate, addCustom, updateCustom, removeCustom, setEnabled, getByKey,
  pool, pick, recordPosted, counts, listCustom, exportCustom, importItems
};
