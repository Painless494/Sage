// ============================================================
// FAQ Manager (Section 41)
// Simple keyword-matched FAQ, consulted before the full RAG
// pipeline runs since it's cheaper and often the exact answer.
//
// Supports full CRUD plus bulk operations: edit an entry, delete
// several at once (parseIdList understands "3, 5, 8" and ranges
// like "10-14"), or wipe the whole FAQ.
// ============================================================
const db = require('../config/db');

function addFaq({ question, answer, category, keywords, priority = 0, approvedBy }) {
  return db.prepare(`
    INSERT INTO faq (question, answer, category, keywords, priority, approved_by)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(question, answer, category, keywords, priority, approvedBy).lastInsertRowid;
}

function listFaq() {
  return db.prepare('SELECT * FROM faq ORDER BY priority DESC, id DESC').all();
}

function getFaq(id) {
  return db.prepare('SELECT * FROM faq WHERE id = ?').get(id);
}

/** Returns only the entries that exist, in the order requested. */
function getFaqs(ids) {
  return ids.map(getFaq).filter(Boolean);
}

function countFaq() {
  return db.prepare('SELECT COUNT(*) AS c FROM faq').get().c;
}

const EDITABLE_FIELDS = ['question', 'answer', 'category', 'keywords', 'priority'];

/**
 * Updates only the fields provided (undefined fields are left alone, so
 * an empty-string keywords value can still deliberately clear keywords).
 * @returns {boolean} false if no entry with that ID exists
 */
function updateFaq(id, fields, editedBy) {
  const existing = getFaq(id);
  if (!existing) return false;

  const sets = [];
  const values = [];
  for (const key of EDITABLE_FIELDS) {
    if (fields[key] !== undefined && fields[key] !== null) {
      sets.push(`${key} = ?`);
      values.push(fields[key]);
    }
  }
  if (sets.length === 0) return true; // nothing to change counts as success

  sets.push("updated_at = CURRENT_TIMESTAMP", 'edited_by = ?');
  values.push(editedBy || null, id);
  db.prepare(`UPDATE faq SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  return true;
}

function deleteFaq(id) {
  return db.prepare('DELETE FROM faq WHERE id = ?').run(id).changes;
}

/** Deletes many entries in one transaction. @returns {number} how many were actually deleted */
function deleteFaqs(ids) {
  const stmt = db.prepare('DELETE FROM faq WHERE id = ?');
  const run = db.transaction(list => {
    let deleted = 0;
    for (const id of list) deleted += stmt.run(id).changes;
    return deleted;
  });
  return run(ids);
}

/** Wipes every FAQ entry and restarts numbering at 1. @returns {number} entries removed */
function clearFaq() {
  const run = db.transaction(() => {
    const removed = db.prepare('DELETE FROM faq').run().changes;
    db.prepare("DELETE FROM sqlite_sequence WHERE name = 'faq'").run();
    return removed;
  });
  return run();
}

const MAX_RANGE_SPAN = 500;

/**
 * Parses an admin-typed list of FAQ IDs: "3, 5, 8", "#3,#5", "10-14", or a
 * mix. Separators can be commas, semicolons, or whitespace. Rejects anything
 * it can't read as a whole number or range rather than guessing — this feeds
 * a destructive command, so ambiguity must fail loudly, not silently skip.
 * @returns {{ids: number[], invalid: string[]}} ids are unique, in first-seen order
 */
function parseIdList(input) {
  const ids = [];
  const seen = new Set();
  const invalid = [];

  const tokens = String(input || '').split(/[,;\s]+/).map(t => t.replace(/^#/, '').trim()).filter(Boolean);

  const push = n => {
    if (!seen.has(n)) { seen.add(n); ids.push(n); }
  };

  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      const n = Number(token);
      if (n >= 1) push(n); else invalid.push(token);
      continue;
    }
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (a >= 1 && b >= a && b - a < MAX_RANGE_SPAN) {
        for (let n = a; n <= b; n++) push(n);
        continue;
      }
    }
    invalid.push(token);
  }
  return { ids, invalid };
}

// Splits on anything that isn't a letter or number, in ANY script. The
// previous \W+ split treated every non-ASCII letter as a separator, which
// shredded words like "Größe" or "Allianzsteuer-Übersicht" (and erased
// Arabic/Cyrillic/CJK entirely), so non-English FAQ entries could never match.
const WORD_SPLIT = /[^\p{L}\p{N}]+/u;

// Accent/case-insensitive: "Steuer", "impôt"/"impot", "Größe"/"Grosse" all match across spellings.
const fold = s => String(s).toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Very lightweight relevance match: shared keyword/word overlap.
 * @param {string|string[]} query - one query, or several (e.g. the member's
 *   original wording plus an English rewrite). Overlap is the best score
 *   across them, so a German question can still hit an English FAQ entry.
 */
function findRelevant(query, limit = 3) {
  const all = listFaq();
  const queries = (Array.isArray(query) ? query : [query]).filter(q => typeof q === 'string' && q.trim());
  const queryWordSets = queries.map(q => new Set(fold(q).split(WORD_SPLIT).filter(Boolean)));

  const scored = all.map(f => {
    const bag = fold(`${f.question} ${f.keywords || ''}`);
    const words = new Set(bag.split(WORD_SPLIT).filter(Boolean));
    let overlap = 0;
    for (const set of queryWordSets) {
      let o = 0;
      for (const w of set) if (words.has(w)) o++;
      overlap = Math.max(overlap, o);
    }
    return { ...f, overlap };
  }).filter(f => f.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap || b.priority - a.priority);

  return scored.slice(0, limit);
}

module.exports = {
  addFaq, listFaq, getFaq, getFaqs, countFaq,
  updateFaq, deleteFaq, deleteFaqs, clearFaq,
  parseIdList, findRelevant
};
