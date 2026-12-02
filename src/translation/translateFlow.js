// ============================================================
// Shared flow used by the Translate Message context menu,
// /translate text and /translate message:
//   guards -> limit reservation -> translate -> private reply.
// Everything is sent through `responder` (an interaction that has
// already been acknowledged), always ephemeral, with mentions
// disabled so a translated "@everyone" can never ping anyone.
// ============================================================
const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const configManager = require('../config/configManager');
const i18n = require('../i18n/i18n');
const languages = require('../i18n/languages');
const limits = require('./limits');
const service = require('./translationService');
const cache = require('./cache');
const freeQuota = require('./freeQuota');
const freeAi = require('./freeAi');
const { confidentlyIs } = require('../i18n/languageGuess');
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

const when = ms => `<t:${freeQuota.unix(ms)}:R>`;

/**
 * The one place every translation goes through — Apps → Translate Message, the 🌐
 * reaction, /translate text and /translate message all share it, and therefore
 * share the same limits, free-quota guard and cache.
 *
 *   cache hit ─► deliver (no quota used)
 *   same text already being translated ─► wait for it (no extra call)
 *   otherwise ─► reserve a slot (limits + free-quota guard) ─► AI call ─► cache ─► deliver
 *
 * @param {object} responder - something with editReply()/followUp(); every message
 *   goes to the requesting member only (an ephemeral interaction or a DM).
 * @param {{rawText: string, targetCode: string, userId: string, uiLang: string,
 *          sourceLink?: string, hint?: boolean}} args
 * @returns {Promise<'ok'|'cached'|'same'|'empty'|'busy'|'limit'|'quota'|'unavailable'|'failed'>}
 */
async function translateAndReply(responder, { rawText, targetCode, userId, uiLang, sourceLink, hint }) {
  await i18n.ensure(uiLang);
  const say = (key, vars) => i18n.t(key, uiLang, vars);
  const finish = content => responder.editReply({ content, components: [], allowedMentions: NO_MENTIONS });

  const text = rawText.trim();
  if (!text) { await finish(say('tr.empty')); return 'empty'; }

  const capped = service.capLength(text);

  // Free, local shortcut: if the text is clearly ALREADY in the target language there is nothing to translate,
  // so no request is made (saves the quota; the AI is only asked when we can't be sure).
  if (confidentlyIs(capped.text, targetCode)) {
    freeQuota.bump('local_skips');
    await finish(say('tr.same_language', { language: languages.displayName(targetCode) }));
    return 'same';
  }
  const k = cache.key(capped.text, targetCode);

  let result = cache.get(k);
  let status = 'ok';

  if (result) {
    status = 'cached';
    freeQuota.bump('cache_hits');
  } else if (cache.pending(k)) {
    // Someone else asked for the same translation a moment ago — share their call.
    try { result = await cache.pending(k); status = 'cached'; freeQuota.bump('cache_hits'); }
    catch { await finish(say('tr.failed')); return 'failed'; }
  } else {
    const maybeSlot = limits.reserveOrWait(userId, 'in');           // no await unless it must wait: keeps our place in the cache/in-flight line
    const slot = typeof maybeSlot?.then === 'function' ? await maybeSlot : maybeSlot;
    if (!slot.ok) {
      switch (slot.reason) {
        case 'busy': await finish(say('tr.busy')); return 'busy';
        case 'user_hour': freeQuota.bump('limit_blocks'); await finish(say('tr.limit_user', { limit: slot.limit, minutes: slot.minutes })); return 'limit';
        case 'user_day': freeQuota.bump('limit_blocks'); await finish(say('tr.limit_user_day', { limit: slot.limit, hours: slot.hours })); return 'limit';
        case 'rpm': freeQuota.bump('limit_blocks'); await finish(say('tr.rate', { seconds: slot.seconds })); return 'limit';
        case 'member_share': freeQuota.bump('limit_blocks'); await finish(say('tr.limit_share', { limit: slot.limit, when: when(slot.until) })); return 'limit';
        case 'global': freeQuota.bump('limit_blocks'); await finish(say('tr.limit_global', { when: when(slot.until) })); return 'limit';
        default: freeQuota.bump('quota_blocks'); await finish(say('tr.quota', { when: when(slot.until) })); return 'quota'; // paused | budget
      }
    }

    const job = service.translate(capped.text, targetCode);
    cache.track(k, job);
    try {
      result = await job;
      limits.release(userId);
      if (!result.sameLanguage) cache.set(k, result);
    } catch (err) {
      limits.release(userId, { refund: true }); // our failure shouldn't cost the member a use
      if (err instanceof freeAi.FreeQuotaPausedError) {
        freeQuota.bump('quota_blocks');
        await finish(say('tr.quota', { when: when(err.until) }));
        return 'quota';
      }
      if (err instanceof freeAi.NoFreeProviderError) { await finish(say('tr.no_provider')); return 'unavailable'; }
      if (err?.isQuota) { // Google said "quota exceeded" mid-call; providerManager already paused translation
        freeQuota.bump('quota_blocks');
        await finish(say('tr.quota', { when: when(freeQuota.pausedUntil(freeQuota.translationModel()) || freeQuota.nextReset()) }));
        return 'quota';
      }
      freeQuota.bump('failures');
      console.error('[UNAI] Translation failed:', err.message);
      await finish(say('tr.failed'));
      return 'failed';
    }
  }

  const targetName = languages.displayName(targetCode);
  if (result.sameLanguage) {
    await finish(say('tr.same_language', { language: targetName }));
    return 'same';
  }

  const header = [
    sourceLink ? say('tr.dm_source', { link: sourceLink }) : null,
    say('tr.result_header', { language: targetName, source: result.sourceLanguage || '?' })
  ].filter(Boolean).join('\n');
  const footer = [
    capped.truncated ? say('tr.truncated', { max: capped.max }) : null,
    hint ? say('tr.dm_hint') : null
  ].filter(Boolean).map(l => `*${l}*`).join('\n');

  // Discord caps a message at 2000 chars: split on line boundaries; the first page
  // replaces the prompt, the rest follow as additional private messages.
  const pages = paginateLines(result.translation.split('\n'), 1700);
  pages[0] = `${header}\n\n${pages[0]}`;
  if (footer) pages[pages.length - 1] += `\n\n${footer}`;

  await responder.editReply({ content: pages[0].slice(0, 2000), components: [], allowedMentions: NO_MENTIONS });
  for (let i = 1; i < pages.length; i++) {
    await responder.followUp({ content: pages[i].slice(0, 2000), flags: EPHEMERAL, allowedMentions: NO_MENTIONS });
  }
  return status;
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

const MESSAGE_LINK = /^https?:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/(\d+)\/?$/i;

/** Fetches a message by link only if the requesting member can read it themselves. */
async function fetchReadableMessage(interaction, link) {
  const m = MESSAGE_LINK.exec(String(link || '').trim());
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

module.exports = { blockedReason, translateAndReply, fetchReadableMessage, when, unknownLanguageText, respondWithLanguageChoices, EPHEMERAL, NO_MENTIONS };
