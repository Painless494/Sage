// ============================================================
// Outgoing translation: a member writes in their own language and gets a natural
// translation into another, privately (ephemeral), ready to copy and send.
// Shared by /write and Apps → "Reply in their language". UNAI never posts for the
// member (public posting is deliberately deferred).
//
// Rules this flow enforces:
//   - own allowance ('out' kind in limits.js), inside the overall daily cap;
//   - free-only AI gateway (freeAi) — no provider choice, no fallback;
//   - drafts are never cached, never truncated (over-long drafts are refused);
//   - the draft lives only in memory while the result's buttons are active
//     (5 minutes), then it's dropped;
//   - Back-translate and Another language are separate, explicit requests and each
//     counts as one more outgoing translation.
// The translation itself is the ONLY content of the message, so long-press → Copy Text
// copies exactly what should be sent; the explanation sits in an embed.
// ============================================================
const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType,
  ModalBuilder, TextInputBuilder, TextInputStyle
} = require('discord.js');
const configManager = require('../config/configManager');
const db = require('../config/db');
const i18n = require('../i18n/i18n');
const languages = require('../i18n/languages');
const languagePrefs = require('../i18n/languagePrefs');
const limits = require('./limits');
const service = require('./translationService');
const freeQuota = require('./freeQuota');
const freeAi = require('./freeAi');
const { confidentlyIs } = require('../i18n/languageGuess');
const { paginateLines } = require('../help/textPaginator');
const { EPHEMERAL, NO_MENTIONS, unknownLanguageText, when } = require('./translateFlow');

const BUTTON_WINDOW_MS = 5 * 60 * 1000;

/** Reads a typed tone ("formal", "Friendly", "diplomatic", "fo", …) leniently; anything else keeps the member's tone. */
function parseTone(input) {
  const t = String(input || '').trim().toLowerCase();
  if (!t) return 'keep';
  if (/^(fr|wa|ki|ni|fri)/.test(t)) return 'friendly';
  if (/^(fo|di|of|pr|st)/.test(t)) return 'formal';
  return 'keep';
}

const maxDraftChars = () => Math.max(200, configManager.getNumber('translation_max_chars') || 1500);

/** Maps a failed reservation to an interface string. */
function slotMessage(slot) {
  switch (slot.reason) {
    case 'busy': return { key: 'tr.busy' };
    case 'user_hour': freeQuota.bump('limit_blocks'); return { key: 'tr.limit_user', vars: { limit: slot.limit, minutes: slot.minutes } };
    case 'user_day': freeQuota.bump('limit_blocks'); return { key: 'tr.limit_user_day', vars: { limit: slot.limit, hours: slot.hours } };
    case 'rpm': freeQuota.bump('limit_blocks'); return { key: 'tr.rate', vars: { seconds: slot.seconds } };
    case 'out_global': freeQuota.bump('limit_blocks'); return { key: 'wr.limit_out_global', vars: { when: when(slot.until) } };
    case 'member_share': freeQuota.bump('limit_blocks'); return { key: 'tr.limit_share', vars: { limit: slot.limit, when: when(slot.until) } };
    case 'global': freeQuota.bump('limit_blocks'); return { key: 'tr.limit_global', vars: { when: when(slot.until) } };
    default: freeQuota.bump('quota_blocks'); return { key: 'tr.quota', vars: { when: when(slot.until) } }; // paused | budget
  }
}

/**
 * Reserves an outgoing slot, runs `job`, and refunds on our-side failure.
 * @returns {Promise<{ok: true, value: any} | {ok: false, key: string, vars?: object}>}
 */
async function attempt(userId, job) {
  const slot = await limits.reserveWithWait(userId, 'out');
  if (!slot.ok) return { ok: false, ...slotMessage(slot) };
  try {
    const value = await job();
    limits.release(userId);
    return { ok: true, value };
  } catch (err) {
    limits.release(userId, { refund: true });
    if (err instanceof freeAi.FreeQuotaPausedError) { freeQuota.bump('quota_blocks'); return { ok: false, key: 'tr.quota', vars: { when: when(err.until) } }; }
    if (err instanceof freeAi.NoFreeProviderError) return { ok: false, key: 'tr.no_provider' };
    if (err?.isQuota) {
      freeQuota.bump('quota_blocks');
      return { ok: false, key: 'tr.quota', vars: { when: when(freeQuota.pausedUntil(freeQuota.translationModel()) || freeQuota.nextReset()) } };
    }
    freeQuota.bump('failures');
    console.error('[UNAI] Outgoing translation failed:', err.message);
    return { ok: false, key: 'tr.failed' };
  }
}

