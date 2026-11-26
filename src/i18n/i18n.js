// ============================================================
// Interface-string localization
//
// UNAI's AI answers are written directly in the member's language
// by the answer model (no translation step). This module covers
// the other half: the FIXED strings around those answers — buttons,
// confirmations, "not confident enough" notices, greetings.
//
// How it stays cheap and maintenance-free:
//   - English is the source (uiStrings.js).
//   - The first time a language is needed, ALL strings are translated
//     in ONE AI call and saved to the ui_translations table. After
//     that it's a free in-memory lookup, forever (until the English
//     text changes — a per-string hash detects that and re-translates
//     only the changed strings).
//   - Any failure falls back to English. Never throws to callers.
// The cache holds only UNAI's own static text, never member content.
// ============================================================
const crypto = require('crypto');
const db = require('../config/db');
const ai = require('../ai/providerManager');
const configManager = require('../config/configManager');
const languages = require('./languages');
const EN = require('./uiStrings');

const memory = new Map();        // lang -> { key: translatedText }
const inFlight = new Map();      // lang -> Promise
const failedAt = new Map();      // lang -> timestamp of last failed attempt
const RETRY_AFTER_FAILURE_MS = 10 * 60 * 1000;

const hash = text => crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);
const placeholders = text => (String(text).match(/\{\w+\}/g) || []).sort().join('|');

function isEnglish(lang) {
  return !lang || String(lang).toLowerCase() === 'en';
}

function parseJsonLoose(raw) {
  const cleaned = String(raw).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(cleaned);
}

function loadFromDb(lang) {
  const rows = db.prepare('SELECT key, source_hash, text FROM ui_translations WHERE lang = ?').all(lang);
  const strings = {};
  const stale = new Set(Object.keys(EN));
  for (const row of rows) {
    if (EN[row.key] !== undefined && row.source_hash === hash(EN[row.key])) {
      strings[row.key] = row.text;
      stale.delete(row.key);
    }
  }
  return { strings, missing: [...stale] };
}

async function translateKeys(lang, keys) {
  const target = languages.getLanguage(lang);
  if (!target) return {};

  const source = {};
  for (const k of keys) source[k] = EN[k];

  const system = `You localize the interface text of a Discord bot called UNAI (Union of Nations AI) for the online game Politics & War.
Translate every value of the JSON object the user sends into ${target.name} (${target.native}), keeping the keys unchanged.
Rules:
- Natural, friendly-but-professional wording a native speaker would actually use in a Discord app.
- Leave {placeholders} like {language} or {count} exactly as written (do not translate or reorder their names).
- Keep markdown (**bold**, *italics*), emoji, ellipses, "UNAI", "Politics & War", "Union of Nations", "P&W", slash commands such as /help, and the app-menu name "Translate Message" exactly as written.
- Do not add or remove sentences.
Respond with ONLY the JSON object.`;

  const raw = await ai.chat(
    [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(source) }],
    { json: true, purpose: 'translate_ui', maxTokens: 4096, provider: configManager.get('translation_provider') }
  );

  const parsed = parseJsonLoose(raw);
  const good = {};
  for (const k of keys) {
    const v = parsed[k];
    // Reject anything that dropped or altered a placeholder: it would break at runtime.
    if (typeof v === 'string' && v.trim() && placeholders(v) === placeholders(EN[k])) good[k] = v.trim();
  }
  return good;
}

/**
 * Makes sure a language's interface strings are loaded (translating and
 * caching them if this is the first time). Safe to call repeatedly and
 * concurrently; resolves quickly once warm. Never throws.
 */
async function ensure(lang) {
  if (isEnglish(lang) || !languages.getLanguage(lang)) return;
  if (inFlight.has(lang)) return inFlight.get(lang);

  const cached = memory.get(lang);
  if (cached && cached.complete) return;
  if (failedAt.has(lang) && Date.now() - failedAt.get(lang) < RETRY_AFTER_FAILURE_MS) return;

  const job = (async () => {
    try {
      const { strings, missing } = loadFromDb(lang);
      memory.set(lang, { strings, complete: missing.length === 0 });

      if (missing.length > 0) {
        const fresh = await translateKeys(lang, missing);
        const insert = db.prepare(`
          INSERT INTO ui_translations (lang, key, source_hash, text) VALUES (?, ?, ?, ?)
          ON CONFLICT(lang, key) DO UPDATE SET source_hash = excluded.source_hash, text = excluded.text, created_at = CURRENT_TIMESTAMP
        `);
        db.transaction(() => {
          for (const [k, v] of Object.entries(fresh)) {
            insert.run(lang, k, hash(EN[k]), v);
            strings[k] = v;
          }
        })();
        // Anything still missing (rejected for placeholder damage) stays English for now.
        memory.set(lang, { strings, complete: Object.keys(fresh).length === missing.length });
        if (Object.keys(fresh).length < missing.length) failedAt.set(lang, Date.now());
      }
    } catch (err) {
      console.error(`[UNAI] Could not localize interface strings for "${lang}":`, err.message);
      failedAt.set(lang, Date.now());
    } finally {
      inFlight.delete(lang);
    }
  })();

  inFlight.set(lang, job);
  return job;
}

function interpolate(template, vars) {
  return template.replace(/\{(\w+)\}/g, (m, name) => (vars && vars[name] !== undefined ? String(vars[name]) : m));
}

/** Synchronous lookup. Call `await ensure(lang)` first for non-English languages. */
function t(key, lang, vars) {
  const english = EN[key];
  if (english === undefined) return key;
  const translated = !isEnglish(lang) ? memory.get(lang)?.strings?.[key] : null;
  return interpolate(translated || english, vars);
}

/** ensure() + t() in one call. */
async function tr(key, lang, vars) {
  await ensure(lang);
  return t(key, lang, vars);
}

/** Forget cached translations (all, or one language). Used by tests and admin tooling. */
function resetCache(lang) {
  if (lang) { memory.delete(lang); failedAt.delete(lang); db.prepare('DELETE FROM ui_translations WHERE lang = ?').run(lang); }
  else { memory.clear(); failedAt.clear(); db.prepare('DELETE FROM ui_translations').run(); }
}

module.exports = { ensure, t, tr, isEnglish, resetCache, STRINGS: EN };
