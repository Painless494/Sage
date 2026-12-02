// ============================================================
// /faq command group (Section 41)
//   add     - create an entry
//   list    - browse every entry (paginated)
//   view    - read one entry in full
//   edit    - change an entry; with no fields given, opens a form
//             pre-filled with the current text (best on mobile)
//   delete  - remove one or many entries: ids:"3, 5, 8" or "10-14"
//   clear   - wipe the entire FAQ (asks for confirmation)
// ============================================================
const {
  SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType,
  ModalBuilder, TextInputBuilder, TextInputStyle
} = require('discord.js');
const permissionEngine = require('../permissions/permissionEngine');
const db = require('../config/db');
const faqManager = require('../knowledge/faqManager');
const { paginateLines } = require('../help/textPaginator');

const EPHEMERAL = MessageFlags.Ephemeral;
const MODAL_TEXT_LIMIT = 4000; // Discord's hard cap for a text input's value

function requireAdmin(interaction) {
  return permissionEngine.requireAdmin(interaction);
}

const category = 'FAQ';

const data = new SlashCommandBuilder()
  .setName('faq')
  .setDescription('Manage UNAI frequently asked questions')
  .addSubcommand(sc => sc.setName('add').setDescription('Add an FAQ entry')
    .addStringOption(o => o.setName('question').setDescription('Question').setRequired(true))
    .addStringOption(o => o.setName('answer').setDescription('Answer').setRequired(true))
    .addStringOption(o => o.setName('category').setDescription('Category').setRequired(false))
    .addStringOption(o => o.setName('keywords').setDescription('Comma-separated keywords').setRequired(false)))
  .addSubcommand(sc => sc.setName('list').setDescription('Browse all FAQ entries'))
  .addSubcommand(sc => sc.setName('view').setDescription('Show one FAQ entry in full')
    .addIntegerOption(o => o.setName('id').setDescription('FAQ ID').setRequired(true).setMinValue(1)))
  .addSubcommand(sc => sc.setName('edit').setDescription('Edit an FAQ entry (leave every field empty to open an edit form)')
    .addIntegerOption(o => o.setName('id').setDescription('FAQ ID').setRequired(true).setMinValue(1))
    .addStringOption(o => o.setName('question').setDescription('New question').setRequired(false))
    .addStringOption(o => o.setName('answer').setDescription('New answer').setRequired(false))
    .addStringOption(o => o.setName('category').setDescription('New category').setRequired(false))
    .addStringOption(o => o.setName('keywords').setDescription('New comma-separated keywords (replaces the old ones)').setRequired(false))
    .addIntegerOption(o => o.setName('priority').setDescription('New priority (higher is matched first)').setRequired(false)))
  .addSubcommand(sc => sc.setName('delete').setDescription('Delete one or more FAQ entries')
    .addStringOption(o => o.setName('ids').setDescription('IDs separated by commas, e.g. 3, 5, 8 (ranges like 10-14 also work)').setRequired(true)))
  .addSubcommand(sc => sc.setName('clear').setDescription('Delete the ENTIRE FAQ (asks for confirmation first)'))
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

function shorten(text, max) {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
}

// ---------- shared confirmation prompt ----------

/**
 * Shows a destructive-action prompt with Confirm/Cancel buttons and runs
 * onConfirm only if the same admin presses Confirm within 60s.
 */
async function confirmDestructive(interaction, { content, confirmLabel, onConfirm }) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('unai_faq_confirm').setLabel(confirmLabel).setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('unai_faq_cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary)
  );
  const reply = await interaction.reply({ content, components: [row], flags: EPHEMERAL, fetchReply: true });

  const collector = db.bindEmitter(reply.createMessageComponentCollector({ componentType: ComponentType.Button, time: 60 * 1000 }));
  let settled = false;

  collector.on('collect', async i => {
    if (i.user.id !== interaction.user.id) {
      return i.reply({ content: 'This confirmation belongs to someone else.', flags: EPHEMERAL });
    }
    settled = true;
    collector.stop('done');
    if (i.customId === 'unai_faq_cancel') {
      return i.update({ content: 'Cancelled. Nothing was deleted.', components: [] });
    }
    try {
      const result = await onConfirm();
      await i.update({ content: result, components: [] });
    } catch (err) {
      console.error('[UNAI] /faq confirmed action failed:', err);
      await i.update({ content: 'Something went wrong. Nothing further was changed — check the bot logs.', components: [] });
    }
  });

  collector.on('end', () => {
    if (!settled) {
      interaction.editReply({ content: 'Timed out. Nothing was deleted.', components: [] }).catch(() => {});
    }
  });
}

// ---------- list ----------

