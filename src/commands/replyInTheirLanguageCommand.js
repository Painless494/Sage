// ============================================================
// "Reply in their language" — message context-menu command
// Long-press (mobile) or right-click (desktop) a message → Apps → Reply in their language.
// A form opens: type your reply in YOUR language; the language is pre-filled from the
// message (editable), and the message itself is used as conversational context so the
// translation sounds natural. The result is private and ready to copy; nothing is posted.
// ============================================================
const { ContextMenuCommandBuilder, ApplicationCommandType, InteractionContextType } = require('discord.js');
const i18n = require('../i18n/i18n');
const languages = require('../i18n/languages');
const languagePrefs = require('../i18n/languagePrefs');
const { guessNonEnglish } = require('../i18n/languageGuess');
const service = require('../translation/translationService');
const flow = require('../translation/translateFlow');
const writeFlow = require('../translation/writeFlow');

const category = 'Language & Translation';
const memberFacing = true;
const helpDescription = 'Long-press (mobile) or right-click (desktop) a message → Apps → Reply in their language. Type your reply in your own language; get a natural translation to copy. Private; nothing is posted.';

const data = new ContextMenuCommandBuilder()
  .setName('Reply in their language')
  .setType(ApplicationCommandType.Message);
if (typeof data.setContexts === 'function') data.setContexts(InteractionContextType.Guild);

/** Best first guess at the language to reply in. The member can change it in the form. */
function defaultReplyLanguage(contextText, userId, locale) {
  const guess = guessNonEnglish(contextText);
  if (guess) return guess;                               // they wrote something that isn't English
  const own = languagePrefs.effectiveTranslationLanguage(userId, locale);
  if (own !== 'en') return 'en';                         // looks English and you're not: reply in English
  return languagePrefs.get(userId).write || null;        // English speaker, English-looking message: last /write language
}

async function execute(interaction) {
  const userId = interaction.user.id;
  const uiLang = languagePrefs.interfaceLanguage(userId, interaction.locale);
  i18n.ensure(uiLang); // warm in the background; the form must open within 3 seconds
  const say = (key, vars) => i18n.t(key, uiLang, vars);
  const reply = content => interaction.reply({ content, flags: flow.EPHEMERAL });

  const blocked = flow.blockedReason({ channel: interaction.channel });
  if (blocked) return reply(say(blocked));

  const contextText = service.extractMessageText(interaction.targetMessage);
  if (!contextText) return reply(say('tr.empty'));

  const defaultCode = defaultReplyLanguage(contextText, userId, interaction.locale);
  const modalId = `unai_reply_${interaction.id}`;
  await interaction.showModal(writeFlow.buildWriteModal({
    modalId, uiLang, includeLanguage: true, defaultLanguageName: languages.getLanguage(defaultCode)?.name || ''
  }));

  let submitted;
  try {
    submitted = await interaction.awaitModalSubmit({ time: 10 * 60 * 1000, filter: m => m.customId === modalId && m.user.id === userId });
  } catch {
    return;
  }

  await submitted.deferReply({ flags: flow.EPHEMERAL });
  await i18n.ensure(uiLang);

  const draft = submitted.fields.getTextInputValue('message');
  const typedLanguage = submitted.fields.getTextInputValue('language').trim();
  const chosen = languages.resolve(typedLanguage);
  if (!chosen) {
    // Hand the draft back so typing it again isn't necessary.
    const echo = draft.length <= 1500 ? `\n\n${draft}` : '';
    return submitted.editReply({ content: `${flow.unknownLanguageText(typedLanguage, uiLang)}${echo}`.slice(0, 2000), allowedMentions: flow.NO_MENTIONS });
  }

  return writeFlow.composeAndShow(submitted, {
    draft, targetCode: chosen.code, tone: writeFlow.parseTone(submitted.fields.getTextInputValue('tone')),
    contextText, userId, uiLang, locale: interaction.locale
  });
}

module.exports = { data, execute, category, memberFacing, helpDescription, defaultReplyLanguage };
