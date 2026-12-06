// ============================================================
// Turning the alliance's own documents into engagement content — locally, no AI.
//
// Reads the documents already in UNAI's knowledge base (uploaded with /knowledge or synced from Google
// Docs) and proposes sentences that look like facts: founding and milestone dates, who is responsible
// for what, requirements, votes, terms, treaties, changes. It only PROPOSES. A person reads every
// candidate in its context and decides whether to add it, and under which status (current, event,
// historical, superseded, proposed). Nothing is invented and nothing is posted automatically.
//
// Sources it can offer for one document:
//   - the current text (status suggested: current; or historical if the document is archived)
//   - every archived earlier version (status suggested: superseded), so replaced provisions can be
//     recorded as history rather than lost or presented as current policy
// Only documents every member may read are offered by default; restricted ones need an explicit opt-in.
// ============================================================
const db = require('../config/db');
const permissionEngine = require('../permissions/permissionEngine');
const store = require('./contentStore');

const KEYWORDS = [
  'founded', 'established', 'created', 'formed', 'launched', 'introduced', 'adopted', 'abolished', 'replaced', 'amended', 'ratified', 'signed',
  'elected', 'elects', 'appoint', 'nominate', 'term of', 'shall', 'must', 'responsible', 'authority', 'power', 'mandate', 'approve', 'vote',
  'majority', 'quorum', 'treaty', 'pact', 'minimum', 'maximum', 'requirement', 'standard', 'policy', 'tax', 'treasury', 'budget', 'council', 'assembly'
];
const BOILERPLATE = /(table of contents|page \d+ of \d+|all rights reserved|^\s*(confidential|draft)\s*$|click here|http[s]?:\/\/|www\.|@\w+\.\w+)/i;
const HEADING = /^(article|section|chapter|part|title|appendix|annex|§)\s*[\w.\-]*/i;

const squash = t => String(t).replace(/\s+/g, ' ').trim();

function looksLikeHeading(line) {
  const t = squash(line);
  if (!t || t.length > 90 || /[.!?;:]$/.test(t)) return false;
  return HEADING.test(t) || /^\d+(\.\d+)*[.)]?\s+[A-Z]/.test(t) || (t === t.toUpperCase() && /[A-Z]/.test(t));
}

/** Documents the extractor can read, with what a member would be allowed to see. */
function listDocuments({ includeRestricted = false, search = '' } = {}) {
  const rows = db.prepare("SELECT id, title, category, visibility, status, version, updated_at FROM documents WHERE status IN ('approved', 'archived') AND title LIKE ? ORDER BY title").all(`%${search}%`);
  return rows
    .map(d => ({ ...d, memberVisible: permissionEngine.canAccessVisibility('member', d.visibility) }))
    .filter(d => includeRestricted || d.memberVisible);
}

/**
 * The texts that can be mined from one document.
 * @returns {Array<{scope: 'current'|'version', version: string, label: string, suggestedStatus: string, content: string}>}
 */
function sourcesFor(docId) {
  const doc = db.prepare('SELECT id, title, status, version, visibility, content, updated_at FROM documents WHERE id = ?').get(docId);
  if (!doc) return { doc: null, sources: [] };
  const sources = [{ scope: 'current', version: doc.version, label: `current text (v${doc.version})`, suggestedStatus: doc.status === 'archived' ? 'historical' : 'current', content: doc.content }];
  for (const v of db.prepare('SELECT version, content, archived_at FROM document_versions WHERE document_id = ? ORDER BY id DESC').all(docId)) {
    sources.push({ scope: 'version', version: v.version, label: `older version v${v.version} (superseded)`, suggestedStatus: 'superseded', content: v.content });
  }
  return { doc: { ...doc, memberVisible: permissionEngine.canAccessVisibility('member', doc.visibility) }, sources };
}

/** Splits a document into sentences, remembering the heading each one sits under. */
function sentences(content) {
  const out = [];
  let heading = '';
  // Re-join lines that were hard-wrapped mid-sentence (common in text taken from PDFs): a line that doesn't
  // end a sentence and is followed by a lowercase-starting line belongs to the same paragraph.
  const lines = [];
  for (const raw of String(content || '').split(/\r?\n/)) {
    const prev = lines[lines.length - 1];
    if (prev !== undefined && prev.trim() && !/[.!?:;]$/.test(prev.trim()) && /^\s*[a-z]/.test(raw) && !looksLikeHeading(prev)) lines[lines.length - 1] = `${prev.trim()} ${raw.trim()}`;
    else lines.push(raw);
  }
  for (const rawLine of lines) {
    const line = rawLine.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').trim();
    if (!line) continue;
    if (looksLikeHeading(rawLine)) { heading = squash(rawLine); continue; }
    for (const part of line.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)) {
      const text = squash(part);
      if (text) out.push({ text, heading });
    }
  }
  return out;
}

function score(text) {
  let s = 0;
  if (/\b(1[89]|20)\d{2}\b/.test(text)) s += 2;
  else if (/\d/.test(text)) s += 1;
  const lower = text.toLowerCase();
  s += Math.min(3, KEYWORDS.filter(k => lower.includes(k)).length);
  if (text.length >= 45 && text.length <= 280) s += 1;
  if (/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+\b/.test(text)) s += 0.5;
  return s;
}

/**
 * Fact-like sentences from a text, in document order, each with neighbouring sentences for context.
 * @returns {Array<{index: number, text: string, heading: string, before: string, after: string, score: number}>}
 */
function candidates(content, { max = 60, minScore = 2 } = {}) {
  const all = sentences(content);
  const seen = new Set();
  const found = [];
  all.forEach((s, index) => {
    const t = s.text;
    if (t.length < 35 || t.length > 320 || /\?$/.test(t) || BOILERPLATE.test(t) || (t.match(/\|/g) || []).length > 2 || /^[a-z]/.test(t)) return;
    const key = t.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    const sc = score(t);
    if (sc >= minScore) found.push({ index, text: t, heading: s.heading, before: all[index - 1]?.text || '', after: all[index + 1]?.text || '', score: sc });
  });
  return found.sort((a, b) => b.score - a.score || a.index - b.index).slice(0, max).sort((a, b) => a.index - b.index);
}

/** The provenance fields stored with an item so it can be audited later. */
function provenanceFor(doc, source, candidate) {
  return {
    source: `${doc.title}${candidate.heading ? ` — ${candidate.heading}` : ''}, v${source.version}`,
    source_doc: doc.id, source_scope: source.scope, source_version: String(source.version),
    source_excerpt: candidate.text.slice(0, 320), source_hash: store.hashOf(source.content), visibility: doc.visibility
  };
}

module.exports = { listDocuments, sourcesFor, sentences, candidates, provenanceFor };
