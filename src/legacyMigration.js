// ============================================================
// One-time upgrade from the old single-server layout
//
// Before multi-server support, everything lived in one database file (data/unai.db).
// On first start of this version that file becomes the global database and the
// existing data has to be handed to the server it belongs to — otherwise that
// server would start from scratch. The data is COPIED (VACUUM INTO), never moved,
// so the original file stays as a backup.
//
// Which server owns the old data? In this order:
//   1. DISCORD_GUILD_ID, if set
//   2. the single server ID recorded in the old channel tables
//   3. the only server the bot is in
// If none of those is unambiguous nothing is copied and the bot says so: set
// DISCORD_GUILD_ID to the right server and restart. No other server can ever be
// given the old data.
// ============================================================
const Database = require('better-sqlite3');
const db = require('./config/db');
const configManager = require('./config/configManager');

const TENANT_MARKER_TABLE = 'role_permissions'; // exists only in a legacy single-server file

function legacyFileHasTenantData() {
  const row = db.globalHandle.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?").get(TENANT_MARKER_TABLE);
  return !!row;
}

function guildIdsRecordedInLegacyTables() {
  const ids = new Set();
  for (const table of ['channels', 'blocked_channels']) {
    try {
      for (const r of db.globalHandle.prepare(`SELECT DISTINCT guild_id FROM ${table}`).all()) if (r.guild_id) ids.add(String(r.guild_id));
    } catch { /* table missing: fine */ }
  }
  return [...ids];
}

/**
 * @param {string[]} currentGuildIds - servers the bot is in right now
 * @returns {{status: string, guildId?: string, message: string}}
 */
function run(currentGuildIds) {
  if (db.inMemory) return { status: 'skipped', message: 'in-memory database' };
  if (configManager.get('legacy_tenant_migrated') === 'true') return { status: 'done', message: 'already handled' };
  if (!legacyFileHasTenantData()) {
    configManager.set('legacy_tenant_migrated', 'true');
    return { status: 'none', message: 'fresh install, nothing to migrate' };
  }

  let target = (process.env.DISCORD_GUILD_ID || '').trim();
  let reason = 'DISCORD_GUILD_ID';
  if (!target) {
    const recorded = guildIdsRecordedInLegacyTables();
    if (recorded.length === 1) { target = recorded[0]; reason = 'the server recorded in the old data'; }
    else if (recorded.length === 0 && currentGuildIds.length === 1) { target = currentGuildIds[0]; reason = 'the only server the bot is in'; }
  }
  if (!/^\d{5,25}$/.test(target)) {
    return {
      status: 'ambiguous',
      message: 'Existing single-server data was found but I can\'t tell which server owns it. Set DISCORD_GUILD_ID to that server\'s ID and restart; until then no server receives it.'
    };
  }

  if (db.guildFileExists(target)) {
    configManager.set('legacy_tenant_migrated', 'true');
    return { status: 'exists', guildId: target, message: `server ${target} already has its own database; the old data was left untouched in ${db.globalHandle.name}` };
  }

  const dest = db.guildFilePath(target);
  require('fs').mkdirSync(require('path').dirname(dest), { recursive: true });
  db.globalHandle.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);

  // The copy came from the old all-in-one file: remove the bot-wide tables so they exist in one place only.
  const copy = new Database(dest);
  for (const table of db.GLOBAL_ONLY_TABLES) copy.exec(`DROP TABLE IF EXISTS ${table}`);
  copy.close();

  configManager.set('legacy_tenant_migrated', 'true');
  return { status: 'migrated', guildId: target, message: `existing data copied to server ${target} (identified by ${reason}); the original file is untouched as a backup` };
}

module.exports = { run };