async function showList(interaction) {
  const items = faqManager.listFaq();
  if (items.length === 0) return interaction.reply({ content: '*No FAQ entries yet.*', flags: EPHEMERAL });

  const lines = items.map(f => `**#${f.id}** ${f.category ? `\`${shorten(f.category, 20)}\` ` : ''}${shorten(f.question, 90)}`);
  const pages = paginateLines(lines, 3500);
  let pageIndex = 0;

  const embed = () => new EmbedBuilder()
    .setTitle(`FAQ — ${items.length} entr${items.length === 1 ? 'y' : 'ies'}`)
    .setDescription(pages[pageIndex])
    .setFooter({ text: `Page ${pageIndex + 1} of ${pages.length}` })
    .setColor(0x2b6cb0);

  const row = () => new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('unai_faq_prev').setLabel('◀ Previous').setStyle(ButtonStyle.Secondary).setDisabled(pageIndex === 0),
    new ButtonBuilder().setCustomId('unai_faq_next').setLabel('Next ▶').setStyle(ButtonStyle.Secondary).setDisabled(pageIndex === pages.length - 1)
  );

  const reply = await interaction.reply({
    embeds: [embed()], components: pages.length > 1 ? [row()] : [], flags: EPHEMERAL, fetchReply: true
  });
  if (pages.length <= 1) return;

  const collector = db.bindEmitter(reply.createMessageComponentCollector({ componentType: ComponentType.Button, time: 5 * 60 * 1000 }));
  collector.on('collect', async i => {
    if (i.user.id !== interaction.user.id) {
      return i.reply({ content: "This isn't your list — run `/faq list` yourself.", flags: EPHEMERAL });
    }
    if (i.customId === 'unai_faq_prev') pageIndex = Math.max(0, pageIndex - 1);
    if (i.customId === 'unai_faq_next') pageIndex = Math.min(pages.length - 1, pageIndex + 1);
    await i.update({ embeds: [embed()], components: [row()] });
  });
  collector.on('end', () => { interaction.editReply({ components: [] }).catch(() => {}); });
}

// ---------- view ----------

function viewFaq(interaction) {
  const id = interaction.options.getInteger('id');
  const f = faqManager.getFaq(id);
  if (!f) return interaction.reply({ content: `No FAQ entry with ID ${id}.`, flags: EPHEMERAL });

  const meta = [
    `**Category:** ${f.category || 'general'}`,
    `**Keywords:** ${f.keywords || '*none*'}`,
    `**Priority:** ${f.priority ?? 0}`
  ].join('  ·  ');
  const body = `**#${f.id} — ${shorten(f.question, 300)}**\n${meta}\n\n${f.answer}`;
  return interaction.reply({ content: body.length > 1990 ? body.slice(0, 1985) + '…' : body, flags: EPHEMERAL });
}

// ---------- edit ----------

async function editFaq(interaction) {
  const id = interaction.options.getInteger('id');
  const existing = faqManager.getFaq(id);
  if (!existing) return interaction.reply({ content: `No FAQ entry with ID ${id}.`, flags: EPHEMERAL });

  const fields = {
    question: interaction.options.getString('question'),
    answer: interaction.options.getString('answer'),
    category: interaction.options.getString('category'),
    keywords: interaction.options.getString('keywords'),
    priority: interaction.options.getInteger('priority')
  };
  const anyProvided = Object.values(fields).some(v => v !== null);

  if (anyProvided) {
    faqManager.updateFaq(id, fields, interaction.user.id);
    const changed = Object.entries(fields).filter(([, v]) => v !== null).map(([k]) => k).join(', ');
    return interaction.reply({ content: `FAQ entry **#${id}** updated (${changed}).`, flags: EPHEMERAL });
  }

  // No fields given -> open an edit form pre-filled with the current values.
  if (existing.question.length > MODAL_TEXT_LIMIT || existing.answer.length > MODAL_TEXT_LIMIT) {
    return interaction.reply({
      content: `Entry #${id} is too long to edit in a form (Discord limits form fields to ${MODAL_TEXT_LIMIT} characters). Use the options instead, e.g. \`/faq edit id:${id} answer:...\`.`,
      flags: EPHEMERAL
    });
  }

  const modalId = `unai_faq_edit_${id}_${interaction.id}`;
  const input = (customId, label, style, value, { required = false, max = MODAL_TEXT_LIMIT } = {}) => {
    const t = new TextInputBuilder().setCustomId(customId).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max);
    if (value) t.setValue(String(value).slice(0, max));
    return new ActionRowBuilder().addComponents(t);
  };

  const modal = new ModalBuilder()
    .setCustomId(modalId)
    .setTitle(`Edit FAQ #${id}`)
    .addComponents(
      input('question', 'Question', TextInputStyle.Paragraph, existing.question, { required: true }),
      input('answer', 'Answer', TextInputStyle.Paragraph, existing.answer, { required: true }),
      input('category', 'Category', TextInputStyle.Short, existing.category, { max: 100 }),
      input('keywords', 'Keywords (comma-separated)', TextInputStyle.Short, existing.keywords, { max: 1000 }),
      input('priority', 'Priority (whole number, higher first)', TextInputStyle.Short, String(existing.priority ?? 0), { max: 6 })
    );

  await interaction.showModal(modal);

  let submitted;
  try {
    submitted = await interaction.awaitModalSubmit({
      time: 10 * 60 * 1000,
      filter: m => m.customId === modalId && m.user.id === interaction.user.id
    });
  } catch {
    return; // form closed or timed out — nothing to do
  }

  const priorityRaw = submitted.fields.getTextInputValue('priority').trim();
  if (priorityRaw !== '' && !/^-?\d+$/.test(priorityRaw)) {
    return submitted.reply({ content: 'Priority must be a whole number. Nothing was changed — run `/faq edit` again.', flags: EPHEMERAL });
  }

  const ok = faqManager.updateFaq(id, {
    question: submitted.fields.getTextInputValue('question').trim(),
    answer: submitted.fields.getTextInputValue('answer').trim(),
    category: submitted.fields.getTextInputValue('category').trim() || 'general',
    keywords: submitted.fields.getTextInputValue('keywords').trim(),
    priority: priorityRaw === '' ? 0 : Number(priorityRaw)
  }, interaction.user.id);

  return submitted.reply({
    content: ok ? `FAQ entry **#${id}** updated.` : `Entry #${id} no longer exists (it was deleted while you were editing).`,
    flags: EPHEMERAL
  });
}

