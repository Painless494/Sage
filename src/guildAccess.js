// ============================================================
// Who may use the bot, and who runs it.
//
// Servers: UNAI works in any server it is invited to, each with fully separate data
// (see config/db.js). If you want to limit that, set ALLOWED_GUILD_IDS to a
// comma-separated list of server IDs; the bot then ignores every other server and
// leaves it when invited. Leave it unset to allow any server.
//
// Operator: the person who runs the bot (the Discord application's owner or team
// members, plus anyone listed in BOT_OWNER_IDS). Operator-only controls change things
// shared by EVERY server (the AI quota settings), so a server's own admins can't touch
// them. Ordinary server settings stay with each server's admins.
// ============================================================
const parseIds = value => String(value || '').split(/[,\s]+/).map(s => s.trim()).filter(s => /^\d{5,25}$/.test(s));

const allowed = () => parseIds(process.env.ALLOWED_GUILD_IDS);

/** True if this server may use the bot (always true when no allowlist is set). */
function isGuildAllowed(guildId) {
  const list = allowed();
  return list.length === 0 || list.includes(String(guildId));
}

const operators = new Set(parseIds(process.env.BOT_OWNER_IDS));

/** Adds the Discord application's owner(s) — call once the client is ready. */
async function loadOperatorsFrom(client) {
  try {
    const app = await client.application.fetch();
    const owner = app.owner;
    if (owner?.members) for (const m of owner.members.values()) operators.add(m.user?.id || m.id);   // a team
    else if (owner?.id) operators.add(owner.id);
  } catch (err) {
    console.warn('[UNAI] Could not read the application owner; set BOT_OWNER_IDS to name the bot operator(s):', err.message);
  }
}

function isOperator(userId) {
  return operators.has(String(userId));
}

/** Replies and returns false unless the user is the bot operator. For settings shared by every server. */
async function requireOperator(interaction) {
  if (isOperator(interaction.user.id)) return true;
  const payload = { content: 'That setting affects every server UNAI is in (the shared AI quota), so only the bot\'s operator can change it. Server admins can still change everything that belongs to this server.', flags: 64 };
  if (interaction.deferred || interaction.replied) await interaction.editReply(payload).catch(() => {});
  else await interaction.reply(payload).catch(() => {});
  return false;
}

module.exports = { isGuildAllowed, isOperator, requireOperator, loadOperatorsFrom, parseIds };
