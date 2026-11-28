// ============================================================
// /translation-settings
//   view   — your two language settings + how much translation you have left
//   reset  — delete your saved language preferences
//   admin  — (High Government+) switches, limits and the free-quota meter:
//            status, toggle, reactions, responses, limits, quota, model, resume, blocked-channels
// ============================================================
const { SlashCommandBuilder } = require('discord.js');
const configManager = require('../config/configManager');
const permissionEngine = require('../permissions/permissionEngine');
const ai = require('../ai/providerManager');
const freeQuota = require('../translation/freeQuota');
const { isFreeTranslationModel } = require('../ai/geminiModels');
const languages = require('../i18n/languages');
const languagePrefs = require('../i18n/languagePrefs');
const limits = require('../translation/limits');
const flow = require('../translation/translateFlow');

const category = 'Language & Translation';
const memberFacing = true;

const data = new SlashCommandBuilder()
  .setName('translation-settings')
  .setDescription('View or manage your language and translation settings')
  .addSubcommand(sc => sc.setName('view').setDescription('Show your language settings and remaining translations'))
  .addSubcommand(sc => sc.setName('reset').setDescription('Delete your saved language preferences'))
  .addSubcommandGroup(g => g.setName('admin').setDescription('Server-wide translation controls (High Government and above)')
    .addSubcommand(sc => sc.setName('status').setDescription('Show server-wide translation settings and today\'s usage'))
    .addSubcommand(sc => sc.setName('toggle').setDescription('Turn all translation (Apps menu, 🌐, /translate, /write) on or off')
      .addBooleanOption(o => o.setName('enabled').setDescription('Enabled?').setRequired(true)))
    .addSubcommand(sc => sc.setName('responses').setDescription('Turn multilingual UNAI answers on or off')
      .addBooleanOption(o => o.setName('enabled').setDescription('Answer in members\' languages?').setRequired(true)))
    .addSubcommand(sc => sc.setName('reactions').setDescription('Turn the 🌐 reaction trigger on or off')
      .addBooleanOption(o => o.setName('enabled').setDescription('Enabled?').setRequired(true)))
    .addSubcommand(sc => sc.setName('limits').setDescription('Set translation usage limits')
      .addIntegerOption(o => o.setName('per_user_hour').setDescription('Translations per member per hour').setRequired(false).setMinValue(1).setMaxValue(100))
      .addIntegerOption(o => o.setName('per_user_day').setDescription('Translations per member per 24 hours').setRequired(false).setMinValue(1).setMaxValue(500))
      .addIntegerOption(o => o.setName('per_server_day').setDescription('Translations for the whole server per day').setRequired(false).setMinValue(1).setMaxValue(5000))
      .addIntegerOption(o => o.setName('write_per_hour').setDescription('Writing translations per member per hour').setRequired(false).setMinValue(1).setMaxValue(100))
      .addIntegerOption(o => o.setName('write_per_day').setDescription('Writing translations per member per 24 hours').setRequired(false).setMinValue(1).setMaxValue(500))
      .addIntegerOption(o => o.setName('write_per_server_day').setDescription('Writing translations server-wide per day (inside the overall cap)').setRequired(false).setMinValue(1).setMaxValue(5000))
      .addIntegerOption(o => o.setName('per_minute').setDescription('Server-wide translations per minute').setRequired(false).setMinValue(1).setMaxValue(60))
      .addIntegerOption(o => o.setName('max_chars').setDescription('Longest text translated at once').setRequired(false).setMinValue(200).setMaxValue(4000)))
    .addSubcommand(sc => sc.setName('quota').setDescription('Tell UNAI your Gemini free requests/day (from Google AI Studio)')
      .addIntegerOption(o => o.setName('free_requests_per_day').setDescription('Your model\'s free requests per day').setRequired(true).setMinValue(10).setMaxValue(100000)))
    .addSubcommand(sc => sc.setName('model').setDescription('Use a separate Gemini Flash-Lite model for translation (its own free quota)')
      .addStringOption(o => o.setName('name').setDescription('Model id, e.g. gemini-3.1-flash-lite — or "default" to share the chat model').setRequired(true)))
    .addSubcommand(sc => sc.setName('resume').setDescription('Clear a quota pause now (only helps if the quota really has reset)'))
    .addSubcommand(sc => sc.setName('blocked-channels').setDescription('Allow translating messages in channels blocked with /ai blacklist?')
      .addBooleanOption(o => o.setName('allowed').setDescription('Allow?').setRequired(true))));

