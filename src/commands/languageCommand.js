// ============================================================
// /language — pick your language(s)
// Two independent settings, one command:
//   applies_to: both (default) | responses only | translations only
//   - responses:    the language UNAI answers you in
//                   (choose "Auto-detect" to match what you write)
//   - translations: the default target for Translate Message / /translate
// ============================================================
const { SlashCommandBuilder } = require('discord.js');
const i18n = require('../i18n/i18n');
const languages = require('../i18n/languages');
const languagePrefs = require('../i18n/languagePrefs');
const flow = require('../translation/translateFlow');

const category = 'Language & Translation';
const memberFacing = true;

const data = new SlashCommandBuilder()
  .setName('language')
  .setDescription('Choose the language UNAI answers you in and translates messages into')
  .addStringOption(o => o.setName('language').setDescription('Start typing a language, or choose Auto-detect').setRequired(true).setAutocomplete(true))
  .addStringOption(o => o.setName('applies_to').setDescription('What to change (default: both)').setRequired(false)
    .addChoices(
      { name: 'Both — UNAI replies and message translations', value: 'both' },
      { name: 'UNAI replies only', value: 'responses' },
      { name: 'Message translations only', value: 'translations' }
    ));

async function autocomplete(interaction) {
  return flow.respondWithLanguageChoices(interaction, { includeAuto: true });
}

async function execute(interaction) {
  await interaction.deferReply({ flags: flow.EPHEMERAL });

  const input = interaction.options.getString('language');
  const scope = interaction.options.getString('applies_to') || 'both';
  const userId = interaction.user.id;

  const wantsAuto = input.trim().toLowerCase() === 'auto';
  const chosen = wantsAuto ? null : languages.resolve(input);

  if (!wantsAuto && !chosen) {
    const uiLang = languagePrefs.interfaceLanguage(userId, interaction.locale);
    await i18n.ensure(uiLang);
    return interaction.editReply({ content: flow.unknownLanguageText(input, uiLang) });
  }

  const changes = {};
  if (scope === 'both' || scope === 'responses') changes.response = wantsAuto ? null : chosen.code;
  if (scope === 'both' || scope === 'translations') changes.translation = wantsAuto ? null : chosen.code;
  languagePrefs.set(userId, changes);

  // Confirm in the member's (new) language.
  const uiLang = languagePrefs.interfaceLanguage(userId, interaction.locale);
  await i18n.ensure(uiLang);
  const say = (key, vars) => i18n.t(key, uiLang, vars);

  const lines = [];
  if (wantsAuto) {
    if (changes.response === null) lines.push(say('lang.auto_responses'));
    if (changes.translation === null) {
      const fallback = languages.fromDiscordLocale(interaction.locale) || 'en';
      lines.push(say('lang.auto_translations', { language: languages.displayName(fallback) }));
    }
  } else {
    const key = scope === 'both' ? 'lang.saved_both' : scope === 'responses' ? 'lang.saved_responses' : 'lang.saved_translations';
    lines.push(say(key, { language: languages.displayName(chosen.code) }));
  }

  return interaction.editReply({ content: lines.join('\n'), allowedMentions: flow.NO_MENTIONS });
}

module.exports = { data, execute, autocomplete, category, memberFacing };
