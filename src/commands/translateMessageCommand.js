// ============================================================
// "Translate Message" — Discord message context-menu command
// Right-click (desktop) or long-press (mobile) any message ->
// Apps -> Translate Message. UNAI answers PRIVATELY (ephemeral):
// "Would you like to translate this message into your preferred
// language?" -> confirm -> the translation, visible only to the
// member who asked. Nothing is ever posted to the channel, and
// the message text is held only in memory while the prompt is open.
// ============================================================
const {
  ContextMenuCommandBuilder, ApplicationCommandType, InteractionContextType,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType,
  ModalBuilder, TextInputBuilder, TextInputStyle
} = require('discord.js');
const i18n = require('../i18n/i18n');
const db = require('../config/db');
const languages = require('../i18n/languages');
const languagePrefs = require('../i18n/languagePrefs');
const service = require('../translation/translationService');
const flow = require('../translation/translateFlow');

const category = 'Language & Translation';
const memberFacing = true;
const helpDescription = 'Long-press (mobile) or right-click (desktop) a message → Apps → Translate Message. Only you see the translation.';

const data = new ContextMenuCommandBuilder()
  .setName('Translate Message')
  .setType(ApplicationCommandType.Message);
if (typeof data.setContexts === 'function') data.setContexts(InteractionContextType.Guild);

const PROMPT_TIMEOUT_MS = 2 * 60 * 1000;

async function execute(interaction) {
  // Acknowledge instantly (Discord gives 3 seconds); everything below is private.
  await interaction.deferReply({ flags: flow.EPHEMERAL });

  const uiLang = languagePrefs.interfaceLanguage(interaction.user.id, interaction.locale);
  await i18n.ensure(uiLang);
  const say = (key, vars) => i18n.t(key, uiLang, vars);

  const message = interaction.targetMessage;
  const blocked = flow.blockedReason({ channel: interaction.channel });
  if (blocked) return interaction.editReply({ content: say(blocked) });

  const text = service.extractMessageText(message);
  if (!text) return interaction.editReply({ content: say('tr.empty') });

  const targetCode = languagePrefs.effectiveTranslationLanguage(interaction.user.id, interaction.locale);
  const userId = interaction.user.id;

  const ids = { go: `unai_tr_go_${interaction.id}`, other: `unai_tr_other_${interaction.id}`, cancel: `unai_tr_cancel_${interaction.id}` };

  const promptRow = () => new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(ids.go).setLabel(say('tr.btn_translate', { language: languages.getLanguage(targetCode)?.name || targetCode }).slice(0, 80)).setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(ids.other).setLabel(say('tr.btn_other').slice(0, 80)).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(ids.cancel).setLabel(say('tr.btn_cancel').slice(0, 80)).setStyle(ButtonStyle.Secondary)
  );

  const reply = await interaction.editReply({
    content: `${say('tr.prompt')}\n${say('tr.prompt_detail', { language: languages.displayName(targetCode) })}`,
    components: [promptRow()],
    allowedMentions: flow.NO_MENTIONS
  });

  const collector = db.bindEmitter(reply.createMessageComponentCollector({ componentType: ComponentType.Button, time: PROMPT_TIMEOUT_MS }));
  let started = false;

  const run = (responder, code) => {
    started = true;
    collector.stop('used');
    return flow.translateAndReply(responder, { rawText: text, targetCode: code, userId, uiLang })
      .catch(err => console.error('[UNAI] Translate Message flow error:', err));
  };

  collector.on('collect', async i => {
    if (i.user.id !== userId) {
      return i.reply({ content: say('tr.cancelled'), flags: flow.EPHEMERAL }).catch(() => {});
    }

    if (i.customId === ids.cancel) {
      collector.stop('cancelled');
      return i.update({ content: say('tr.cancelled'), components: [] });
    }

    if (i.customId === ids.go) {
      await i.update({ content: say('tr.working'), components: [] });
      return run(i, targetCode);
    }

    if (i.customId === ids.other) {
      const modalId = `unai_tr_modal_${interaction.id}`;
      const modal = new ModalBuilder().setCustomId(modalId).setTitle(say('tr.modal_title').slice(0, 45)).addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('language').setLabel(say('tr.modal_label').slice(0, 45))
            .setPlaceholder(say('tr.modal_placeholder').slice(0, 100)).setStyle(TextInputStyle.Short)
            .setRequired(true).setMaxLength(60)
        )
      );
      await i.showModal(modal);

      let submitted;
      try {
        submitted = await i.awaitModalSubmit({ time: 90 * 1000, filter: m => m.customId === modalId && m.user.id === userId });
      } catch {
        return; // closed the form — the prompt stays usable until it times out
      }

      const typed = submitted.fields.getTextInputValue('language').trim();
      const chosen = languages.resolve(typed);
      if (!chosen) {
        // Stay on the prompt so they can try again.
        return submitted.reply({ content: flow.unknownLanguageText(typed, uiLang), flags: flow.EPHEMERAL });
      }
      await submitted.update({ content: say('tr.working'), components: [] });
      return run(submitted, chosen.code);
    }
  });

  collector.on('end', (_c, reason) => {
    if (started || reason === 'cancelled') return;
    interaction.editReply({ content: say('tr.expired'), components: [] }).catch(() => {});
  });
}

module.exports = { data, execute, category, memberFacing, helpDescription };
