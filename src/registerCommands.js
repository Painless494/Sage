// ============================================================
// Command registration with Discord.
// Used at bot startup (src/index.js) so new or changed commands go
// live automatically, and by `npm run deploy-commands` for manual use.
// A hash of the command definitions is remembered, so restarts that
// change nothing make no Discord API call at all.
// ============================================================
const crypto = require('crypto');
const { REST, Routes } = require('discord.js');
const configManager = require('./config/configManager');

/**
 * @param {Array<{data: {toJSON: Function}}>} commandModules
 * @param {{force?: boolean}} [opts]
 * @returns {Promise<{registered: boolean, count: number, scope: string}>}
 */
async function registerCommands(commandModules, { force = false } = {}) {
  const body = commandModules.map(c => c.data.toJSON());
  const guildId = process.env.DISCORD_GUILD_ID;
  const scope = guildId ? `guild ${guildId}` : 'global';

  // Hash includes the scope so switching guild <-> global re-registers.
  const hash = crypto.createHash('sha256').update(JSON.stringify({ scope, body })).digest('hex');
  if (!force && configManager.get('commands_hash') === hash) {
    return { registered: false, count: body.length, scope };
  }

  const rest = new REST().setToken(process.env.DISCORD_TOKEN);
  const route = guildId
    ? Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID, guildId)
    : Routes.applicationCommands(process.env.DISCORD_CLIENT_ID);
  await rest.put(route, { body });

  configManager.set('commands_hash', hash);
  return { registered: true, count: body.length, scope };
}

module.exports = { registerCommands };
