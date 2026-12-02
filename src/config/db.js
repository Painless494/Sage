// ============================================================
// Database layer — one isolated database PER DISCORD SERVER
//
// UNAI can be invited to any number of servers. Each server's data (settings,
// permissions roles, knowledge base, FAQ, sources, logs, reviews, nation links…)
// lives in its OWN SQLite file: data/guilds/<serverId>.db. One server can
// therefore never read, change or influence another's data, even by mistake.
//
// How code reaches the right database without passing a server ID around:
//   - Every entry point (slash command, button, message, reaction…) runs inside
//     db.runInGuild(serverId, …), an AsyncLocalStorage scope.
//   - `db.prepare/exec/transaction` always act on the CURRENT server's database.
//   - With no server in scope they THROW (fail closed) rather than guess — a
//     missed spot is a loud error, never data leaking between servers.
//   - Timers and event emitters (button collectors) lose that scope unless it is
//     re-attached: use db.bind(fn) or db.bindEmitter(collector).
//
// A small set of things is deliberately bot-wide and lives in the "global"
// database (db.global; the original data/unai.db): the shared Gemini free quota
// accounting (api_usage, translation_events, translation_stats), members' own
// language preferences (a person, not a server), the cached interface
// translations, and operator-only settings (provider, model, free-quota numbers).
// ============================================================
const Database = require('better-sqlite3');
const { AsyncLocalStorage } = require('async_hooks');
const path = require('path');
const fs = require('fs');

const basePath = process.env.DATABASE_PATH || './data/unai.db';
const inMemory = basePath === ':memory:';
const guildsDir = process.env.GUILD_DATA_DIR || path.join(path.dirname(basePath), 'guilds');

if (!inMemory) fs.mkdirSync(path.dirname(basePath), { recursive: true });

