// ============================================================
// Config Manager
// Every setting an admin can change with a slash command lives
// here, backed by the "config" table. Defaults are applied the
// first time the bot runs. Nothing here requires a restart to
// take effect (Section 113: changes should not require
// recompilation or, where possible, a restart).
// ============================================================
const db = require('./db');

const DEFAULTS = {
  ai_enabled: 'true',
  lockdown_enabled: 'false',
  trigger_mode: 'hybrid', // tagged | smart | hybrid
  confidence_threshold: '90',
  personality: 'professional', // professional | friendly | mentor
  official_answers_only: 'false',
  citations_mode: 'always', // always | on_request | hidden
  cooldown_per_user_seconds: '20',
  cooldown_per_channel_per_minute: '6',
  ai_provider: process.env.AI_PROVIDER || 'gemini',
  escalation_channel_id: '',
  google_doc_sync_interval_minutes: '60',
  process_document_images: 'true',
  active_conversation_minutes: '7',

  // --- Multilingual support & translation (free-tier profile) ---
  multilingual_enabled: 'true',            // master switch for answering in members' languages
  translation_enabled: 'true',             // master switch for Translate Message, 🌐 reactions and /translate
  translation_reactions_enabled: 'true',   // 🌐 reaction trigger (delivers by DM)
  translation_model: '',                   // blank = same Gemini model as chat; else a Gemini *flash-lite* model id (own free quota)
  translation_max_chars: '1500',           // longest text translated in one request
  translation_user_hourly_limit: '4',      // per member, rolling hour
  translation_user_daily_limit: '10',      // per member, rolling 24 hours
  translation_rpm_limit: '4',              // whole server, per minute (free tiers allow ~10/min shared with chat)
  translation_global_daily_limit: '150',   // whole server, ALL translations (incoming + outgoing), per Pacific-time day
  write_user_hourly_limit: '6',            // outgoing (/write, Reply in their language, back-translate): per member per hour
  write_user_daily_limit: '15',            // outgoing: per member per rolling 24 hours
  write_global_daily_limit: '50',          // outgoing: whole server per day — counts INSIDE the 150 above, never on top   // whole server, per Pacific-time day (when the free quota resets)
  free_tier_daily_requests: '500',         // YOUR model's free requests/day — copy from Google AI Studio's rate-limit page
  translation_cache_minutes: '360',        // in-memory only; 0 disables the cache
  translation_in_blocked_channels: 'false',// allow translating messages from UNAI-blocked channels
  free_profile_v1: 'false'                 // internal: one-time migration to the free-tier limits above
};

const getStmt = db.prepare('SELECT value FROM config WHERE key = ?');
const setStmt = db.prepare(
  'INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
);

function ensureDefaults() {
  for (const [key, value] of Object.entries(DEFAULTS)) {
    const row = getStmt.get(key);
    if (!row) setStmt.run(key, value);
  }
}
ensureDefaults();

function get(key) {
  const row = getStmt.get(key);
  return row ? row.value : DEFAULTS[key];
}

function getBool(key) {
  return get(key) === 'true';
}

function getNumber(key) {
  return Number(get(key));
}

function set(key, value) {
  setStmt.run(key, String(value));
}

// --- Channels (allowlist) ---
function addChannel(channelId, guildId) {
  db.prepare('INSERT OR IGNORE INTO channels (channel_id, guild_id) VALUES (?, ?)').run(channelId, guildId);
}
function removeChannel(channelId) {
  db.prepare('DELETE FROM channels WHERE channel_id = ?').run(channelId);
}
function listChannels() {
  return db.prepare('SELECT channel_id FROM channels').all().map(r => r.channel_id);
}
function isChannelAllowed(channelId) {
  return !!db.prepare('SELECT 1 FROM channels WHERE channel_id = ?').get(channelId);
}

// --- Blocked channels/categories (hard block, Section 12/13 extension) ---
// Unlike the allowlist above, this is NEVER bypassed by an @mention —
// it exists specifically so an admin can guarantee alliance-internal
// info never surfaces in a public-facing channel or category, even if a
// member tags the bot there by mistake or on purpose.
function addBlockedChannel(id, type, guildId, addedBy) {
  db.prepare('INSERT OR REPLACE INTO blocked_channels (id, type, guild_id, added_by) VALUES (?, ?, ?, ?)').run(id, type, guildId, addedBy);
}
function removeBlockedChannel(id) {
  db.prepare('DELETE FROM blocked_channels WHERE id = ?').run(id);
}
function listBlockedChannels() {
  return db.prepare('SELECT id, type, added_by, created_at FROM blocked_channels').all();
}
/** True if the channel itself, or its parent category, is on the blacklist. */
function isChannelBlocked(channelId, parentId) {
  if (db.prepare('SELECT 1 FROM blocked_channels WHERE id = ?').get(channelId)) return true;
  if (parentId && db.prepare('SELECT 1 FROM blocked_channels WHERE id = ?').get(parentId)) return true;
  return false;
}

// --- Topics ---
const DEFAULT_TOPICS = [
  'politics_and_war', 'military', 'economy', 'wars', 'trading', 'cities',
  'infrastructure', 'projects', 'mmr', 'score', 'constitution', 'government',
  'policies', 'banking', 'recruitment', 'academy', 'elections', 'legislation'
];
function ensureTopics() {
  const insert = db.prepare('INSERT OR IGNORE INTO topics (name, enabled) VALUES (?, 1)');
  for (const t of DEFAULT_TOPICS) insert.run(t);
}
ensureTopics();

function setTopicEnabled(name, enabled) {
  db.prepare('INSERT INTO topics (name, enabled) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET enabled = excluded.enabled')
    .run(name, enabled ? 1 : 0);
}
function listTopics() {
  return db.prepare('SELECT name, enabled FROM topics').all();
}
function enabledTopicNames() {
  return db.prepare('SELECT name FROM topics WHERE enabled = 1').all().map(r => r.name);
}

module.exports = {
  get, getBool, getNumber, set,
  addChannel, removeChannel, listChannels, isChannelAllowed,
  addBlockedChannel, removeBlockedChannel, listBlockedChannels, isChannelBlocked,
  setTopicEnabled, listTopics, enabledTopicNames
};
