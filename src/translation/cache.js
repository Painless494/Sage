// ============================================================
// Translation cache (memory only)
// Identical requests (the same message translated again, or by several members
// at once) reuse one AI call. Privacy rules:
//   - lives in RAM only: nothing is written to the database or disk, and it is
//     gone after a restart;
//   - keys are SHA-256 hashes salted with a random per-process value, so the
//     original text isn't kept as a key;
//   - entries expire (translation_cache_minutes, default 6 h) and the cache is
//     small (300 entries, shortest-lived first);
//   - a hit requires the exact same text, so it can only ever return a
//     translation of text the requester already has.
// Cache hits cost no quota and aren't counted against member limits.
// ============================================================
const crypto = require('crypto');
const config = require('../config/configManager');

const MAX_ENTRIES = 300;
const salt = crypto.randomBytes(16).toString('hex');
const store = new Map();     // key -> { value, expires }
const inflight = new Map();  // key -> Promise (requests currently being translated)

function key(text, targetCode) {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return crypto.createHash('sha256').update(`${salt}|${targetCode}|${normalized}`).digest('hex');
}

function ttlMs() {
  return Math.max(0, config.getNumber('translation_cache_minutes') || 0) * 60 * 1000;
}

function get(k) {
  const hit = store.get(k);
  if (!hit) return null;
  if (hit.expires <= Date.now()) { store.delete(k); return null; }
  store.delete(k); store.set(k, hit); // refresh recency
  return hit.value;
}

function set(k, value) {
  const ttl = ttlMs();
  if (!ttl) return;
  store.set(k, { value, expires: Date.now() + ttl });
  while (store.size > MAX_ENTRIES) store.delete(store.keys().next().value);
}

/** Another request for the same key is already being translated: return its promise. */
function pending(k) { return inflight.get(k) || null; }
function track(k, promise) {
  inflight.set(k, promise);
  const done = () => inflight.delete(k);
  promise.then(done, done);
}

function clear() { store.clear(); inflight.clear(); }
function size() { return store.size; }

module.exports = { key, get, set, pending, track, clear, size };