function describe(code, fallbackText) {
  return code ? languages.displayName(code) : fallbackText;
}

async function viewSettings(interaction) {
  const userId = interaction.user.id;
  const prefs = languagePrefs.get(userId);
  const localeCode = languages.fromDiscordLocale(interaction.locale);
  const s = limits.status(userId);

  const translationLine = prefs.translation
    ? languages.displayName(prefs.translation)
    : `${languages.displayName(localeCode || 'en')} *(default — your Discord app language)*`;

  const lines = [
    '**Your language settings**',
    `**UNAI answers you in:** ${describe(prefs.response, '*Auto-detect — I match the language you write in*')}`,
    `**Messages translate into:** ${translationLine}`,
    `**Reading translations used:** ${s.userHour} of ${s.userHourLimit} this hour · ${s.userDay} of ${s.userDayLimit} in the last 24 hours`,
    `**Writing translations used (/write, Reply in their language, Back-translate):** ${s.outHour} of ${s.outHourLimit} this hour · ${s.outDay} of ${s.outDayLimit} in the last 24 hours`,
    '',
    'Change either with `/language`. Translate a message with long-press / right-click → **Apps → Translate Message** (private, only you see it) or react to it with 🌐 (delivered by DM).',
    '*UNAI stores just your two language choices — never message text or translations.*'
  ];
  return interaction.editReply({ content: lines.join('\n') });
}

async function resetSettings(interaction) {
  const removed = languagePrefs.remove(interaction.user.id);
  return interaction.editReply({
    content: removed
      ? 'Your saved language preferences were deleted. UNAI will match the language you write in, and translate into your Discord app language.'
      : 'You had no saved language preferences — nothing to delete.'
  });
}

async function adminStatus(interaction) {
  const q = freeQuota.snapshot();
  const on = k => (configManager.getBool(k) ? 'on' : 'off');
  const l = limits.status(interaction.user.id);
  const meter = (used, total) => `${used} / ${total} (${Math.min(100, Math.round((used / total) * 100))}%)`;
  const chatProvider = configManager.get('ai_provider');

  const lines = [
    '**Translation — free-tier status**',
    `**Translation:** ${on('translation_enabled')} · **🌐 reactions:** ${on('translation_reactions_enabled')} · **Multilingual answers:** ${on('multilingual_enabled')}`,
    `**AI:** Gemini only (${ai.isFreeOnly() ? 'free-only mode ON' : '⚠️ FREE_ONLY_MODE is off'}) · translation model: \`${q.model}\` ${q.sharesQuota ? '(shares its free quota with chat)' : '(own free quota)'}`,
    `**Free quota used today (${q.sharesQuota ? 'chat + translation' : 'translation'}):** ${meter(q.bucketUsed, q.freeBudget)} — translation pauses at ${q.stopAt}`,
    `**Translations today (server, all kinds):** ${meter(q.serverToday, l.serverLimit)} · **of which writing:** ${meter(q.serverOutToday, l.serverOutLimit)} · **cache hits:** ${q.cacheHits} · **blocked by limits:** ${q.limitBlocks} · **blocked by quota:** ${q.quotaBlocks} · **failures:** ${q.failures}`,
    `**Limits — reading:** ${l.userHourLimit}/member/hour · ${l.userDayLimit}/member/day · **writing:** ${l.outHourLimit}/member/hour · ${l.outDayLimit}/member/day · ${configManager.get('translation_rpm_limit')}/minute · ${configManager.get('translation_max_chars')} characters per request · cache ${configManager.get('translation_cache_minutes')} min (memory only)`,
    q.pausedUntil ? `⏸️ **Paused — free quota reached.** Resumes ${flow.when(q.pausedUntil)}.` : `The free quota resets ${flow.when(q.resetsAt)} (midnight Pacific).`,
    `**Blocked channels:** translation ${configManager.getBool('translation_in_blocked_channels') ? 'allowed' : 'not allowed'}`
  ];
  if (chatProvider !== 'gemini') lines.push(`⚠️ /ai provider is set to ${chatProvider}; ${ai.isFreeOnly() ? 'free-only mode is routing everything to Gemini anyway.' : 'that provider may charge.'}`);
  lines.push('*Counts are UNAI\'s own tally. Google\'s AI Studio rate-limit page is the source of truth for your real quota.*');
  return interaction.editReply({ content: lines.join('\n') });
}