const GUILD_SCHEMA = `
CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS channels (
  channel_id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS blocked_channels (
  id TEXT PRIMARY KEY, -- a channel ID or a category ID, per "type"
  type TEXT NOT NULL,  -- 'channel' | 'category'
  guild_id TEXT NOT NULL,
  added_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS topics (
  name TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id TEXT PRIMARY KEY,
  level TEXT NOT NULL -- owner | secgen | high_government | ministry | member
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'members_only', -- public | members_only | government | ministry | owner
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected | archived
  priority INTEGER NOT NULL DEFAULT 2, -- 1=Doctrine/Constitution/policy, 2=Internal guides, 3=Official P&W docs, 4=Community/external
  version TEXT DEFAULT '1.0',
  filename TEXT,
  content TEXT,
  uploaded_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  embedding TEXT NOT NULL, -- JSON array, stored as text
  FOREIGN KEY(document_id) REFERENCES documents(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS faq (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  category TEXT,
  keywords TEXT,
  priority INTEGER DEFAULT 0,
  approved_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT DEFAULT CURRENT_TIMESTAMP,
  user_id TEXT,
  channel_id TEXT,
  message TEXT,
  response TEXT,
  confidence REAL,
  documents_used TEXT,
  escalated INTEGER DEFAULT 0,
  response_time_ms INTEGER
);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  log_id INTEGER NOT NULL,
  rating TEXT NOT NULL, -- correct | partial | incorrect
  reviewer TEXT,
  note TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(log_id) REFERENCES logs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS security_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT DEFAULT CURRENT_TIMESTAMP,
  type TEXT NOT NULL, -- prompt_injection | repeated_question | permission_denied
  user_id TEXT,
  channel_id TEXT,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS config_profiles (
  name TEXT PRIMARY KEY,
  data TEXT NOT NULL, -- JSON snapshot of config keys
  saved_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS document_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL,
  version TEXT NOT NULL,
  content TEXT NOT NULL,
  replaced_by TEXT,
  archived_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(document_id) REFERENCES documents(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS knowledge_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL, -- google_doc, google_sheet
  source_url TEXT NOT NULL,
  external_id TEXT, -- e.g. the Google Doc/Sheet ID extracted from the URL
  document_id INTEGER NOT NULL,
  content_hash TEXT,
  sheet_purpose TEXT, -- google_sheet only: member_roster | academy_records | audit_records | grant_database | tax_table | war_assignments | other | NULL
  sync_enabled INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT,
  last_sync_status TEXT,
  added_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(document_id) REFERENCES documents(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS nation_links (
  discord_id TEXT PRIMARY KEY,
  nation_id INTEGER NOT NULL UNIQUE,
  nation_name TEXT,
  leader_name TEXT,
  linked_by TEXT,
  method TEXT, -- self_verified | admin_override
  linked_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- ===== Engagement module (jokes, brain challenge, facts, word of the day, trivia) =====
-- Zero AI: everything here is local content, scheduling and scoring.
CREATE TABLE IF NOT EXISTS engage_content (       -- content added by this server's admins
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  feature TEXT NOT NULL,
  category TEXT,
  data TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  added_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_engage_content_feature ON engage_content (feature, enabled);
CREATE TABLE IF NOT EXISTS engage_builtin_state ( -- built-in items an admin switched off
  key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS engage_history (       -- what was posted when (duplicate prevention)
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  feature TEXT NOT NULL,
  content_key TEXT NOT NULL,
  posted_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_engage_history ON engage_history (feature, posted_at);
CREATE TABLE IF NOT EXISTS engage_events (        -- a posted challenge / trivia question
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  feature TEXT NOT NULL,
  content_key TEXT NOT NULL,
  kind TEXT NOT NULL,                              -- public | personal
  owner_id TEXT,
  channel_id TEXT,
  message_id TEXT,
  posted_at INTEGER NOT NULL,
  reveal_at INTEGER,
  revealed_at INTEGER,
  status TEXT NOT NULL DEFAULT 'open',
  snapshot TEXT NOT NULL                           -- frozen copy of the question (answers stay server-side)
);
CREATE INDEX IF NOT EXISTS idx_engage_events_open ON engage_events (status, reveal_at);
CREATE TABLE IF NOT EXISTS engage_answers (
  event_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  last_attempt_at INTEGER,
  solved_at INTEGER,
  PRIMARY KEY (event_id, user_id)
);
CREATE TABLE IF NOT EXISTS engage_scores (        -- the points ledger; UNIQUE(user, award_key) = no double scoring
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  feature TEXT NOT NULL,
  points INTEGER NOT NULL,
  award_key TEXT NOT NULL,
  event_id INTEGER,
  awarded_at INTEGER NOT NULL,
  day TEXT NOT NULL,
  week TEXT NOT NULL,
  month TEXT NOT NULL,
  UNIQUE (user_id, award_key)
);
CREATE INDEX IF NOT EXISTS idx_engage_scores_month ON engage_scores (month, user_id);
CREATE INDEX IF NOT EXISTS idx_engage_scores_week ON engage_scores (week, user_id);
CREATE INDEX IF NOT EXISTS idx_engage_scores_day ON engage_scores (day, user_id);
CREATE TABLE IF NOT EXISTS engage_state (         -- schedule bookkeeping (next due times, post counters…)
  name TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS engage_monthly_winners (
  month TEXT PRIMARY KEY,
  announced_at INTEGER NOT NULL,
  top TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sheet_data (
  document_id INTEGER PRIMARY KEY,
  data TEXT NOT NULL, -- JSON: [{name, headers: [...], rows: [[...], ...]}, ...] — one entry per tab
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(document_id) REFERENCES documents(id) ON DELETE CASCADE
);
`;

const GLOBAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- Bot-wide usage of the (shared) AI provider. guild_id says which server caused the call.
CREATE TABLE IF NOT EXISTS api_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT DEFAULT CURRENT_TIMESTAMP,
  provider TEXT NOT NULL,
  purpose TEXT NOT NULL, -- classify | answer | embed | translate | translate_write | translate_ui
  prompt_tokens INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0,
  guild_id TEXT
);

