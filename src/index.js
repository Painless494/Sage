// ============================================================
// UNAI Entry Point
// ============================================================
require('dotenv').config();
const { Client, GatewayIntentBits, Partials, Collection, Events } = require('discord.js');

require('./config/db'); // ensures schema exists before anything else runs

const configManager = require('./config/configManager');
const decisionEngine = require('./engine/decisionEngine');
const sourceManager = require('./knowledge/sourceManager');
const aiCommand = require('./commands/aiCommand');
const knowledgeCommand = require('./commands/knowledgeCommand');
const faqCommand = require('./commands/faqCommand');
const reviewCommand = require('./commands/reviewCommand');
const profileCommand = require('./commands/profileCommand');
const backupCommand = require('./commands/backupCommand');
const sourcesCommand = require('./commands/sourcesCommand');
const pnwCommand = require('./commands/pnwCommand');
const helpCommand = require('./commands/helpCommand');
const languageCommand = require('./commands/languageCommand');
const translateCommand = require('./commands/translateCommand');
const translateMessageCommand = require('./commands/translateMessageCommand');
const translationSettingsCommand = require('./commands/translationSettingsCommand');
const writeCommand = require('./commands/writeCommand');
const replyInTheirLanguageCommand = require('./commands/replyInTheirLanguageCommand');
const jokeCommand = require('./commands/jokeCommand');
const factCommand = require('./commands/factCommand');
const wordCommand = require('./commands/wordCommand');
const triviaCommand = require('./commands/triviaCommand');
const brainCommand = require('./commands/brainCommand');
const leaderboardCommand = require('./commands/leaderboardCommand');
const engageCommand = require('./commands/engageCommand');
const engagementInteractions = require('./engagement/interactions');
const engagementScheduler = require('./engagement/scheduler');
const botCapabilities = require('./engine/botCapabilities');
const reactionTranslate = require('./translation/reactionTranslate');
const db = require('./config/db');
const guildAccess = require('./guildAccess');
const legacyMigration = require('./legacyMigration');
const freeQuota = require('./translation/freeQuota');
const { paginateLines } = require('./help/textPaginator');
const { registerCommands } = require('./registerCommands');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessageReactions // 🌐 reaction translation (not a privileged intent)
  ],
  // Message/Reaction/User partials let reactions on older, uncached messages still reach us.
  partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User]
});

client.commands = new Collection();
for (const cmd of [
  aiCommand, knowledgeCommand, faqCommand, reviewCommand, profileCommand, backupCommand, sourcesCommand, pnwCommand, helpCommand,
  languageCommand, translateCommand, translateMessageCommand, translationSettingsCommand,
  writeCommand, replyInTheirLanguageCommand,
  jokeCommand, factCommand, wordCommand, triviaCommand, brainCommand, leaderboardCommand, engageCommand
]) {
  client.commands.set(cmd.data.name, cmd);
}
// Lets UNAI explain its own member-facing commands in any language.
botCapabilities.setCommands(client.commands);

