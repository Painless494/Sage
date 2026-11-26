// ============================================================
// /translation-settings
//   view   — your two language settings + how much translation you have left
//   reset  — delete your saved language preferences
//   admin  — (High Government+) switches and limits:
//            status, toggle, responses, limits, provider, blocked-channels
// ============================================================
const { SlashCommandBuilder } = require('discord.js');
const configManager = require('../config/configManager');
const permissionEngine = require('../permissions/permissionEngine');
const ai = require('../ai/providerManager');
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
    .addSubcommand(sc => sc.setName('toggle').setDescription('Turn Translate Message and /translate on or off')
      .addBooleanOption(o => o.setName('enabled').setDescription('Enabled?').setRequired(true)))
    .addSubcommand(sc => sc.setName('responses').setDescription('Turn multilingual UNAI answers on or off')
      .addBooleanOption(o => o.setName('enabled').setDescription('Answer in members\' languages?').setRequired(true)))
    .addSubcommand(sc => sc.setName('limits').setDescription('Set translation usage limits')
      .addIntegerOption(o => o.setName('per_user_hour').setDescription('Translations per member per hour').setRequired(false).setMinValue(1).setMaxValue(500))
      .addIntegerOption(o => o.setName('per_server_day').setDescription('Translations for the whole server per day').setRequired(false).setMinValue(1).setMaxValue(100000))
      .addIntegerOption(o => o.setName('max_chars').setDescription('Longest text translated at once').setRequired(false).setMinValue(200).setMaxValue(12000)))
    .addSubcommand(sc => sc.setName('provider').setDescription('Choose which AI provider performs translations')
      .addStringOption(o => o.setName('value').setDescription('Provider').setRequired(true)
        .addChoices(
          { name: 'Same as the bot\'s AI provider (default)', value: 'default' },
          { name: 'Google Gemini', value: 'gemini' }, { name: 'OpenAI', value: 'openai' }, { name: 'Anthropic', value: 'anthropic' }
        )))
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
    `**Translations used this hour:** ${s.userUsed} of ${s.userLimit}`,
    '',
    'Change either with `/language`. Translate any message with long-press / right-click → **Apps → Translate Message**; only you see the result.',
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
  const s = limits.status(interaction.user.id);
  const provider = configManager.get('translation_provider');
  const lines = [
    '**Translation — server settings**',
    `**Translate Message & /translate:** ${configManager.getBool('translation_enabled') ? 'on' : 'off'}`,
    `**Multilingual UNAI answers:** ${configManager.getBool('multilingual_enabled') ? 'on' : 'off'}`,
    `**Translation provider:** ${provider === 'default' ? `same as bot (${ai.currentProviderName()})` : provider}`,
    `**Limits:** ${s.userLimit}/member/hour · ${s.globalLimit}/server/day · ${configManager.get('translation_max_chars')} characters per request`,
    `**Used today (server):** ${s.globalUsed} of ${s.globalLimit}`,
    `**Translating in blocked channels:** ${configManager.getBool('translation_in_blocked_channels') ? 'allowed' : 'not allowed'}`,
    '*See `/ai costs` for token usage and estimated spend (purposes: translate, translate_ui).*'
  ];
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

    if (sub === 'limits') {
      const perUser = interaction.options.getInteger('per_user_hour');
      const perServer = interaction.options.getInteger('per_server_day');
      const maxChars = interaction.options.getInteger('max_chars');
      if (perUser === null && perServer === null && maxChars === null) {
        return interaction.editReply({ content: 'Give at least one of `per_user_hour`, `per_server_day`, `max_chars`.' });
      }
      if (perUser !== null) configManager.set('translation_user_hourly_limit', perUser);
      if (perServer !== null) configManager.set('translation_global_daily_limit', perServer);
      if (maxChars !== null) configManager.set('translation_max_chars', maxChars);
      return adminStatus(interaction);
    }

    if (sub === 'provider') {
      const value = interaction.options.getString('value');
      if (value !== 'default' && !ai.isProviderConfigured(value)) {
        return interaction.editReply({ content: `The API key for **${value}** isn't set on the server, so I didn't switch. Add it to the environment first.` });
      }
      configManager.set('translation_provider', value);
      return interaction.editReply({ content: `Translations will use **${value === 'default' ? `the bot's AI provider (${ai.currentProviderName()})` : value}**.` });
    }

    if (sub === 'blocked-channels') {
      const allowed = interaction.options.getBoolean('allowed');
      configManager.set('translation_in_blocked_channels', allowed);
      return interaction.editReply({ content: `Translating messages from UNAI-blocked channels is now **${allowed ? 'allowed' : 'not allowed'}**.` });
    }
  }
}

module.exports = { data, execute, category, memberFacing };
