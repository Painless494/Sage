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
const guildAccess = require('../guildAccess');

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
      .addIntegerOption(o => o.setName('per_user_hour').setDescription('Reading translations per member per hour').setRequired(false).setMinValue(1).setMaxValue(10000))
      .addIntegerOption(o => o.setName('per_user_day').setDescription('Reading translations per member per 24 hours').setRequired(false).setMinValue(1).setMaxValue(100000))
      .addIntegerOption(o => o.setName('per_server_day').setDescription('Exact server allocation per day (0 = automatic from the free quota)').setRequired(false).setMinValue(0).setMaxValue(100000))
      .addIntegerOption(o => o.setName('write_per_hour').setDescription('Writing translations per member per hour').setRequired(false).setMinValue(1).setMaxValue(10000))
      .addIntegerOption(o => o.setName('write_per_day').setDescription('Writing translations per member per 24 hours').setRequired(false).setMinValue(1).setMaxValue(100000))
      .addIntegerOption(o => o.setName('write_per_server_day').setDescription('Exact writing allocation per day (0 = automatic)').setRequired(false).setMinValue(0).setMaxValue(100000))
      .addIntegerOption(o => o.setName('member_share_percent').setDescription('Fair share: most one member may use of the daily allocation, % (100 = off)').setRequired(false).setMinValue(1).setMaxValue(100))
      .addIntegerOption(o => o.setName('server_share_percent').setDescription('Server allocation as % of the free quota (default 60)').setRequired(false).setMinValue(1).setMaxValue(100))
      .addIntegerOption(o => o.setName('write_share_percent').setDescription('Writing\'s share of the allocation, % (default 40)').setRequired(false).setMinValue(1).setMaxValue(100))
      .addIntegerOption(o => o.setName('auto_share_percent').setDescription('Automatic translation\'s share of the allocation, % (default 20)').setRequired(false).setMinValue(0).setMaxValue(100))
      .addIntegerOption(o => o.setName('per_minute').setDescription('Bot-wide translations per minute [Operator]').setRequired(false).setMinValue(1).setMaxValue(60))
      .addIntegerOption(o => o.setName('max_chars').setDescription('Longest text translated at once').setRequired(false).setMinValue(200).setMaxValue(4000)))
    .addSubcommand(sc => sc.setName('quota').setDescription('[Operator] Your Gemini free requests/day (from Google AI Studio)')
      .addIntegerOption(o => o.setName('free_requests_per_day').setDescription('Your model\'s free requests per day').setRequired(false).setMinValue(10).setMaxValue(100000))
      .addIntegerOption(o => o.setName('soft_percent').setDescription('Above this % of the quota only manual translation continues (default 75)').setRequired(false).setMinValue(20).setMaxValue(95))
      .addIntegerOption(o => o.setName('stop_percent').setDescription('HARD STOP: all translation pauses at this % of the quota (default 90)').setRequired(false).setMinValue(50).setMaxValue(98))
      .addBooleanOption(o => o.setName('localize_ui').setDescription('Translate UNAI\'s button/notice text per language (1 request per language, ever)').setRequired(false)))
    .addSubcommand(sc => sc.setName('model').setDescription('[Operator] Use a separate Gemini Flash-Lite model for translation')
      .addStringOption(o => o.setName('name').setDescription('Model id, e.g. gemini-3.1-flash-lite — or "default" to share the chat model').setRequired(true)))
    .addSubcommand(sc => sc.setName('resume').setDescription('[Operator] Clear a quota pause now (only if the quota has reset)'))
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
    `**Reading translations:** ${s.userHour}/${s.userHourLimit} this hour · ${s.userDay}/${s.userDayLimit} in 24 h`,
    `**Writing translations (/write, Reply in their language, Back-translate):** ${s.outHour}/${s.outHourLimit} this hour · ${s.outDay}/${s.outDayLimit} in 24 h`,
    `**Your share of today's free translations:** ${s.shareUsed} of ${s.shareLimit} *(a fair-share cap so everyone gets a turn; resets at midnight Pacific)*`,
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
  const pct = (used, total) => `${used} / ${total} (${Math.min(100, Math.round((used / Math.max(1, total)) * 100))}%)`;
  const chatProvider = configManager.get('ai_provider');
  const state = q.pausedUntil ? `⏸️ **Paused — free quota reached.** Resumes ${flow.when(q.pausedUntil)}.`
    : q.bucketUsed >= q.stopAt ? `⛔ **Hard stop reached.** Translation resumes ${flow.when(q.resetsAt)}.`
    : q.bucketUsed >= q.softAt ? `🟠 **Constrained:** only manual translation is allowed until ${flow.when(q.resetsAt)}.`
    : `🟢 Normal. The free quota resets ${flow.when(q.resetsAt)} (midnight Pacific).`;

  const lines = [
    '**Translation — free-tier status**',
    `**Translation:** ${on('translation_enabled')} · **🌐:** ${on('translation_reactions_enabled')} · **Multilingual answers:** ${on('multilingual_enabled')} · **Localised UI text:** ${String(configManager.get('translation_localize_ui')) === 'false' ? 'off' : 'on'}`,
    `**AI:** Gemini only (${ai.isFreeOnly() ? 'free-only ON' : '⚠️ FREE_ONLY_MODE off'}) · model \`${q.model}\` ${q.sharesQuota ? '(shares the free quota with chat)' : '(own free quota)'}`,
    `**Free quota used today (${q.sharesQuota ? 'chat + translation' : 'translation'}):** ${pct(q.bucketUsed, q.freeBudget)} · soft limit ${q.softAt} · **hard stop ${q.stopAt}**`,
    state,
    `**This server today:** ${pct(q.serverToday, l.serverLimit)} translations · writing ${pct(q.serverOutToday, l.serverOutLimit)} · automatic ${l.serverAutoToday}/${l.serverAutoLimit}`,
    `**Per member:** reading ${l.userHourLimit}/h, ${l.userDayLimit}/day · writing ${l.outHourLimit}/h, ${l.outDayLimit}/day · fair share ${l.shareLimit}/day · ${configManager.get('translation_rpm_limit')}/min bot-wide · ${configManager.get('translation_max_chars')} chars`,
    `**Requests avoided today:** ${q.cacheHits} cache hits · ${q.localSkips} already-in-language · **blocked** by limits ${q.limitBlocks}, by quota ${q.quotaBlocks} · failures ${q.failures}`
  ];
  if (chatProvider !== 'gemini') lines.push(`⚠️ /ai provider is set to ${chatProvider}; ${ai.isFreeOnly() ? 'free-only mode is routing everything to Gemini anyway.' : 'that provider may charge.'}`);
  lines.push('*UNAI\'s own tally; Google\'s AI Studio page is the source of truth. Full explanation: docs/TRANSLATION_LIMITS.md*');
  return interaction.editReply({ content: lines.join('\n').slice(0, 1990) });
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
        ['write_per_server_day', 'write_global_daily_limit'], ['member_share_percent', 'translation_member_share_percent'],
        ['server_share_percent', 'translation_quota_share_percent'], ['write_share_percent', 'write_share_percent'], ['auto_share_percent', 'translation_auto_share_percent'],
        ['per_minute', 'translation_rpm_limit'], ['max_chars', 'translation_max_chars']];
      let changed = 0;
      if (interaction.options.getInteger('per_minute') !== null && !(await guildAccess.requireOperator(interaction))) return; // bot-wide
      for (const [opt, key] of map) {
        const v = interaction.options.getInteger(opt);
        if (v !== null) { configManager.set(key, v); changed++; }
      }
      if (!changed) return interaction.editReply({ content: 'Give at least one limit to change.' });
      return adminStatus(interaction);
    }

    if (['quota', 'model', 'resume'].includes(sub) && !(await guildAccess.requireOperator(interaction))) return;

    if (sub === 'quota') {
      const free = interaction.options.getInteger('free_requests_per_day'), soft = interaction.options.getInteger('soft_percent'),
        stop = interaction.options.getInteger('stop_percent'), localize = interaction.options.getBoolean('localize_ui');
      if (free === null && soft === null && stop === null && localize === null) return interaction.editReply({ content: 'Give at least one value to change.' });
      const newSoft = soft ?? Number(configManager.get('free_tier_soft_percent') || 75), newStop = stop ?? Number(configManager.get('free_tier_stop_percent') || 90);
      if (newSoft > newStop) return interaction.editReply({ content: `The soft limit (${newSoft}%) can't be higher than the hard stop (${newStop}%).` });
      if (free !== null) configManager.set('free_tier_daily_requests', free);
      if (soft !== null) configManager.set('free_tier_soft_percent', soft);
      if (stop !== null) configManager.set('free_tier_stop_percent', stop);
      if (localize !== null) configManager.set('translation_localize_ui', localize);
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
