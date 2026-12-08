// ============================================================
// /engage content upload — add many items of ONE kind from a plain .js file.
//
// The file uses the same layout as the built-in files in src/engagement/content/
// (see docs/upload-templates/). It is read as DATA by literalParser.js and is never executed.
// Every entry goes through the same checks as /engage content add (contentStore.validate), is saved
// as a custom item of this server, and joins the rotation straight away. No AI, no network.
//
// Entry shapes per kind (objects always work; the short list forms are a convenience):
//   joke       'text'  |  [category, text]  |  { text, category }
//   fact       [category, text, source, status, as_of]  |  { text, category, source, status, as_of }
//   word       { word, pos, pron, definition, example, category }
//   challenge  { question, answers | choices, explanation, difficulty, category }
//   trivia     { question, answers | choices, explanation, difficulty, category, source, status, as_of, context }
// An object flagged  _example: true  is skipped (so the templates can be uploaded safely as they are).
// ============================================================
const db = require('../config/db');
const store = require('./contentStore');
const { parse, LiteralError } = require('./literalParser');

const MAX_BYTES = 500000;      // same limit as /engage content import
const MAX_ITEMS = 500;
const MAX_CUSTOM = 5000;       // same ceiling as contentStore.addCustom

const norm = t => String(t ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const mainText = (feature, d) => (feature === 'word' ? d.word : feature === 'joke' || feature === 'fact' ? d.text : d.question);

const SHAPES = {
  joke: "a line of text, [category, text], or { text, category }",
  fact: '[category, text, source, status, as_of] or { text, category, source, status, as_of }',
  word: '{ word, pos, pron, definition, example, category }',
  challenge: '{ question, answers or choices, explanation, difficulty, category }',
  trivia: '{ question, answers or choices, explanation, difficulty, category, source, status, as_of }'
};

/** Turns one parsed entry into the plain object contentStore.validate expects (or null if the shape is wrong). */
function toInput(feature, raw) {
  const isObj = raw && typeof raw === 'object' && !Array.isArray(raw);
  if (isObj) return { ...raw };
  if (feature === 'joke') {
    if (typeof raw === 'string') return { text: raw };
    if (Array.isArray(raw)) return raw.length === 1 ? { text: raw[0] } : { category: raw[0], text: raw[1] };
  }
  if (feature === 'fact' && Array.isArray(raw)) {
    const [category, text, source, status, as_of] = raw;
    return { category, text, source, status, as_of };
  }
  return null;
}

/**
 * @param {string} feature  joke | challenge | fact | word | trivia
 * @param {string} text     the uploaded file's text
 * @param {string} userId   who uploaded it
 * @param {{dryRun?: boolean}} [opts]  dryRun: check everything, save nothing
 * @returns {{ok: false, error: string} | {ok: true, total: number, added: number, duplicates: number, examples: number, rejected: string[], sample: string[]}}
 */
function importJs(feature, text, userId, { dryRun = false } = {}) {
  if (!store.FEATURES.includes(feature)) return { ok: false, error: `Unknown kind "${feature}".` };
  if (Buffer.byteLength(String(text)) > MAX_BYTES) return { ok: false, error: 'That file is too large (limit 500 KB). Split it into several files.' };

  let data;
  try { data = parse(text); } catch (err) {
    if (err instanceof LiteralError) return { ok: false, error: `I could not read that file as plain data. ${err.message}` };
    throw err;
  }
  const list = Array.isArray(data) ? data : (data && Array.isArray(data.items) ? data.items : null);
  if (!list) return { ok: false, error: 'I expected a list of entries: [ … ] (or { items: [ … ] }). See docs/upload-templates/ for examples.' };
  if (list.length === 0) return { ok: false, error: 'The list in that file is empty.' };
  if (list.length > MAX_ITEMS) return { ok: false, error: `That file has ${list.length} entries; at most ${MAX_ITEMS} per file. Split it into several files.` };

  const seen = new Set(db.prepare('SELECT data FROM engage_content WHERE feature = ?').all(feature).map(r => norm(mainText(feature, JSON.parse(r.data)))));
  let existing = db.prepare('SELECT COUNT(*) AS c FROM engage_content').get().c;
  const out = { ok: true, total: list.length, added: 0, duplicates: 0, examples: 0, rejected: [], sample: [] };

  db.transaction(() => {
    list.forEach((raw, idx) => {
      const n = `#${idx + 1}`;
      if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw._example) { out.examples++; return; }
      const input = toInput(feature, raw);
      if (!input) { out.rejected.push(`${n}: wrong shape. A ${feature} entry looks like ${SHAPES[feature]}.`); return; }
      const v = store.validate(feature, input);
      if (!v.ok) { out.rejected.push(`${n}: ${v.error}`); return; }
      const key = norm(mainText(feature, v.data));
      if (seen.has(key)) { out.duplicates++; return; }
      if (existing >= MAX_CUSTOM) { out.rejected.push(`${n}: this server has reached the limit of ${MAX_CUSTOM} custom items.`); return; }
      if (!dryRun) {
        const res = store.addCustom(feature, input, userId);
        if (!res.ok) { out.rejected.push(`${n}: ${res.error}`); return; }
        if (input.enabled === false) store.setEnabled(res.key, false);
      }
      seen.add(key); existing++; out.added++;
      if (out.sample.length < 3) out.sample.push(String(mainText(feature, v.data)));
    });
  })();
  return out;
}

module.exports = { importJs, toInput, MAX_BYTES, MAX_ITEMS };