client.once(Events.ClientReady, async c => {
  console.log(`[UNAI] Logged in as ${c.user.tag}`);
  console.log(`[UNAI] Serving ${c.guilds.cache.size} guild(s).`);

  // Who runs the bot (can change bot-wide settings): the application owner + BOT_OWNER_IDS.
  await guildAccess.loadOperatorsFrom(c);

  // Engagement module (jokes, brain challenge, facts, words, trivia): a once-a-minute scheduler. Zero AI.
  engagementScheduler.start(c, guildAccess);

  // Optional allowlist: leave any server that isn't on it.
  for (const g of [...c.guilds.cache.values()]) {
    if (!guildAccess.isGuildAllowed(g.id)) {
      console.warn(`[UNAI] Server ${g.name} (${g.id}) is not in ALLOWED_GUILD_IDS — leaving it.`);
      await g.leave().catch(() => {});
    }
  }

  // Old single-server installs: hand the existing data to the server that owns it (copy, original kept).
  try {
    const mig = legacyMigration.run([...c.guilds.cache.keys()]);
    if (!['skipped', 'done', 'none'].includes(mig.status)) console.log(`[UNAI] Data migration: ${mig.message}`);
  } catch (err) {
    console.error('[UNAI] Data migration failed (the original data file is untouched):', err.message);
  }

  // Give every server its own database (settings seeded, free-tier limits applied).
  for (const g of c.guilds.cache.values()) db.ensureGuild(g.id);

  if (!process.env.GEMINI_API_KEY) console.error('[UNAI] GEMINI_API_KEY is not set: AI answers and translation are unavailable.');
  console.log(`[UNAI] AI mode: ${require('./ai/providerManager').isFreeOnly() ? 'FREE-ONLY (Gemini free tier; paid providers blocked)' : 'FREE_ONLY_MODE=false (other providers allowed)'}`);
  if (process.env.DISCORD_GUILD_ID && c.guilds.cache.size > 1) {
    console.warn('[UNAI] DISCORD_GUILD_ID is set, so slash commands are registered for that one server only. Unset it to make them available in every server.');
  }

  // Auto-register slash/context commands so `npm run deploy-commands` is no
  // longer needed. Skipped when nothing changed; a failure never stops the bot.
  // Set AUTO_REGISTER_COMMANDS=false to opt out.
  if (process.env.AUTO_REGISTER_COMMANDS !== 'false') {
    try {
      const r = await registerCommands([...client.commands.values()]);
      console.log(r.registered
        ? `[UNAI] Registered ${r.count} commands (${r.scope}).`
        : `[UNAI] Commands already up to date (${r.count}, ${r.scope}).`);
    } catch (err) {
      console.error('[UNAI] Command registration failed (bot continues with previously registered commands):', err.message);
    }
  }

  // Periodic knowledge source sync (Section 39 - Automatic Knowledge Updates), now per
  // server: every few minutes each server whose own interval has elapsed is synced inside
  // its own scope. A server in lockdown is skipped, and resumes by itself when lockdown ends.
  if (process.env.AUTO_SOURCE_SYNC !== 'false') {
    const lastRun = new Map();
    const tick = async () => {
      for (const g of client.guilds.cache.values()) {
        if (!guildAccess.isGuildAllowed(g.id)) continue;
        await db.runInGuild(g.id, async () => {
          if (configManager.getBool('lockdown_enabled')) return;
          const minutes = configManager.getNumber('google_doc_sync_interval_minutes') || 60;
          if (Date.now() - (lastRun.get(g.id) || 0) < minutes * 60 * 1000) return;
          lastRun.set(g.id, Date.now());
          try {
            const changed = (await sourceManager.syncAllDueSources()).filter(r => r.synced);
            console.log(`[UNAI] Knowledge source sync (${g.id}): ${changed.length ? `${changed.length} source(s) updated` : 'no changes'}.`);
          } catch (err) {
            console.error(`[UNAI] Knowledge source sync failed (${g.id}):`, err.message);
          }
        });
      }
    };
    setTimeout(tick, 2 * 60 * 1000);
    setInterval(tick, 5 * 60 * 1000);
  } else {
    console.log('[UNAI] Automatic knowledge sync is disabled.');
  }
});

// A new server: give it its own database straight away. A removed server's data is kept
// (re-inviting restores it); delete data/guilds/<id>.db to erase it.
client.on(Events.GuildCreate, async guild => {
  if (!guildAccess.isGuildAllowed(guild.id)) {
    console.warn(`[UNAI] Invited to ${guild.name} (${guild.id}), which is not in ALLOWED_GUILD_IDS — leaving.`);
    return guild.leave().catch(() => {});
  }
  db.ensureGuild(guild.id);
  console.log(`[UNAI] Joined server ${guild.name} (${guild.id}); now serving ${client.guilds.cache.size} server(s).`);
});
client.on(Events.GuildDelete, guild => {
  console.log(`[UNAI] Removed from server ${guild.name || ''} (${guild.id}). Its data is kept in data/guilds/${guild.id}.db — delete that file to erase it.`);
});

client.on(Events.InteractionCreate, async interaction => {
  // Buttons and forms on posted engagement questions (they must keep working after a restart).
  if ((interaction.isButton() || interaction.isModalSubmit()) && String(interaction.customId).startsWith('eng:')) {
    if (!interaction.guildId || !guildAccess.isGuildAllowed(interaction.guildId)) return;
    return db.runInGuild(interaction.guildId, () => engagementInteractions.handle(interaction));
  }

  const isCommand = interaction.isChatInputCommand() || interaction.isMessageContextMenuCommand();
  if (!isCommand && !interaction.isAutocomplete()) return; // buttons/forms belong to the collectors that created them

  // Everything below runs inside the server's own data scope (see config/db.js).
  if (!interaction.guildId) {
    if (isCommand) await interaction.reply({ content: 'UNAI works inside servers only — please use it in a server channel.', flags: 64 }).catch(() => {});
    return;
  }
  if (!guildAccess.isGuildAllowed(interaction.guildId)) {
    if (isCommand) await interaction.reply({ content: 'UNAI is not enabled for this server.', flags: 64 }).catch(() => {});
    return;
  }
  return db.runInGuild(interaction.guildId, () => handleInteraction(interaction));
});