async function execute(interaction) {
  const group = interaction.options.getSubcommandGroup(false);
  const sub = interaction.options.getSubcommand();

  if (group === 'admin' && !permissionEngine.requireAdmin(interaction)) return; // replies itself on denial

  await interaction.deferReply({ flags: flow.EPHEMERAL });

  if (!group) {
    if (sub === 'view') return viewSettings(interaction);
    if (sub === 'reset') return resetSettings(interaction);
  }

  if (group === 'admin') {
    if (sub === 'status') return adminStatus(interaction);

    if (sub === 'toggle') {
      const on = interaction.options.getBoolean('enabled');
      configManager.set('translation_enabled', on);
      return interaction.editReply({ content: `Translate Message and /translate are now **${on ? 'on' : 'off'}**.` });
    }

    if (sub === 'responses') {
      const on = interaction.options.getBoolean('enabled');
      configManager.set('multilingual_enabled', on);
      return interaction.editReply({
        content: on
          ? 'UNAI will answer members in their own language.'
          : 'Multilingual answers are **off** — UNAI replies exactly as it did before this feature (language preferences are kept).'
      });
    }

    if (sub === 'reactions') {
      const on = interaction.options.getBoolean('enabled');
      configManager.set('translation_reactions_enabled', on);
      return interaction.editReply({ content: `The 🌐 reaction trigger is now **${on ? 'on' : 'off'}**.` });
    }

    if (sub === 'limits') {
      const map = [['per_user_hour', 'translation_user_hourly_limit'], ['per_user_day', 'translation_user_daily_limit'],
        ['per_server_day', 'translation_global_daily_limit'], ['write_per_hour', 'write_user_hourly_limit'], ['write_per_day', 'write_user_daily_limit'],
        ['write_per_server_day', 'write_global_daily_limit'], ['per_minute', 'translation_rpm_limit'], ['max_chars', 'translation_max_chars']];
      let changed = 0;
      for (const [opt, key] of map) {
        const v = interaction.options.getInteger(opt);
        if (v !== null) { configManager.set(key, v); changed++; }
      }
      if (!changed) return interaction.editReply({ content: 'Give at least one limit to change.' });
      return adminStatus(interaction);
    }

    if (sub === 'quota') {
      configManager.set('free_tier_daily_requests', interaction.options.getInteger('free_requests_per_day'));
      return adminStatus(interaction);
    }

    if (sub === 'model') {
      const name = interaction.options.getString('name').trim();
      if (name.toLowerCase() === 'default') {
        configManager.set('translation_model', '');
        return interaction.editReply({ content: 'Translation will use the same Gemini model as chat.' });
      }
      if (!isFreeTranslationModel(name)) {
        return interaction.editReply({ content: 'Only Gemini **Flash-Lite** models are allowed for translation (the free, high-volume tier). Run `npm run list-gemini-models` to see which ones your key can use.' });
      }
      configManager.set('translation_model', name);
      return interaction.editReply({ content: `Translation will use \`${name}\`. If your key has no free quota for it, translation will pause itself — switch back with \`default\`.` });
    }

    if (sub === 'resume') {
      freeQuota.clearPauses();
      return interaction.editReply({ content: 'Quota pause cleared. If the free quota hasn\'t actually reset, translation will pause itself again on the next attempt.' });
    }

    if (sub === 'blocked-channels') {
      const allowed = interaction.options.getBoolean('allowed');
      configManager.set('translation_in_blocked_channels', allowed);
      return interaction.editReply({ content: `Translating messages from UNAI-blocked channels is now **${allowed ? 'allowed' : 'not allowed'}**.` });
    }
  }
}

module.exports = { data, execute, category, memberFacing };
