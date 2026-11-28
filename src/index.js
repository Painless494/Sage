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
const botCapabilities = require('./engine/botCapabilities');
const reactionTranslate = require('./translation/reactionTranslate');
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
  writeCommand, replyInTheirLanguageCommand
]) {
  client.commands.set(cmd.data.name, cmd);
}
// Lets UNAI explain its own member-facing commands in any language.
botCapabilities.setCommands(client.commands);

client.once(Events.ClientReady, async c => {
  console.log(`[UNAI] Logged in as ${c.user.tag}`);
  console.log(`[UNAI] Serving ${c.guilds.cache.size} guild(s).`);

  // Free-tier guardrails: lower the translation limits once on installs that predate them,
  // and say plainly what the AI configuration is.
  if (freeQuota.applyFreeProfileOnce()) console.log('[UNAI] Translation limits set to the free-tier profile (see /translation-settings admin status).');
  if (!process.env.GEMINI_API_KEY) console.error('[UNAI] GEMINI_API_KEY is not set: AI answers and translation are unavailable.');
  console.log(`[UNAI] AI mode: ${require('./ai/providerManager').isFreeOnly() ? 'FREE-ONLY (Gemini free tier; paid providers blocked)' : 'FREE_ONLY_MODE=false (other providers allowed)'}`);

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

  // Periodic knowledge source sync (Section 39 - Automatic Knowledge
  // Updates). Runs once shortly after startup, then on a fixed interval.
  // A lockdown check happens inside each run rather than skipping the
  // scheduler entirely, so sync resumes automatically the moment lockdown
  // is lifted without needing a restart.
const autoSyncEnabled =
    process.env.AUTO_SOURCE_SYNC !== 'false';

const intervalMinutes =
    configManager.getNumber('google_doc_sync_interval_minutes') || 60;

const runSync = async () => {
    if (configManager.getBool('lockdown_enabled')) return;

    try {
        const results = await sourceManager.syncAllDueSources();
        const changed = results.filter(r => r.synced);

        if (changed.length > 0) {
            console.log(`[UNAI] Knowledge source sync: ${changed.length} source(s) updated.`);
        } else {
            console.log('[UNAI] Knowledge source sync: no changes.');
        }
    } catch (err) {
        console.error('[UNAI] Knowledge source sync failed:', err.message);
    }
};

if (autoSyncEnabled) {
    setTimeout(runSync, 2 * 60 * 1000);
    setInterval(runSync, intervalMinutes * 60 * 1000);
} else {
    console.log('[UNAI] Automatic knowledge sync is disabled.');
}
});

client.on(Events.InteractionCreate, async interaction => {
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
});

// 🌐 reaction on any message -> private translation by DM (see reactionTranslate.js)
client.on(Events.MessageReactionAdd, (reaction, user) => {
  reactionTranslate.handleReactionAdd(reaction, user).catch(err => console.error('[UNAI] Reaction handler error:', err.message));
});

client.on(Events.MessageCreate, async message => {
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
        const channel = await client.channels.fetch(escalationChannelId).catch(() => null);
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
});

client.login(process.env.DISCORD_TOKEN);