async function handleInteraction(interaction) {
  // Language pickers (/language, /translate) suggest languages as you type.
  if (interaction.isAutocomplete()) {
    const cmd = client.commands.get(interaction.commandName);
    if (cmd?.autocomplete) {
      await cmd.autocomplete(interaction).catch(err => console.error(`[UNAI] Autocomplete error in /${interaction.commandName}:`, err.message));
    }
    return;
  }

  // Slash commands, plus the "Translate Message" entry in the message Apps menu.
  if (!interaction.isChatInputCommand() && !interaction.isMessageContextMenuCommand()) return;
  const command = client.commands.get(interaction.commandName);
  if (!command) return;

  try {
    await command.execute(interaction);
  } catch (err) {
    console.error(`[UNAI] Error running /${interaction.commandName}:`, err);

    // Code 10062 = "Unknown interaction": Discord invalidates the interaction
    // token 3 seconds after it's created if nothing has acknowledged it yet.
    // Trying to reply to it again just throws the same error a second time,
    // so there's nothing more to do here — it's usually a one-off network
    // hiccup, not a bug. If this happens repeatedly, it means something in
    // execute() is doing slow work (a slow database call, a hung network
    // request) before its first interaction.reply()/deferReply() call.
    if (err.code === 10062) return;

    const payload = { content: 'Something went wrong running that command. Check the bot logs.', ephemeral: true };
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(payload).catch(() => {});
    } else {
      await interaction.reply(payload).catch(() => {});
    }
  }
}

// 🌐 reaction on any message -> private translation by DM (see reactionTranslate.js)
client.on(Events.MessageReactionAdd, (reaction, user) => {
  const guildId = reaction.message?.guildId;
  if (!guildId || !guildAccess.isGuildAllowed(guildId)) return;
  db.runInGuild(guildId, () => reactionTranslate.handleReactionAdd(reaction, user))
    .catch(err => console.error('[UNAI] Reaction handler error:', err.message));
});

client.on(Events.MessageCreate, message => {
  if (!message.guild || message.author.bot || message.webhookId) return; // DMs are out of scope; bots are never answered
  if (!guildAccess.isGuildAllowed(message.guild.id)) return;
  return db.runInGuild(message.guild.id, () => handleMessage(message));
});

async function handleMessage(message) {
  try {
    if (message.author.bot || message.webhookId) return; // Section 12
    if (!message.guild) return; // DMs out of scope for v1
    if (!message.content?.trim()) return;

    const wasMentioned = message.mentions.has(client.user.id);

    const result = await decisionEngine.process(message, {
      wasMentioned,
      guildMember: message.member
    });

    if (result.action !== 'respond') return;

    // Discord messages cap at 2000 characters. A normal single answer
    // almost always fits in one message, but a multi-question batch
    // reply can easily run much longer — truncating it would silently
    // cut off later answers in the middle. Split on line boundaries
    // (reusing the same paginator built for /help) and send each page
    // as its own message instead: first as a reply, the rest as
    // follow-up sends in the same channel.
    const pages = paginateLines(result.payload.text.split('\n'), 1900);
    for (let i = 0; i < pages.length; i++) {
      if (i === 0) {
        await message.reply({ content: pages[i] });
      } else {
        await message.channel.send({ content: pages[i] });
      }
    }

    if (result.payload.escalate) {
      const escalationChannelId = configManager.get('escalation_channel_id');
      if (escalationChannelId) {
        const channel = await message.guild.channels.fetch(escalationChannelId).catch(() => null); // this server's own channel only
        if (channel) {
          await channel.send({
            content: `🚩 **UNAI Escalation** — a question in ${message.channel} may need government attention.\n**User:** ${message.author}\n**Question:** ${message.content.slice(0, 500)}\n**Link:** ${message.url}`
          }).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.error('[UNAI] Error handling message:', err);
    // Fail safely and silently to the user (Section 98) — errors go to logs, not chat.
  }
}

client.login(process.env.DISCORD_TOKEN);