const statusFor = key => (key === 'tr.quota' ? 'quota' : key === 'tr.no_provider' ? 'unavailable' : key === 'tr.failed' ? 'failed' : 'limit');

/** Translates a draft, unless it is clearly already in the target language (then no request is made). */
async function produce(userId, { draft, targetCode, tone, context }) {
  if (confidentlyIs(draft, targetCode)) { freeQuota.bump('local_skips'); return { ok: true, value: draft }; }
  return attempt(userId, () => service.translateOutgoing({ draft, targetCode, tone, context }));
}

/**
 * @param {object} responder - an acknowledged (deferred) interaction: editReply/followUp
 * @param {{draft: string, targetCode: string, tone?: string, contextText?: string, notice?: string,
 *          userId: string, uiLang: string, locale?: string}} args
 * @returns {Promise<'ok'|'empty'|'too_long'|'limit'|'quota'|'failed'|'unavailable'>}
 */
async function composeAndShow(responder, args) {
  const { userId, uiLang, locale } = args;
  let { draft, targetCode, tone = 'keep', contextText = '' } = args;
  await i18n.ensure(uiLang);
  const say = (key, vars) => i18n.t(key, uiLang, vars);
  const failText = f => say(f.key, f.vars);
  const finish = content => responder.editReply({ content, embeds: [], components: [], allowedMentions: NO_MENTIONS });

  draft = String(draft || '').trim();
  if (!['keep', 'friendly', 'formal'].includes(tone)) tone = 'keep';
  if (!draft) { await finish(say('tr.empty')); return 'empty'; }
  const max = maxDraftChars();
  if (draft.length > max) { await finish(say('wr.too_long', { length: draft.length, max })); return 'too_long'; }

  const first = await produce(userId, { draft, targetCode, tone, context: contextText });
  if (!first.ok) {
    await finish(failText(first));
    return statusFor(first.key);
  }
  let current = { translation: first.value, back: null };
  languagePrefs.set(userId, { write: targetCode }); // pre-select this language next time

  const uid = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const ids = { back: `unai_wr_back_${uid}`, other: `unai_wr_other_${uid}` };

  const render = ({ backDisabled = false } = {}) => {
    const lines = [say('wr.header', { language: languages.displayName(targetCode), tone: say(`wr.tone_${tone}`) })];
    if (current.translation.trim() === draft) lines.push(say('wr.same_language', { language: languages.displayName(targetCode) }));
    if (args.notice) lines.push(`*${args.notice}*`);
    if (current.back) {
      lines.push('', say('wr.back_header', { language: languages.displayName(current.backLanguage) }), current.back.slice(0, 1800));
    }
    const embed = new EmbedBuilder().setDescription(lines.join('\n').slice(0, 4000)).setFooter({ text: say('wr.footer') });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(ids.back).setLabel(say('wr.btn_back').slice(0, 80)).setStyle(ButtonStyle.Secondary).setDisabled(backDisabled || !!current.back),
      new ButtonBuilder().setCustomId(ids.other).setLabel(say('wr.btn_other').slice(0, 80)).setStyle(ButtonStyle.Secondary)
    );

    // The translation is the whole message content so "Copy Text" copies exactly it.
    const pages = paginateLines(current.translation.split('\n'), 1900);
    return { pages, payload: { content: pages[0].slice(0, 2000), embeds: [embed], components: [row], allowedMentions: NO_MENTIONS } };
  };

  let shown = render();
  const message = await responder.editReply(shown.payload);
  for (let i = 1; i < shown.pages.length; i++) {
    await responder.followUp({ content: shown.pages[i].slice(0, 2000), flags: EPHEMERAL, allowedMentions: NO_MENTIONS });
  }

  const rawCollector = message?.createMessageComponentCollector?.({ componentType: ComponentType.Button, time: BUTTON_WINDOW_MS });
  const collector = rawCollector && db.bindEmitter(rawCollector); // keep this server's data scope inside button handlers
  if (!collector) return 'ok';

  const notify = (i, f) => i.followUp({ content: failText(f), flags: EPHEMERAL, allowedMentions: NO_MENTIONS }).catch(() => {});

  collector.on('collect', async i => {
    if (i.user.id !== userId) return i.reply({ content: say('tr.cancelled'), flags: EPHEMERAL }).catch(() => {});

    // ----- Back-translate: explicit, one more outgoing translation -----
    if (i.customId === ids.back) {
      await i.deferUpdate();
      let own = languagePrefs.effectiveTranslationLanguage(userId, locale);
      if (own === targetCode) own = targetCode === 'en' ? null : 'en';
      if (!own) return notify(i, { key: 'wr.same_language', vars: { language: languages.displayName(targetCode) } });
      const res = await attempt(userId, () => service.translate(current.translation, own));
      if (!res.ok) return notify(i, res);
      current.back = res.value.sameLanguage ? current.translation : res.value.translation;
      current.backLanguage = own;
      shown = render();
      return i.editReply(shown.payload).catch(() => {});
    }

    // ----- Another language: same draft, new target, one more outgoing translation -----
    if (i.customId === ids.other) {
      const modalId = `unai_wr_modal_${uid}`;
      const modal = new ModalBuilder().setCustomId(modalId).setTitle(say('tr.modal_title').slice(0, 45)).addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('language').setLabel(say('wr.modal_language').slice(0, 45))
            .setPlaceholder(say('wr.modal_language_ph').slice(0, 100)).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(60)
        )
      );
      await i.showModal(modal);
      let submitted;
      try {
        submitted = await i.awaitModalSubmit({ time: 90 * 1000, filter: m => m.customId === modalId && m.user.id === userId });
      } catch { return; }

      const typed = submitted.fields.getTextInputValue('language').trim();
      const chosen = languages.resolve(typed);
      if (!chosen) return submitted.reply({ content: unknownLanguageText(typed, uiLang), flags: EPHEMERAL });

      await submitted.deferUpdate();
      const res = await produce(userId, { draft, targetCode: chosen.code, tone, context: contextText });
      if (!res.ok) return notify(submitted, res);
      targetCode = chosen.code;
      current = { translation: res.value, back: null };
      languagePrefs.set(userId, { write: targetCode });
      shown = render();
      await submitted.editReply(shown.payload).catch(() => {});
      for (let k = 1; k < shown.pages.length; k++) {
        await submitted.followUp({ content: shown.pages[k].slice(0, 2000), flags: EPHEMERAL, allowedMentions: NO_MENTIONS }).catch(() => {});
      }
    }
  });

  collector.on('end', () => {
    // Drop the draft and context from memory and remove the buttons.
    draft = ''; contextText = ''; current = { translation: '', back: null };
    responder.editReply({ components: [] }).catch(() => {});
  });

  return 'ok';
}