-- Per-member language preferences: a person's own choice, shared across servers.
-- Deliberately minimal (Discord ID + language codes). response_language NULL = auto-detect;
-- translation_language NULL = the member's Discord app language, then English.
CREATE TABLE IF NOT EXISTS member_language_prefs (
  discord_id TEXT PRIMARY KEY,
  response_language TEXT,
  translation_language TEXT,
  write_language TEXT,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- UNAI's own fixed interface strings translated per language. Static text only.
CREATE TABLE IF NOT EXISTS ui_translations (
  lang TEXT NOT NULL,
  key TEXT NOT NULL,
  source_hash TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (lang, key)
);

-- Translation usage accounting: WHO, WHEN, WHICH SERVER — never any text.
-- Backs the per-member limits, each server's daily caps and the bot-wide per-minute cap.
CREATE TABLE IF NOT EXISTS translation_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_id TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_translation_events_user ON translation_events (discord_id, ts);
CREATE INDEX IF NOT EXISTS idx_translation_events_ts ON translation_events (ts);

-- Per-server, per-day counters for the admin usage view (Pacific-time day). Counters only.
CREATE TABLE IF NOT EXISTS translation_stats (
  day TEXT NOT NULL,
  guild_id TEXT NOT NULL,
  cache_hits INTEGER DEFAULT 0,
  limit_blocks INTEGER DEFAULT 0,
  quota_blocks INTEGER DEFAULT 0,
  failures INTEGER DEFAULT 0,
  local_skips INTEGER DEFAULT 0,
  PRIMARY KEY (day, guild_id)
);
`;

// Tables that exist only in the global database. A copy of the legacy single-server
// file (see legacyMigration.js) has them dropped when it becomes a server database.
const GLOBAL_ONLY_TABLES = ['api_usage', 'member_language_prefs', 'ui_translations', 'translation_events', 'translation_daily', 'translation_stats'];

function addColumnIfMissing(handle, table, columnDef) {
  try {
    handle.exec(`ALTER TABLE ${table} ADD COLUMN ${columnDef}`);
  } catch (err) {
    if (!/duplicate column/i.test(err.message)) throw err;
  }
}

// --- Lightweight in-place migrations for columns added after earlier releases ---
function migrateGuild(handle) {
  addColumnIfMissing(handle, 'logs', 'topic TEXT');
  addColumnIfMissing(handle, 'logs', 'language TEXT');
  addColumnIfMissing(handle, 'faq', 'updated_at TEXT');
  addColumnIfMissing(handle, 'faq', 'edited_by TEXT');
  // 1 = Doctrine/Constitution/official policy & resolutions (highest authority)
  // 2 = Internal guides and handbooks
  // 3 = Official Politics & War documentation
  // 4 = Community guides and other external sources (lowest stored-document authority)
  // (Priority 5, "general AI knowledge", is never a stored document.)
  addColumnIfMissing(handle, 'documents', 'priority INTEGER NOT NULL DEFAULT 2');
  addColumnIfMissing(handle, 'knowledge_sources', 'sheet_purpose TEXT');
}
function migrateGlobal(handle) {
  addColumnIfMissing(handle, 'member_language_prefs', 'write_language TEXT');
  addColumnIfMissing(handle, 'translation_events', "kind TEXT DEFAULT 'in'");
  addColumnIfMissing(handle, 'translation_events', 'guild_id TEXT');
  addColumnIfMissing(handle, 'api_usage', 'guild_id TEXT');
  addColumnIfMissing(handle, 'translation_stats', 'local_skips INTEGER DEFAULT 0');
  handle.exec('CREATE INDEX IF NOT EXISTS idx_translation_events_guild ON translation_events (guild_id, ts)');
}

// ---------- the global database ----------
const globalHandle = new Database(basePath);
globalHandle.pragma('journal_mode = WAL');
globalHandle.exec(GLOBAL_SCHEMA);
migrateGlobal(globalHandle);

// ---------- per-server databases ----------
const als = new AsyncLocalStorage();
const guildHandles = new Map();   // serverId -> Database
const openHooks = [];             // run once for each server database when it is first opened

class NoGuildContextError extends Error {
  constructor() {
    super('No Discord server in scope for this database access. Wrap the code in db.runInGuild(serverId, …) (or db.bind/bindEmitter for timers and collectors).');
    this.name = 'NoGuildContextError';
  }
}

const validId = id => /^\d{5,25}$/.test(String(id));
const guildFile = id => path.join(guildsDir, `${id}.db`);

function openGuild(id) {
  id = String(id);
  if (!validId(id)) throw new Error(`Invalid server id: ${id}`);
  let handle = guildHandles.get(id);
  if (handle) return handle;

  if (inMemory) handle = new Database(':memory:');
  else { fs.mkdirSync(guildsDir, { recursive: true }); handle = new Database(guildFile(id)); handle.pragma('journal_mode = WAL'); }
  handle.exec(GUILD_SCHEMA);
  migrateGuild(handle);
  guildHandles.set(id, handle);   // registered BEFORE hooks run so hooks can use db.prepare for this server
  als.run(id, () => { for (const hook of openHooks) hook(id); });
  return handle;
}

// Prepared statements are cached per database handle (modules prepare lazily, per call).
const stmtCache = new WeakMap();
function statement(handle, sql) {
  let m = stmtCache.get(handle);
  if (!m) { m = new Map(); stmtCache.set(handle, m); }
  let st = m.get(sql);
  if (!st) { st = handle.prepare(sql); m.set(sql, st); }
  return st;
}

/** A database-like facade whose target handle is decided at call time. */
function facade(resolve) {
  return {
    prepare: sql => ({
      run: (...a) => statement(resolve(), sql).run(...a),
      get: (...a) => statement(resolve(), sql).get(...a),
      all: (...a) => statement(resolve(), sql).all(...a),
      iterate: (...a) => statement(resolve(), sql).iterate(...a)
    }),
    exec: sql => resolve().exec(sql),
    pragma: (...a) => resolve().pragma(...a),
    transaction: fn => (...args) => resolve().transaction(fn)(...args)
  };
}

const db = facade(() => {
  const id = als.getStore();
  if (!id) throw new NoGuildContextError();
  return openGuild(id);
});

db.global = facade(() => globalHandle);

/** Runs fn with `serverId` as the current server (works across awaits). */
db.runInGuild = (serverId, fn) => {
  if (!validId(serverId)) throw new Error(`Invalid server id: ${serverId}`);
  return als.run(String(serverId), fn);
};
/** Sets the current server for the rest of this async flow (startup code and tests). */
db.enterGuild = serverId => { if (!validId(serverId)) throw new Error(`Invalid server id: ${serverId}`); als.enterWith(String(serverId)); };
db.currentGuildId = () => als.getStore() || null;
/** Re-attaches the CURRENT server to a callback that will run later (timers, event listeners). */
db.bind = fn => {
  const id = als.getStore();
  return id ? (...a) => als.run(id, () => fn(...a)) : fn;
};
/** Makes every listener added to `emitter` afterwards run in the server scope that was current now. */
db.bindEmitter = emitter => {
  const on = emitter.on.bind(emitter);
  emitter.on = (event, fn) => on(event, db.bind(fn));
  return emitter;
};
/** Registers code to run (inside that server's scope) the first time a server's database is opened. */
db.onGuildOpen = fn => { openHooks.push(fn); };
/** Opens (creating if needed) a server's database without running any code in its scope. */
db.ensureGuild = serverId => { openGuild(serverId); };
db.guildFileExists = serverId => (inMemory ? guildHandles.has(String(serverId)) : fs.existsSync(guildFile(serverId)));
db.guildFilePath = guildFile;
db.GLOBAL_ONLY_TABLES = GLOBAL_ONLY_TABLES;
db.globalHandle = globalHandle;     // raw handle: legacy migration only
db.inMemory = inMemory;
db.NoGuildContextError = NoGuildContextError;

module.exports = db;
