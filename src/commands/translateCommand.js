// ============================================================
// /translate — private translation on demand
//   /translate text     — translate text you type or paste
//   /translate message  — translate a message from its link
//                         (right-click → Copy Message Link)
// For one-tap translation of a message in view, use the
// "Translate Message" app command (long-press / right-click).
// Results are always private to you.
// ============================================================
const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const i18n = require('../i18n/i18n');
const languages = require('../i18n/languages');
const languagePrefs = require('../i18n/languagePrefs');
const service = require('../translation/translationService');
const flow = require('../translation/translateFlow');

const category = 'Language & Translation';
const memberFacing = true;

const MESSAGE_LINK = /^https?:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/(\d+)\/?$/i;

const data = new SlashCommandBuilder()
  .setName('translate')
  .setDescription('Translate text or a message privately (only you see the result)')
  .addSubcommand(sc => sc.setName('text').setDescription('Translate text you type or paste')
    .addStringOption(o => o.setName('text').setDescription('The text to translate').setRequired(true).setMaxLength(4000))
    .addStringOption(o => o.setName('to').setDescription('Translate into… (default: your translation language)').setRequired(false).setAutocomplete(true)))
  .addSubcommand(sc => sc.setName('message').setDescription('Translate a message from its link (Copy Message Link)')
    .addStringOption(o => o.setName('link').setDescription('Link to a message in this server').setRequired(true))
    .addStringOption(o => o.setName('to').setDescription('Translate into… (default: your translation language)').setRequired(false).setAutocomplete(true)));

async function autocomplete(interaction) {
  return flow.respondWithLanguageChoices(interaction);
}

/** Fetches a message by link only if the requesting member can read it themselves. */
async function fetchReadableMessage(interaction, link) {
  const m = MESSAGE_LINK.exec(link.trim());
  if (!m || m[1] !== interaction.guildId) return { error: 'tr.bad_link' };

  const channel = await interaction.guild.channels.fetch(m[2]).catch(() => null);
  if (!channel?.isTextBased?.()) return { error: 'tr.not_found' };

  const perms = channel.permissionsFor(interaction.member);
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory])) {
    return { error: 'tr.not_found' }; // same answer as "doesn't exist" so it can't be used to probe channels
  }
  const message = await channel.messages.fetch(m[3]).catch(() => null);
  if (!message) return { error: 'tr.not_found' };
  return { message, channel };
}

async function execute(interaction) {
  await interaction.deferReply({ flags: flow.EPHEMERAL });

  const sub = interaction.options.getSubcommand();
  const userId = interaction.user.id;
  const uiLang = languagePrefs.interfaceLanguage(userId, interaction.locale);
  await i18n.ensure(uiLang);
  const say = (key, vars) => i18n.t(key, uiLang, vars);

  let targetCode = languagePrefs.effectiveTranslationLanguage(userId, interaction.locale);
  const toInput = interaction.options.getString('to');
  if (toInput) {
    const chosen = languages.resolve(toInput);
    if (!chosen) return interaction.editReply({ content: flow.unknownLanguageText(toInput, uiLang) });
    targetCode = chosen.code;
  }

  let channelForChecks = interaction.channel;
  let rawText;

  if (sub === 'message') {
    const found = await fetchReadableMessage(interaction, interaction.options.getString('link'));
    if (found.error) return interaction.editReply({ content: say(found.error) });
    channelForChecks = found.channel;
    rawText = service.extractMessageText(found.message);
  } else {
    rawText = interaction.options.getString('text');
  }

  const blocked = flow.blockedReason({ channel: channelForChecks });
  if (blocked) return interaction.editReply({ content: say(blocked) });

  return flow.translateAndReply(interaction, { rawText, targetCode, userId, uiLang });
}

module.exports = { data, execute, autocomplete, category, memberFacing };
