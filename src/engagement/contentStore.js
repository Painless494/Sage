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
const crypto = require('crypto');
const db = require('../config/db');
const settings = require('./settings');

const FEATURES = ['joke', 'challenge', 'fact', 'word', 'trivia'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];

// How a fact relates to the alliance's records. Every TUN fact and trivia question must say which:
//   current    in force now (a provision, policy or standard that applies today)
//   event      something that actually took place (a decision, treaty, war, milestone)
//   historical describes how things used to be, shown as history
//   superseded a provision or policy that a later version replaced
//   proposed   put forward but never formally adopted
const STATUSES = ['current', 'event', 'historical', 'superseded', 'proposed'];

const CATEGORIES = {
  joke: ['politics_war', 'alliance', 'diplomacy', 'economics', 'military', 'tech', 'general', 'tun'],
  challenge: ['logic', 'riddle', 'math', 'lateral', 'general', 'history', 'geography', 'science', 'pnw', 'strategy', 'economics', 'governance', 'military'],
  fact: ['history', 'science', 'geography', 'economics', 'language', 'technology', 'psychology', 'military_history', 'political_systems', 'general',
    'tun', 'constitution', 'institutions', 'treaties', 'military_standards', 'economy', 'policy'],   // the last seven are for your own, document-based facts
  word: ['advanced_english', 'diplomacy', 'academic', 'political', 'foreign', 'misused', 'administrative', 'economic', 'military'],
  trivia: ['tun', 'constitution', 'institutions', 'history', 'pnw_mechanics', 'general', 'treaties', 'policy', 'military_standards', 'economy']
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

const PROVENANCE_KEYS = ['source_doc', 'source_hash', 'source_excerpt', 'source_scope', 'source_version', 'visibility', 'stale'];

/**
 * Source, status and as-of date. Required for TUN facts and trivia: each item must say where it comes
 * from and whether it is current, an event, historical, superseded or a never-adopted proposal, so it
 * can be verified (and re-verified) later and never presents history as current policy.
 */
function provenance(input, required) {
  const source = clean(input.source || input.note, 200);
  const status = String(input.status || '').trim().toLowerCase();
  if (required && source.length < 3) return { ok: false, error: 'Give the source (document and section, e.g. "Constitution, Art. IV §2, v3.1").' };
  if (required && !status) return { ok: false, error: `State whether this is ${STATUSES.join(', ')}.` };
  if (status && !STATUSES.includes(status)) return { ok: false, error: `Status must be one of: ${STATUSES.join(', ')}.` };
  const asOf = clean(input.as_of, 40);
  const data = {};
  if (source) data.source = source;
  if (status) data.status = status;
  if (asOf) data.as_of = asOf;
  if (input.source_doc) {
    const id = Number(input.source_doc);
    if (!Number.isInteger(id) || id < 1) return { ok: false, error: 'Bad source document id.' };
    data.source_doc = id;
    for (const k of ['source_hash', 'source_excerpt', 'source_scope', 'source_version', 'visibility']) if (input[k]) data[k] = clean(input[k], k === 'source_excerpt' ? 320 : 64);
  }
  return { ok: true, data };
}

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
      const prov = provenance(input, true);
      if (!prov.ok) return prov;
      return { ok: true, category, data: { text, ...prov.data } };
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
      if (feature === 'trivia') {
        const prov = provenance(input, true);
        if (!prov.ok) return prov;
        Object.assign(data, prov.data);
        if (input.context) data.context = clean(input.context, 160);
      } else if (input.source || input.status) {
        const prov = provenance(input, false);
        if (!prov.ok) return prov;
        Object.assign(data, prov.data);
      }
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
  const prev = JSON.parse(row.data);
  const merged = { ...input };
  for (const k of PROVENANCE_KEYS) if (merged[k] === undefined && prev[k] !== undefined && k !== 'stale') merged[k] = prev[k]; // keep the link to the source document
  const v = validate(row.feature, merged);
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
    const id = Number(key.slice(2));
    const row = db.prepare('SELECT * FROM engage_content WHERE id = ?').get(id);
    if (!row) return false;
    if (enabled) reconfirmSource(row);                                   // switching it back on = "I have re-checked this"
    return db.prepare('UPDATE engage_content SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id).changes > 0;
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

  // Own content (written or extracted by this server's admins, e.g. from TUN documents) is favoured over the
  // general built-in material: `own_percent` of picks come from it whenever it exists, and the general
  // material can be switched off entirely.
  const own = items.filter(i => i.source === 'custom'), general = items.filter(i => i.source === 'builtin');
  const generalOn = settings.get(`engage_${feature}_general_enabled`);
  if (own.length && (!general.length || !generalOn || rng() * 100 < settings.get(`engage_${feature}_own_percent`))) items = own;
  else items = generalOn ? general : [];
  if (items.length === 0) return null;

  // Avoid repeats: skip anything used in the last `window` posts of this feature; if everything in this pool
  // was used recently, just avoid the single most recent one.
  if (items.length > 1) {
    const recent = db.prepare('SELECT content_key FROM engage_history WHERE feature = ? ORDER BY id DESC LIMIT ?').all(feature, window).map(r => r.content_key);
    const recentSet = new Set(recent);
    const fresh = items.filter(i => !recentSet.has(i.key));
    if (fresh.length) items = fresh;
    else { const last = recent.find(k => items.some(i => i.key === k)); items = items.filter(i => i.key !== last); }
  }
  return items[Math.floor(rng() * items.length)];
}

function counts(feature) {
  const builtin = (BUILTIN[feature] || []).length;
  const off = db.prepare("SELECT key FROM engage_builtin_state WHERE enabled = 0 AND key LIKE ?").all(`b:${feature}:%`).length;
  const custom = db.prepare('SELECT COUNT(*) AS c FROM engage_content WHERE feature = ?').get(feature).c;
  const items = pool(feature);
  return { builtin, builtinOff: off, custom, active: items.length, activeOwn: items.filter(i => i.source === 'custom').length, activeGeneral: items.filter(i => i.source === 'builtin').length };
}

function listCustom(feature, { offset = 0, limit = 10 } = {}) {
  const total = db.prepare('SELECT COUNT(*) AS c FROM engage_content WHERE feature = ?').get(feature).c;
  const rows = db.prepare('SELECT * FROM engage_content WHERE feature = ? ORDER BY id DESC LIMIT ? OFFSET ?').all(feature, limit, offset).map(parseRow);
  return { total, rows };
}

// ---------- source tracking: keeping TUN facts honest over time ----------
const norm = t => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
const hashOf = t => crypto.createHash('sha256').update(norm(t)).digest('hex').slice(0, 16);

/** Where an item's source passage lives right now: the document's current text, or one archived version. */
function sourceText(data) {
  const doc = db.prepare('SELECT id, title, status, version, content FROM documents WHERE id = ?').get(data.source_doc);
  if (!doc) return { missing: 'the source document was deleted' };
  if (data.source_scope === 'version') {
    const v = db.prepare('SELECT content FROM document_versions WHERE document_id = ? AND version = ?').get(doc.id, data.source_version);
    return v ? { doc, text: v.content } : { missing: `version ${data.source_version} of the source document no longer exists` };
  }
  if (doc.status === 'archived' || doc.status === 'rejected') return { doc, text: doc.content, note: `the source document is now ${doc.status}` };
  return { doc, text: doc.content };
}

/** Called when an admin re-enables an item: they have re-checked it, so refresh the stored fingerprint. */
function reconfirmSource(row) {
  const data = JSON.parse(row.data);
  if (!data.source_doc && !data.stale) return;
  delete data.stale;
  const src = data.source_doc ? sourceText(data) : null;
  if (src?.text) {
    data.source_hash = hashOf(src.text);
    // The admin has re-checked it. If the original sentence no longer appears verbatim (they edited the item to
    // match the new wording), stop tracking that sentence rather than flag the item again on the next audit.
    if (data.source_excerpt && !norm(src.text).includes(norm(data.source_excerpt))) delete data.source_excerpt;
  }
  db.prepare('UPDATE engage_content SET data = ? WHERE id = ?').run(JSON.stringify(data), row.id);
}

/**
 * Checks every enabled item that was drawn from a knowledge-base document. If the passage it was based
 * on has changed or gone, or the document was deleted/archived, the item is switched OFF (when
 * `disable`) and flagged for re-review, so an outdated provision is never shown as current.
 * Unrelated edits elsewhere in the document do not matter: only the quoted passage is compared.
 * @returns {{checked: number, stale: Array<{key: string, id: number, reason: string, preview: string}>}}
 */
function auditSources({ disable = true } = {}) {
  const rows = db.prepare('SELECT * FROM engage_content WHERE enabled = 1').all();
  const out = { checked: 0, stale: [] };
  for (const row of rows) {
    const data = JSON.parse(row.data);
    if (!data.source_doc) continue;
    out.checked++;
    const src = sourceText(data);
    let reason = null;
    if (src.missing) reason = src.missing;
    else if (src.note && data.source_scope !== 'version') reason = src.note;
    else if (data.source_excerpt && !norm(src.text).includes(norm(data.source_excerpt))) reason = `the passage this was based on has changed or been removed (now ${src.doc.title} v${src.doc.version})`;
    if (!reason) { if (data.source_hash !== hashOf(src.text)) { data.source_hash = hashOf(src.text); db.prepare('UPDATE engage_content SET data = ? WHERE id = ?').run(JSON.stringify(data), row.id); } continue; }
    out.stale.push({ key: `c:${row.id}`, id: row.id, reason, preview: String(data.text || data.question || '').slice(0, 80) });
    if (disable) { data.stale = reason; db.prepare('UPDATE engage_content SET enabled = 0, data = ? WHERE id = ?').run(JSON.stringify(data), row.id); }
  }
  return out;
}

/** Items switched off because their source changed, waiting for an admin to re-check them. */
function staleItems() {
  return db.prepare('SELECT * FROM engage_content WHERE enabled = 0').all().map(parseRow).filter(i => i.data.stale);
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
  FEATURES, CATEGORIES, DIFFICULTIES, STATUSES, PROVENANCE_KEYS, BUILTIN, hashOf, auditSources, staleItems,
  validate, addCustom, updateCustom, removeCustom, setEnabled, getByKey,
  pool, pick, recordPosted, counts, listCustom, exportCustom, importItems
};
