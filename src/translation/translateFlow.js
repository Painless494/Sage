// ============================================================
// Shared flow used by the Translate Message context menu,
// /translate text and /translate message:
//   guards -> limit reservation -> translate -> private reply.
// Everything is sent through `responder` (an interaction that has
// already been acknowledged), always ephemeral, with mentions
// disabled so a translated "@everyone" can never ping anyone.
// ============================================================
const { MessageFlags } = require('discord.js');
const configManager = require('../config/configManager');
const i18n = require('../i18n/i18n');
const languages = require('../i18n/languages');
const limits = require('./limits');
const service = require('./translationService');
const { paginateLines } = require('../help/textPaginator');

const EPHEMERAL = MessageFlags.Ephemeral;
const NO_MENTIONS = { parse: [] };

/**
 * Checks everything that can block translation BEFORE any AI call.
 * @returns {string|null} an i18n key explaining why not, or null if allowed
 */
function blockedReason({ channel } = {}) {
  if (configManager.getBool('lockdown_enabled')) return 'tr.disabled';
  if (!configManager.getBool('translation_enabled')) return 'tr.disabled';
  if (channel && !configManager.getBool('translation_in_blocked_channels')
      && configManager.isChannelBlocked(channel.id, channel.parentId)) {
    return 'tr.channel_blocked';
  }
  return null;
}

/**
 * Runs one translation and delivers it privately.
 * @param {object} responder - an acknowledged interaction (has editReply/followUp)
 * @param {{rawText: string, targetCode: string, userId: string, uiLang: string}} args
 */
async function translateAndReply(responder, { rawText, targetCode, userId, uiLang }) {
  await i18n.ensure(uiLang);
  const say = (key, vars) => i18n.t(key, uiLang, vars);
  const finish = content => responder.editReply({ content, components: [], allowedMentions: NO_MENTIONS });

  const text = rawText.trim();
  if (!text) return finish(say('tr.empty'));

  const slot = limits.reserve(userId);
  if (!slot.ok) {
    if (slot.reason === 'busy') return finish(say('tr.busy'));
    if (slot.reason === 'user') return finish(say('tr.limit_user', { limit: slot.limit, minutes: slot.minutes }));
    return finish(say('tr.limit_global'));
  }

  let result;
  const capped = service.capLength(text);
  try {
    result = await service.translate(capped.text, targetCode);
    limits.release(userId);
  } catch (err) {
    limits.release(userId, { refund: true }); // our failure shouldn't cost the member a use
    console.error('[UNAI] Translation failed:', err.message);
    return finish(say('tr.failed'));
  }

  const targetName = languages.displayName(targetCode);
  if (result.sameLanguage) {
    return finish(say('tr.same_language', { language: targetName }));
  }

  const header = say('tr.result_header', { language: targetName, source: result.sourceLanguage || '?' });
  const footer = [
    result.note ? say('tr.note', { note: result.note }) : null,
    capped.truncated ? say('tr.truncated', { max: capped.max }) : null
  ].filter(Boolean).map(l => `*${l}*`).join('\n');

  // Discord caps a message at 2000 chars: split on line boundaries, first page
  // replaces the prompt, the rest follow as additional private messages.
  const pages = paginateLines(result.translation.split('\n'), 1800);
  pages[0] = `${header}\n\n${pages[0]}`;
  if (footer) pages[pages.length - 1] += `\n\n${footer}`;

  await responder.editReply({ content: pages[0].slice(0, 2000), components: [], allowedMentions: NO_MENTIONS });
  for (let i = 1; i < pages.length; i++) {
    await responder.followUp({ content: pages[i].slice(0, 2000), flags: EPHEMERAL, allowedMentions: NO_MENTIONS });
  }
}

/**
 * Builds a "that's not a language I know" reply with suggestions.
 */
function unknownLanguageText(input, uiLang) {
  const base = i18n.t('tr.lang_unknown', uiLang, { input: String(input).slice(0, 40) });
  const suggestions = languages.search(input, 4);
  if (suggestions.length === 0) return base;
  return `${base} ${i18n.t('tr.did_you_mean', uiLang, { options: suggestions.map(l => `**${l.name}**`).join(', ') })}`;
}

/** Autocomplete handler body shared by every command with a language option. */
async function respondWithLanguageChoices(interaction, { includeAuto = false } = {}) {
  const focused = String(interaction.options.getFocused() || '');
  const choices = [];
  if (includeAuto && (!focused || 'auto-detect'.startsWith(focused.toLowerCase()) || focused.toLowerCase() === 'auto')) {
    choices.push({ name: 'Auto-detect — match the language I write in', value: 'auto' });
  }
  for (const l of languages.search(focused, 25 - choices.length)) {
    choices.push({ name: (l.name === l.native ? l.name : `${l.name} — ${l.native}`).slice(0, 100), value: l.code });
  }
  await interaction.respond(choices).catch(() => {});
}

module.exports = { blockedReason, translateAndReply, unknownLanguageText, respondWithLanguageChoices, EPHEMERAL, NO_MENTIONS };