/** Builds the language/tone fields of a "write" modal (shared by both entry points). */
function buildWriteModal({ modalId, uiLang, defaultLanguageName = '', includeLanguage = false }) {
  const say = (key, vars) => i18n.t(key, uiLang, vars);
  const rows = [
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('message').setLabel(say('wr.modal_message').slice(0, 45))
        .setPlaceholder(say('wr.modal_message_ph').slice(0, 100)).setStyle(TextInputStyle.Paragraph)
        .setRequired(true).setMaxLength(Math.min(4000, maxDraftChars()))
    )
  ];
  if (includeLanguage) {
    const lang = new TextInputBuilder().setCustomId('language').setLabel(say('wr.modal_language').slice(0, 45))
      .setPlaceholder(say('wr.modal_language_ph').slice(0, 100)).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(60);
    if (defaultLanguageName) lang.setValue(defaultLanguageName);
    rows.push(new ActionRowBuilder().addComponents(lang));
    rows.push(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('tone').setLabel(say('wr.modal_tone').slice(0, 45))
        .setPlaceholder(say('wr.modal_tone_ph').slice(0, 100)).setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(30)
    ));
  }
  return new ModalBuilder().setCustomId(modalId).setTitle(say('wr.modal_title').slice(0, 45)).addComponents(...rows);
}

module.exports = { composeAndShow, buildWriteModal, parseTone, attempt, maxDraftChars, BUTTON_WINDOW_MS };
