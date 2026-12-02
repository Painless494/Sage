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
  translation_model: '',                   // BOT-WIDE (operator): blank = same Gemini model as chat; else a Gemini *flash-lite* model id
  translation_max_chars: '1500',           // longest text translated in one request
  translation_user_hourly_limit: '100',    // per member, rolling hour — reading translations (menu, 🌐, /translate)
  translation_user_daily_limit: '500',     // per member, rolling 24 hours — reading
  write_user_hourly_limit: '100',          // per member, rolling hour — writing (/write, Reply in their language, Back-translate)
  write_user_daily_limit: '500',           // per member, rolling 24 hours — writing
  translation_member_share_percent: '25',  // fair share: no member may use more than this % of the server's daily translation allocation (100 = off)
  translation_quota_share_percent: '60',   // this server's daily translation allocation as a % of the free quota (the rest stays for chat)
  translation_global_daily_limit: '0',     // exact override of that allocation (0 = automatic, from the % above)
  write_share_percent: '40',               // writing's share of the allocation (it counts INSIDE it, never on top)
  write_global_daily_limit: '0',           // exact override (0 = automatic)
  translation_auto_share_percent: '20',    // automatic translation's share (future feature; never allowed to consume everything)
  translation_auto_daily_limit: '0',       // exact override (0 = automatic)
  translation_rpm_limit: '8',              // BOT-WIDE (operator): translations per minute (extra requests wait a few seconds instead of failing)
  free_tier_daily_requests: '500',         // BOT-WIDE (operator): your model's free requests/day — copy from Google AI Studio's rate-limit page
  free_tier_soft_percent: '75',            // BOT-WIDE (operator): above this % of the quota only manual translation is allowed (automatic stops)
  free_tier_stop_percent: '90',            // BOT-WIDE (operator): HARD STOP — all translation pauses at this % of the quota until it resets
  translation_localize_ui: 'true',         // BOT-WIDE (operator): translate UNAI's button/notice text into members' languages (one request per language, ever)
  translation_cache_minutes: '360',        // BOT-WIDE (operator): in-memory only; 0 disables the cache
  translation_in_blocked_channels: 'false',// allow translating messages from UNAI-blocked channels
  free_profile_v1: 'false',                // internal: one-time migration to the free-tier limits above
  limits_v2: 'false'                       // internal: one-time raise of the old restrictive defaults
};

// Settings that belong to the whole bot (the shared AI key/quota), not to any one Discord
// server. They live in the global database and only the bot operator can change them.
// Everything else is per server: each server has its own config table.
const GLOBAL_KEYS = new Set([
  'ai_provider', 'translation_model', 'free_tier_daily_requests', 'translation_rpm_limit',
  'free_tier_soft_percent', 'free_tier_stop_percent', 'translation_localize_ui', 'limits_v2_global',
  'translation_cache_minutes', 'quota_pauses', 'commands_hash', 'legacy_tenant_migrated'
]);
const isGlobalKey = key => GLOBAL_KEYS.has(key);
const handleFor = key => (GLOBAL_KEYS.has(key) ? db.global : db);

const getRow = key => handleFor(key).prepare('SELECT value FROM config WHERE key = ?').get(key);
const putRow = (key, value) => handleFor(key).prepare(
  'INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
).run(key, value);

// Missing settings are filled in with their defaults: bot-wide ones once at startup, a
// server's own the first time that server's database is opened.
function seedDefaults(wanted) {
  for (const [key, value] of Object.entries(DEFAULTS)) {
    if (wanted(key) && !getRow(key)) putRow(key, value);
  }
}
seedDefaults(isGlobalKey);
db.onGuildOpen(() => seedDefaults(key => !isGlobalKey(key)));

function get(key) {
  const row = getRow(key);
  return row ? row.value : DEFAULTS[key];
}

function getBool(key) {
  return get(key) === 'true';
}

function getNumber(key) {
  return Number(get(key));
}

function set(key, value) {
  putRow(key, String(value));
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
db.onGuildOpen(ensureTopics); // every server starts with the default topics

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
  isGlobalKey,
  get, getBool, getNumber, set,
  addChannel, removeChannel, listChannels, isChannelAllowed,
  addBlockedChannel, removeBlockedChannel, listBlockedChannels, isChannelBlocked,
  setTopicEnabled, listTopics, enabledTopicNames
};
