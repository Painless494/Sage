// ============================================================
// /write — write in your own language, get a natural translation to send
//   /write language:German tone:Formal / diplomatic [reply_to:<message link>]
// Opens a form with a big multi-line box; the translation comes back privately
// (ephemeral) as plain text you can copy. The language you pick is remembered and
// pre-selected next time, and it is NOT limited to your saved language preferences.
// UNAI never posts the translation for you.
// ============================================================
const { SlashCommandBuilder } = require('discord.js');
const i18n = require('../i18n/i18n');
const languages = require('../i18n/languages');
const languagePrefs = require('../i18n/languagePrefs');
const flow = require('../translation/translateFlow');
const writeFlow = require('../translation/writeFlow');

const category = 'Language & Translation';
const memberFacing = true;

const data = new SlashCommandBuilder()
  .setName('write')
  .setDescription('Write in your language and get a natural translation to copy and send (private)')
  .addStringOption(o => o.setName('language').setDescription('Language to translate into (default: the one you used last)').setRequired(false).setAutocomplete(true))
  .addStringOption(o => o.setName('tone').setDescription('Tone of the translation (default: keep my own tone)').setRequired(false)
    .addChoices(
      { name: 'Keep original tone/intent', value: 'keep' },
      { name: 'Friendly', value: 'friendly' },
      { name: 'Formal / diplomatic', value: 'formal' }
    ))
  .addStringOption(o => o.setName('reply_to').setDescription('Link to the message you are replying to (gives the translation context)').setRequired(false));

async function autocomplete(interaction) {
  return flow.respondWithLanguageChoices(interaction);
}

async function execute(interaction) {
  const userId = interaction.user.id;
  const uiLang = languagePrefs.interfaceLanguage(userId, interaction.locale);
  // A modal must open within 3 seconds, so no AI call (not even interface localization) may happen first.
  // Strings use whatever is already cached; anything else warms up in the background for next time.
  i18n.ensure(uiLang);
  const say = (key, vars) => i18n.t(key, uiLang, vars);
  const reply = content => interaction.reply({ content, flags: flow.EPHEMERAL });

  const blocked = flow.blockedReason({ channel: interaction.channel });
  if (blocked) return reply(say(blocked));

  // Which language? The option, else the one used last time. Not tied to saved preferences.
  const typed = interaction.options.getString('language');
  const code = typed ? languages.resolve(typed)?.code : languagePrefs.get(userId).write;
  if (typed && !code) return reply(flow.unknownLanguageText(typed, uiLang));
  if (!code) return reply(say('wr.no_language'));
  const tone = interaction.options.getString('tone') || 'keep';
  const replyTo = interaction.options.getString('reply_to');

  const modalId = `unai_write_${interaction.id}`;
  await interaction.showModal(writeFlow.buildWriteModal({ modalId, uiLang }));

  let submitted;
  try {
    submitted = await interaction.awaitModalSubmit({ time: 10 * 60 * 1000, filter: m => m.customId === modalId && m.user.id === userId });
  } catch {
    return; // form closed or timed out
  }

  await submitted.deferReply({ flags: flow.EPHEMERAL });
  await i18n.ensure(uiLang);

  // Optional reply context: only readable if the member can read it themselves, and never from a blocked channel.
  let contextText = '';
  let notice;
  if (replyTo) {
    const found = await flow.fetchReadableMessage(interaction, replyTo);
    if (found.error || flow.blockedReason({ channel: found.channel })) {
      notice = i18n.t('wr.context_unavailable', uiLang);
    } else {
      contextText = require('../translation/translationService').extractMessageText(found.message);
    }
  }

  return writeFlow.composeAndShow(submitted, {
    draft: submitted.fields.getTextInputValue('message'),
    targetCode: code, tone, contextText, notice, userId, uiLang, locale: interaction.locale
  });
}

module.exports = { data, execute, autocomplete, category, memberFacing };