// ---------- delete ----------

async function deleteFaqs(interaction) {
  const { ids, invalid } = faqManager.parseIdList(interaction.options.getString('ids'));

  if (invalid.length > 0) {
    return interaction.reply({
      content: `I couldn't read: ${invalid.map(t => `\`${shorten(t, 20)}\``).join(', ')}. Use whole numbers separated by commas, like \`3, 5, 8\` (ranges such as \`10-14\` also work). **Nothing was deleted.**`,
      flags: EPHEMERAL
    });
  }
  if (ids.length === 0) {
    return interaction.reply({ content: 'Give me at least one ID, e.g. `/faq delete ids:3, 5, 8`.', flags: EPHEMERAL });
  }

  const found = faqManager.getFaqs(ids);
  const foundIds = new Set(found.map(f => f.id));
  const missing = ids.filter(id => !foundIds.has(id));

  if (found.length === 0) {
    return interaction.reply({ content: `None of those IDs exist (${ids.slice(0, 20).join(', ')}). **Nothing was deleted.**`, flags: EPHEMERAL });
  }

  // A single ID keeps the original instant behavior.
  if (ids.length === 1) {
    faqManager.deleteFaq(found[0].id);
    return interaction.reply({ content: `FAQ entry ${found[0].id} deleted.`, flags: EPHEMERAL });
  }

  const PREVIEW_MAX = 12;
  const preview = found.slice(0, PREVIEW_MAX).map(f => `• **#${f.id}** ${shorten(f.question, 70)}`).join('\n');
  const more = found.length > PREVIEW_MAX ? `\n…and ${found.length - PREVIEW_MAX} more` : '';
  const missingNote = missing.length
    ? `\n\nNot found, will be skipped: ${missing.slice(0, 20).join(', ')}${missing.length > 20 ? '…' : ''}`
    : '';

  return confirmDestructive(interaction, {
    content: `⚠️ Permanently delete **${found.length}** FAQ entr${found.length === 1 ? 'y' : 'ies'}?\n${preview}${more}${missingNote}`.slice(0, 1990),
    confirmLabel: `Delete ${found.length} entries`,
    onConfirm: async () => {
      const deleted = faqManager.deleteFaqs(found.map(f => f.id));
      return `🗑️ Deleted ${deleted} FAQ entr${deleted === 1 ? 'y' : 'ies'}.`;
    }
  });
}

// ---------- clear ----------

async function clearFaq(interaction) {
  const count = faqManager.countFaq();
  if (count === 0) return interaction.reply({ content: 'The FAQ is already empty.', flags: EPHEMERAL });

  return confirmDestructive(interaction, {
    content: `⚠️ This will permanently delete **all ${count}** FAQ entr${count === 1 ? 'y' : 'ies'} and restart numbering at #1. This can't be undone — run \`/backup export\` first if you might want them back.`,
    confirmLabel: `Yes, delete all ${count}`,
    onConfirm: async () => {
      const removed = faqManager.clearFaq();
      return `🗑️ FAQ wiped — ${removed} entr${removed === 1 ? 'y' : 'ies'} deleted.`;
    }
  });
}

async function execute(interaction) {
  if (!requireAdmin(interaction)) return;
  const sub = interaction.options.getSubcommand();

  if (sub === 'add') {
    const id = faqManager.addFaq({
      question: interaction.options.getString('question'),
      answer: interaction.options.getString('answer'),
      category: interaction.options.getString('category') || 'general',
      keywords: interaction.options.getString('keywords') || '',
      approvedBy: interaction.user.id
    });
    return interaction.reply({ content: `FAQ entry added (ID ${id}).`, flags: EPHEMERAL });
  }
  if (sub === 'list') return showList(interaction);
  if (sub === 'view') return viewFaq(interaction);
  if (sub === 'edit') return editFaq(interaction);
  if (sub === 'delete') return deleteFaqs(interaction);
  if (sub === 'clear') return clearFaq(interaction);
}

module.exports = { data, execute, category };
