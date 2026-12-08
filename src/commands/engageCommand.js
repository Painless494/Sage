// ============================================================
// /engage — admin control panel for the Engagement module
//   status | setup | toggle | pause | resume | channel | set | settings | post | reveal
//   content add|list|view|edit|switch|remove|draft|audit|export|import|upload
//   scores adjust|reset
// Every feature is independently switchable; nothing is on until an admin turns it on.
// ============================================================
const {
  SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder, AttachmentBuilder, ChannelType,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType
} = require('discord.js');
const db = require('../config/db');
const permissionEngine = require('../permissions/permissionEngine');
const settings = require('../engagement/settings');
const state = require('../engagement/state');
const store = require('../engagement/contentStore');
const scheduler = require('../engagement/scheduler');
const forms = require('../engagement/contentForms');
const tzlib = require('../engagement/tz');
const render = require('../engagement/render');
const extractor = require('../engagement/extractor');
const jsUpload = require('../engagement/jsUpload');

const category = 'Engagement & Fun';
const EPHEMERAL = MessageFlags.Ephemeral;
const NO_PING = { parse: [] };
const FEATURES = settings.FEATURES;
const featureChoices = (extra = []) => [...extra, ...FEATURES.map(f => ({ name: settings.FEATURE_LABELS[f], value: f }))];

const data = new SlashCommandBuilder()
  .setName('engage')
  .setDescription('Manage UNAI\'s engagement features (jokes, brain challenge, facts, words, trivia)')
  .addSubcommand(sc => sc.setName('status').setDescription('Show what is on, when things post next, and any problems'))
  .addSubcommand(sc => sc.setName('setup').setDescription('First-time setup: choose the default channel and your timezone')
    .addChannelOption(o => o.setName('channel').setDescription('Default channel for automated posts').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addStringOption(o => o.setName('timezone').setDescription('e.g. Europe/Berlin, America/New_York, UTC (default UTC)').setRequired(false)))
  .addSubcommand(sc => sc.setName('toggle').setDescription('Turn the whole module, or one activity, on or off')
    .addStringOption(o => o.setName('feature').setDescription('What to switch').setRequired(true).addChoices(...featureChoices([{ name: 'Whole module (master switch)', value: 'master' }])))
    .addBooleanOption(o => o.setName('enabled').setDescription('On or off').setRequired(true)))
  .addSubcommand(sc => sc.setName('pause').setDescription('Pause ALL automated posts right now (commands still work)'))
  .addSubcommand(sc => sc.setName('resume').setDescription('Resume automated posts'))
  .addSubcommand(sc => sc.setName('channel').setDescription('Choose the channel for the default or one activity')
    .addStringOption(o => o.setName('feature').setDescription('Which one').setRequired(true).addChoices(...featureChoices([{ name: 'Default (all activities)', value: 'default' }])))
    .addChannelOption(o => o.setName('channel').setDescription('Channel (leave empty to clear an override)').setRequired(false).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
  .addSubcommand(sc => sc.setName('set').setDescription('Change any setting (frequency, times, points, cooldowns…)')
    .addStringOption(o => o.setName('setting').setDescription('Start typing to search').setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName('value').setDescription('New value (on/off, a number, HH:MM, a timezone, comma list…)').setRequired(true)))
  .addSubcommand(sc => sc.setName('settings').setDescription('List every setting and its current value')
    .addIntegerOption(o => o.setName('page').setDescription('Page').setRequired(false).setMinValue(1)))
  .addSubcommand(sc => sc.setName('post').setDescription('Post one item of an activity right now')
    .addStringOption(o => o.setName('feature').setDescription('Which activity').setRequired(true).addChoices(...featureChoices())))
  .addSubcommand(sc => sc.setName('reveal').setDescription('Reveal the solution of the open challenge or trivia question now')
    .addStringOption(o => o.setName('feature').setDescription('Which one (default: challenge)').setRequired(false).addChoices({ name: 'Daily Brain Challenge', value: 'challenge' }, { name: 'TUN Trivia', value: 'trivia' })))
  .addSubcommandGroup(g => g.setName('content').setDescription('Manage the questions, jokes, facts and words')
    .addSubcommand(sc => sc.setName('add').setDescription('Add an item (opens a form)')
      .addStringOption(o => o.setName('feature').setDescription('What to add').setRequired(true).addChoices(...featureChoices())))
    .addSubcommand(sc => sc.setName('list').setDescription('List your custom items and see built-in counts')
      .addStringOption(o => o.setName('feature').setDescription('Which activity').setRequired(true).addChoices(...featureChoices()))
      .addIntegerOption(o => o.setName('page').setDescription('Page').setRequired(false).setMinValue(1)))
    .addSubcommand(sc => sc.setName('view').setDescription('Show one item in full').addStringOption(o => o.setName('key').setDescription('Item key, e.g. c:12 or b:joke:j001').setRequired(true)))
    .addSubcommand(sc => sc.setName('edit').setDescription('Edit one of your custom items (opens a form)').addIntegerOption(o => o.setName('id').setDescription('Custom item id (from list)').setRequired(true).setMinValue(1)))
    .addSubcommand(sc => sc.setName('switch').setDescription('Switch any item (built-in or custom) on or off')
      .addStringOption(o => o.setName('key').setDescription('Item key, e.g. c:12 or b:joke:j001').setRequired(true))
      .addBooleanOption(o => o.setName('enabled').setDescription('On or off').setRequired(true)))
    .addSubcommand(sc => sc.setName('remove').setDescription('Delete one of your custom items').addIntegerOption(o => o.setName('id').setDescription('Custom item id (from list)').setRequired(true).setMinValue(1)))
    .addSubcommand(sc => sc.setName('draft').setDescription('Build facts and trivia from a knowledge-base document (you review every one)')
      .addStringOption(o => o.setName('document').setDescription('Start typing a document title (current text or an older version)').setRequired(true).setAutocomplete(true))
      .addBooleanOption(o => o.setName('include_restricted').setDescription('Allow documents that not every member can read (what you add will be public!)').setRequired(false)))
    .addSubcommand(sc => sc.setName('audit').setDescription('Re-check content drawn from documents; switch off anything whose source changed'))
    .addSubcommand(sc => sc.setName('export').setDescription('Download all your custom items as a JSON file'))
    .addSubcommand(sc => sc.setName('import').setDescription('Add many items at once from a JSON file')
      .addAttachmentOption(o => o.setName('file').setDescription('JSON file in the export format').setRequired(true)))
    .addSubcommand(sc => sc.setName('upload').setDescription('Add many items of one kind from a raw .js file (same layout as the built-in files)')
      .addStringOption(o => o.setName('feature').setDescription('Which kind of content is in the file').setRequired(true).addChoices(...featureChoices()))
      .addAttachmentOption(o => o.setName('file').setDescription('The .js file (a list of entries)').setRequired(true))
      .addBooleanOption(o => o.setName('dry_run').setDescription('Only check the file and report; save nothing').setRequired(false))))
  .addSubcommandGroup(g => g.setName('scores').setDescription('Manage points')
    .addSubcommand(sc => sc.setName('adjust').setDescription('Add or remove points for a member (e.g. to fix a mistake)')
      .addUserOption(o => o.setName('member').setDescription('Member').setRequired(true))
      .addIntegerOption(o => o.setName('points').setDescription('Points to add (negative removes)').setRequired(true).setMinValue(-1000).setMaxValue(1000))
      .addStringOption(o => o.setName('board').setDescription('Which leaderboard (default: Brain Challenge)').setRequired(false).addChoices({ name: 'Brain Challenge', value: 'challenge' }, { name: 'TUN Trivia', value: 'trivia' })))
    .addSubcommand(sc => sc.setName('reset').setDescription('Reset the leaderboard (asks for confirmation)')
      .addStringOption(o => o.setName('scope').setDescription('What to reset').setRequired(true).addChoices({ name: 'This month only', value: 'month' }, { name: 'EVERYTHING (all time)', value: 'all' }))))
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

const reply = (i, content, extra = {}) => i.reply({ content, flags: EPHEMERAL, allowedMentions: NO_PING, ...extra });
const unix = ms => Math.floor(ms / 1000);
const shorten = (t, n) => { const f = String(t).replace(/\s+/g, ' ').trim(); return f.length > n ? f.slice(0, n - 1) + '…' : f; };

async function autocomplete(interaction) {
  const focused = interaction.options.getFocused(true);
  const name = typeof focused === 'object' ? focused.name : 'setting';
  const value = String(typeof focused === 'object' ? focused.value : focused || '');

  if (name === 'document') {
    const out = [];
    for (const d of extractor.listDocuments({ includeRestricted: true, search: value }).slice(0, 12)) {
      const lock = d.memberVisible ? '' : ' 🔒';
      out.push({ name: `${d.title} — current v${d.version}${d.status === 'archived' ? ' (archived)' : ''}${lock}`.slice(0, 100), value: String(d.id) });
      for (const v of extractor.sourcesFor(d.id).sources.filter(x => x.scope === 'version').slice(0, 3)) out.push({ name: `${d.title} — older v${v.version} (superseded)${lock}`.slice(0, 100), value: `${d.id}:${v.version}` });
    }
    return interaction.respond(out.slice(0, 25)).catch(() => {});
  }

  const q = value.toLowerCase().replace(/^engage_/, '');
  const hits = Object.entries(settings.SCHEMA).filter(([k, sp]) => k.includes(q) || sp.help.toLowerCase().includes(q)).slice(0, 25)
    .map(([k, sp]) => ({ name: `${k.replace(/^engage_/, '')} — ${sp.help}`.slice(0, 100), value: k }));
  await interaction.respond(hits).catch(() => {});
}

// ---------- status ----------
async function statusReport(interaction) {
  const now = Date.now();
  const on = k => (settings.get(k) ? '✅' : '⛔');
  const head = [
    `${on('engage_enabled')} **Module** · ${settings.get('engage_paused') ? '⏸️ **PAUSED**' : 'running'}`,
    `**Default channel:** ${settings.raw('engage_channel_id') ? `<#${settings.raw('engage_channel_id')}>` : '*not set*'} · **Timezone:** ${settings.raw('engage_timezone')}`,
    `**Quiet hours:** ${settings.get('engage_quiet_enabled') ? `${settings.raw('engage_quiet_start')}–${settings.raw('engage_quiet_end')}` : 'off'} · **Posts today:** ${state.postsToday(now)}/${settings.get('engage_max_posts_per_day')} · **Min gap:** ${settings.get('engage_min_gap_minutes')} min`
  ];
  const lines = [];
  for (const f of FEATURES) {
    const c = store.counts(f);
    const next = scheduler.getNext(f);
    const open = (f === 'challenge' || f === 'trivia') ? state.openPublicEvent(f) : null;
    const err = state.getState(`error:${f}`);
    const channel = settings.raw(`engage_${f}_channel_id`) || settings.raw('engage_channel_id');
    lines.push(
      `${on(`engage_${f}_enabled`)} **${settings.FEATURE_LABELS[f]}** — ${c.active} item${c.active === 1 ? '' : 's'} active: **${c.activeOwn} yours** + ${c.activeGeneral} general${settings.get(`engage_${f}_general_enabled`) ? '' : ' (general OFF)'} · yours ${settings.get(`engage_${f}_own_percent`)}% of posts` +
      (settings.get(`engage_${f}_enabled`) ? `${channel ? ` · <#${channel}>` : ' · *no channel*'}${next ? ` · next <t:${unix(next)}:R>` : ''}${open ? ' · question open' : ''}` : '') +
      (err ? `\n   ⚠️ ${err.split('|').slice(1).join('|')}` : '') + (c.active === 0 ? '\n   ℹ️ Nothing to post yet: add items with `/engage content add`.' : '')
    );
  }
  const stale = store.staleItems();
  if (stale.length) lines.push('', `⚠️ **${stale.length} item${stale.length === 1 ? '' : 's'} switched off** because the source document changed. Run \`/engage content audit\`, re-check them, then switch them back on.`);
  const e = new EmbedBuilder().setColor(0x6c5ce7).setTitle('Engagement status').setDescription([...head, '', ...lines].join('\n').slice(0, 4000))
    .setFooter({ text: 'No AI is used by any of these features.' });
  return interaction.reply({ embeds: [e], flags: EPHEMERAL, allowedMentions: NO_PING });
}

// ---------- settings view ----------
async function settingsView(interaction) {
  const keys = Object.keys(settings.SCHEMA);
  const PER = 14;
  const pages = Math.ceil(keys.length / PER);
  const page = Math.min(Math.max(1, interaction.options.getInteger('page') || 1), pages);
  const body = keys.slice((page - 1) * PER, page * PER).map(k => `**${k.replace(/^engage_/, '')}** = \`${settings.raw(k) || '—'}\`\n${settings.SCHEMA[k].help}`).join('\n\n');
  return reply(interaction, `**Engagement settings** (page ${page}/${pages}) — change with \`/engage set\`\n\n${body}`.slice(0, 1990));
}

// ---------- confirm helper ----------
async function confirm(interaction, content, label, action) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('unai_eng_yes').setLabel(label).setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('unai_eng_no').setLabel('Cancel').setStyle(ButtonStyle.Secondary));
  const msg = await interaction.reply({ content, components: [row], flags: EPHEMERAL, fetchReply: true });
  const collector = db.bindEmitter(msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 60000 }));
  let done = false;
  collector.on('collect', async i => {
    if (i.user.id !== interaction.user.id) return i.reply({ content: 'This confirmation belongs to someone else.', flags: EPHEMERAL });
    done = true; collector.stop('done');
    if (i.customId === 'unai_eng_no') return i.update({ content: 'Cancelled. Nothing was changed.', components: [] });
    return i.update({ content: action(), components: [] });
  });
  collector.on('end', () => { if (!done) interaction.editReply({ content: 'Timed out. Nothing was changed.', components: [] }).catch(() => {}); });
}

// ---------- content ----------
function itemSummary(it) {
  const d = it.data;
  const body = d.text || d.question || d.word || '';
  return `${it.enabled === false ? (d.stale ? '🔄 ' : '⛔ ') : ''}\`${it.key}\` [${it.category}${d.status ? ` · ${d.status}` : ''}] ${shorten(body, 70)}`;
}

async function contentAdd(interaction) {
  const feature = interaction.options.getString('feature');
  const modalId = `unai_eng_add_${interaction.id}`;
  await interaction.showModal(forms.buildForm(feature, modalId));
  let sub;
  try { sub = await interaction.awaitModalSubmit({ time: 10 * 60 * 1000, filter: m => m.customId === modalId && m.user.id === interaction.user.id }); } catch { return; }
  const res = store.addCustom(feature, forms.readForm(feature, sub.fields), interaction.user.id);
  return sub.reply({ content: res.ok ? `Added **${feature}** item \`${res.key}\`. It joins the rotation straight away.` : `Could not add it: ${res.error}`, flags: EPHEMERAL });
}

async function contentEdit(interaction) {
  const id = interaction.options.getInteger('id');
  const item = store.getByKey(`c:${id}`);
  if (!item) return reply(interaction, `No custom item with id ${id}. Built-in items can be switched off with \`/engage content switch\`, not edited.`);
  const modalId = `unai_eng_edit_${interaction.id}`;
  await interaction.showModal(forms.buildForm(item.feature, modalId, item));
  let sub;
  try { sub = await interaction.awaitModalSubmit({ time: 10 * 60 * 1000, filter: m => m.customId === modalId && m.user.id === interaction.user.id }); } catch { return; }
  const res = store.updateCustom(id, forms.readForm(item.feature, sub.fields));
  return sub.reply({ content: res.ok ? `Updated \`c:${id}\`. (Questions already posted keep their original wording.)` : `Could not update it: ${res.error}`, flags: EPHEMERAL });
}

async function contentList(interaction) {
  const feature = interaction.options.getString('feature');
  const page = interaction.options.getInteger('page') || 1;
  const c = store.counts(feature);
  const { total, rows } = store.listCustom(feature, { offset: (page - 1) * 10, limit: 10 });
  const head = `**${settings.FEATURE_LABELS[feature]}** — ${c.active} active · built-in: ${c.builtin}${c.builtinOff ? ` (${c.builtinOff} switched off)` : ''} · yours: ${c.custom}`;
  const body = rows.length ? rows.map(itemSummary).join('\n') : (total ? `*No items on page ${page}.*` : '*You have not added any items yet. Use `/engage content add` or import a file.*');
  return reply(interaction, `${head}\n\n${body}${total > page * 10 ? `\n\n*More on page ${page + 1}.*` : ''}`.slice(0, 1990));
}

async function contentView(interaction) {
  const item = store.getByKey(interaction.options.getString('key').trim());
  if (!item) return reply(interaction, 'No item with that key.');
  const d = item.data;
  const lines = [`**${item.key}** · ${item.feature} · ${item.category} · ${item.source}${item.enabled === false ? ' · ⛔ switched off' : ''}`];
  for (const [k, v] of Object.entries(d)) if (v !== '' && v !== undefined) lines.push(`**${k}:** ${Array.isArray(v) ? v.join(' / ') : v}`);
  return reply(interaction, lines.join('\n').slice(0, 1990));
}

async function contentImport(interaction) {
  const file = interaction.options.getAttachment('file');
  if (file.size > 500000) return reply(interaction, 'That file is too large (limit 500 KB).');
  await interaction.deferReply({ flags: EPHEMERAL });
  let json;
  try {
    const res = await fetch(file.url);
    if (!res.ok) throw new Error(`download failed (${res.status})`);
    json = JSON.parse(await res.text());
  } catch (err) {
    return interaction.editReply({ content: `I couldn't read that file as JSON: ${err.message}` });
  }
  const result = store.importItems(json, interaction.user.id);
  if (!result.ok) return interaction.editReply({ content: result.error });
  const skipped = result.skipped.length ? `\nSkipped ${result.skipped.length}:\n${result.skipped.slice(0, 8).join('\n')}${result.skipped.length > 8 ? '\n…' : ''}` : '';
  return interaction.editReply({ content: `Imported **${result.added}** item${result.added === 1 ? '' : 's'}.${skipped}`.slice(0, 1990) });
}

async function contentUpload(interaction) {
  const feature = interaction.options.getString('feature');
  const file = interaction.options.getAttachment('file');
  const dryRun = !!interaction.options.getBoolean('dry_run');
  if (!/\.(js|cjs|mjs|txt)$/i.test(file.name || '')) return reply(interaction, 'Please upload a `.js` file (a plain `.txt` file works too).');
  if (file.size > jsUpload.MAX_BYTES) return reply(interaction, 'That file is too large (limit 500 KB). Split it into several files.');
  await interaction.deferReply({ flags: EPHEMERAL });
  let text;
  try {
    const res = await fetch(file.url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`download failed (${res.status})`);
    text = await res.text();
  } catch (err) {
    return interaction.editReply({ content: `I couldn't download that file: ${err.message}` });
  }
  const r = jsUpload.importJs(feature, text, interaction.user.id, { dryRun });
  if (!r.ok) return interaction.editReply({ content: `⚠️ ${r.error}\nNothing was saved.`.slice(0, 1990) });

  const lines = [
    dryRun ? '🔍 **Check only: nothing was saved.**' : '',
    `**${settings.FEATURE_LABELS[feature]}** · file read: ${r.total} ${r.total === 1 ? 'entry' : 'entries'}`,
    `${dryRun ? '✅ Would add' : '✅ Added'} **${r.added}**${r.added && !dryRun ? ' (they join the rotation straight away)' : ''}`
  ];
  if (r.duplicates) lines.push(`♻️ Skipped ${r.duplicates} already in your content`);
  if (r.examples) lines.push(`📝 Skipped ${r.examples} template example${r.examples === 1 ? '' : 's'} (flagged _example)`);
  if (r.rejected.length) lines.push(`⚠️ **Rejected ${r.rejected.length}:**`, ...r.rejected.slice(0, 8), ...(r.rejected.length > 8 ? [`…and ${r.rejected.length - 8} more`] : []));
  if (r.sample.length) lines.push('', '*First entries read:*', ...r.sample.map(t => `> ${shorten(t, 90)}`));
  if (dryRun && r.added) lines.push('', 'Happy with this? Run the same command again without `dry_run`.');
  return interaction.editReply({ content: lines.filter(l => l !== '').join('\n').slice(0, 1990), allowedMentions: NO_PING });
}

// ---------- building content from documents ----------
const BTN = { next: 'unai_dr_next', prev: 'unai_dr_prev', fact: 'unai_dr_fact', trivia: 'unai_dr_trivia', done: 'unai_dr_done' };

async function contentDraft(interaction) {
  const raw = String(interaction.options.getString('document') || '');
  const includeRestricted = !!interaction.options.getBoolean('include_restricted');
  const [idText, ...rest] = raw.split(':');
  const { doc, sources } = extractor.sourcesFor(Number(idText));
  if (!doc) return reply(interaction, 'I could not find that document. Pick one from the list that appears as you type.');
  if (!doc.memberVisible && !includeRestricted) {
    return reply(interaction, `🔒 **${doc.title}** is not visible to every member (visibility: ${doc.visibility}). Anything you add from it would be posted publicly. If that is intended, run this again with \`include_restricted:true\`.`);
  }
  const wantVersion = rest.join(':');
  const source = wantVersion ? sources.find(x => x.scope === 'version' && String(x.version) === wantVersion) : sources[0];
  if (!source) return reply(interaction, 'I could not find that version of the document.');
  const list = extractor.candidates(source.content);
  if (!list.length) return reply(interaction, 'I could not find any fact-like sentences in that text (dates, responsibilities, requirements…). You can still add items by hand with `/engage content add`.');

  let idx = 0, added = 0, notice = '';
  const view = () => {
    const c = list[idx];
    const head = `📄 **${doc.title}** — ${source.label} · visibility: \`${doc.visibility}\`${doc.memberVisible ? '' : ' ⚠️ **not visible to all members; what you add becomes public**'}\nSuggested status: **${source.suggestedStatus}** (you confirm it in the form)\n`;
    const body = `Candidate **${idx + 1} of ${list.length}**${c.heading ? ` · ${c.heading}` : ''}\n> ${c.text}\n${c.before ? `*Before:* ${shorten(c.before, 160)}\n` : ''}${c.after ? `*After:* ${shorten(c.after, 160)}\n` : ''}${notice ? `\n${notice}` : ''}`;
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(BTN.fact).setLabel('➕ Add as fact').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(BTN.trivia).setLabel('❓ Add as trivia').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(BTN.prev).setLabel('⏮').setStyle(ButtonStyle.Secondary).setDisabled(idx === 0),
      new ButtonBuilder().setCustomId(BTN.next).setLabel('Skip ⏭').setStyle(ButtonStyle.Secondary).setDisabled(idx === list.length - 1),
      new ButtonBuilder().setCustomId(BTN.done).setLabel('⏹ Done').setStyle(ButtonStyle.Danger));
    return { content: `${head}\n${body}`.slice(0, 1990), components: [row], allowedMentions: NO_PING };
  };

  const msg = await interaction.reply({ ...view(), flags: EPHEMERAL, fetchReply: true });
  const collector = db.bindEmitter(msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 20 * 60 * 1000 }));
  const finish = () => interaction.editReply({ content: `Finished. Added ${added} item${added === 1 ? '' : 's'} from **${doc.title}**. Review them with \`/engage content list\`.`, components: [] }).catch(() => {});
  collector.on('collect', async i => {
    if (i.user.id !== interaction.user.id) return i.reply({ content: 'This session belongs to someone else.', flags: EPHEMERAL });
    if (i.customId === BTN.done) { await i.deferUpdate(); collector.stop('done'); return finish(); }
    if (i.customId === BTN.next || i.customId === BTN.prev) {
      await i.deferUpdate(); notice = '';
      idx = Math.max(0, Math.min(list.length - 1, idx + (i.customId === BTN.next ? 1 : -1)));
      return interaction.editReply(view());
    }
    const feature = i.customId === BTN.fact ? 'fact' : 'trivia';
    const cand = list[idx];
    const prov = extractor.provenanceFor(doc, source, cand);
    const prefill = { category: 'tun', data: { status: source.suggestedStatus, as_of: `v${source.version}`, source: prov.source, ...(feature === 'fact' ? { text: cand.text } : { explanation: cand.text, difficulty: 'medium' }) } };
    const modalId = `unai_dr_modal_${interaction.id}_${idx}_${Date.now()}`;
    await i.showModal(forms.buildForm(feature, modalId, null, prefill));
    let sub;
    try { sub = await i.awaitModalSubmit({ time: 10 * 60 * 1000, filter: m => m.customId === modalId && m.user.id === interaction.user.id }); } catch { return; }
    const input = { ...forms.readForm(feature, sub.fields), ...prov, source: forms.readForm(feature, sub.fields).source || prov.source };
    const res = store.addCustom(feature, input, interaction.user.id);
    await sub.deferUpdate();
    if (res.ok) { added++; notice = `✅ Added \`${res.key}\` as ${feature}.`; idx = Math.min(list.length - 1, idx + 1); }
    else notice = `⚠️ Not added: ${res.error}`;
    return interaction.editReply(view());
  });
  collector.on('end', (_c, why) => { if (why !== 'done') finish(); });
}

async function contentAudit(interaction) {
  const r = store.auditSources({ disable: true });
  const pending = store.staleItems();
  const lines = [`Checked **${r.checked}** item${r.checked === 1 ? '' : 's'} drawn from documents.`];
  if (r.stale.length) lines.push(`\n⚠️ **Switched off now (${r.stale.length}):**`, ...r.stale.slice(0, 10).map(x => `• \`${x.key}\` — ${x.reason}\n   ${x.preview}`));
  else lines.push('Nothing newly out of date.');
  if (pending.length > r.stale.length) lines.push(`\n${pending.length} item${pending.length === 1 ? ' is' : 's are'} still waiting for your re-check. Compare each with the document, edit if needed, then \`/engage content switch key:<key> enabled:on\`.`);
  return reply(interaction, lines.join('\n').slice(0, 1990));
}

// ---------- main ----------
async function execute(interaction) {
  if (!permissionEngine.requireAdmin(interaction)) return;
  const group = interaction.options.getSubcommandGroup(false);
  const sub = interaction.options.getSubcommand();
  const now = Date.now();

  if (group === 'content') {
    if (sub === 'add') return contentAdd(interaction);
    if (sub === 'edit') return contentEdit(interaction);
    if (sub === 'list') return contentList(interaction);
    if (sub === 'view') return contentView(interaction);
    if (sub === 'import') return contentImport(interaction);
    if (sub === 'upload') return contentUpload(interaction);
    if (sub === 'draft') return contentDraft(interaction);
    if (sub === 'audit') return contentAudit(interaction);
    if (sub === 'export') {
      const json = JSON.stringify(store.exportCustom(), null, 2);
      return interaction.reply({ content: 'Here are your custom items.', files: [new AttachmentBuilder(Buffer.from(json, 'utf8'), { name: 'unai-engagement-content.json' })], flags: EPHEMERAL });
    }
    if (sub === 'switch') {
      const key = interaction.options.getString('key').trim(), on = interaction.options.getBoolean('enabled');
      return reply(interaction, store.setEnabled(key, on) ? `\`${key}\` is now **${on ? 'on' : 'off'}**.` : 'No item with that key.');
    }
    if (sub === 'remove') {
      const id = interaction.options.getInteger('id');
      return reply(interaction, store.removeCustom(id) ? `Deleted custom item \`c:${id}\`.` : `No custom item with id ${id}.`);
    }
  }

  if (group === 'scores') {
    if (sub === 'adjust') {
      const user = interaction.options.getUser('member'), points = interaction.options.getInteger('points');
      const feature = interaction.options.getString('board') || 'challenge';
      state.award({ userId: user.id, feature, points, awardKey: `adjust:${now}:${Math.random().toString(36).slice(2, 8)}`, now });
      return reply(interaction, `Adjusted <@${user.id}> by **${points > 0 ? '+' : ''}${points}** on the ${feature === 'trivia' ? 'Trivia' : 'Brain'} board.`);
    }
    if (sub === 'reset') {
      const scope = interaction.options.getString('scope');
      return confirm(interaction, scope === 'all' ? '⚠️ This permanently deletes **all** engagement points and leaderboards for this server.' : '⚠️ This deletes this month\'s engagement points.',
        scope === 'all' ? 'Yes, delete everything' : 'Yes, reset this month', () => `🗑️ Removed ${state.resetScores(scope, Date.now())} score record(s).`);
    }
  }

  switch (sub) {
    case 'status': return statusReport(interaction);
    case 'settings': return settingsView(interaction);
    case 'setup': {
      const channel = interaction.options.getChannel('channel');
      const zone = interaction.options.getString('timezone');
      if (zone && !tzlib.isValidTimezone(zone)) return reply(interaction, 'That timezone isn\'t valid. Use a name like `Europe/Berlin`, `America/New_York` or `UTC`.');
      settings.set('engage_channel_id', channel.id);
      if (zone) settings.set('engage_timezone', zone);
      settings.set('engage_enabled', 'true');
      for (const f of FEATURES) scheduler.resetSchedule(f);
      return reply(interaction, `Done. The module is **on**, posting in ${channel}, timezone **${settings.raw('engage_timezone')}**.\nNothing posts until you switch on an activity, e.g. \`/engage toggle feature:Jokes enabled:on\`. Use \`/engage status\` to review everything.`);
    }
    case 'toggle': {
      const feature = interaction.options.getString('feature'), on = interaction.options.getBoolean('enabled');
      if (feature === 'master') settings.set('engage_enabled', on ? 'true' : 'false');
      else { settings.set(`engage_${feature}_enabled`, on ? 'true' : 'false'); scheduler.resetSchedule(feature); }
      const note = on && !settings.raw('engage_channel_id') && !settings.raw(`engage_${feature}_channel_id`) ? '\n⚠️ No channel is set yet: use `/engage setup` or `/engage channel`.' : '';
      return reply(interaction, `${feature === 'master' ? 'The engagement module' : settings.FEATURE_LABELS[feature]} is now **${on ? 'on' : 'off'}**.${note}`);
    }
    case 'pause': settings.set('engage_paused', 'true'); return reply(interaction, '⏸️ All automated engagement posts are **paused**. Members can still use the commands. Use `/engage resume` to continue.');
    case 'resume': settings.set('engage_paused', 'false'); return reply(interaction, '▶️ Automated engagement posts are **running** again.');
    case 'channel': {
      const feature = interaction.options.getString('feature'), channel = interaction.options.getChannel('channel');
      const key = feature === 'default' ? 'engage_channel_id' : `engage_${feature}_channel_id`;
      settings.set(key, channel ? channel.id : '');
      return reply(interaction, channel ? `${feature === 'default' ? 'Default channel' : settings.FEATURE_LABELS[feature]} → ${channel}.` : `Cleared the channel for ${feature === 'default' ? 'the default' : settings.FEATURE_LABELS[feature]}.`);
    }
    case 'set': {
      const key = interaction.options.getString('setting'), res = settings.set(key, interaction.options.getString('value'));
      if (!res.ok) return reply(interaction, `Not changed: ${res.error}`);
      if (res.resets) scheduler.resetSchedule(res.resets);
      if (key === 'engage_timezone' || key.startsWith('engage_quiet')) for (const f of FEATURES) scheduler.resetSchedule(f);
      return reply(interaction, `\`${key.replace(/^engage_/, '')}\` is now \`${res.value || '—'}\`.`);
    }
    case 'post': {
      const feature = interaction.options.getString('feature');
      if ((feature === 'challenge' || feature === 'trivia') && state.openPublicEvent(feature)) return reply(interaction, 'A question of that kind is still open. Reveal it first with `/engage reveal`.');
      const { channel, error } = await scheduler.resolveChannel(interaction.guild, feature);
      if (error) return reply(interaction, error);
      try {
        const r = await scheduler.postFeature(channel, feature, { now });
        if (!r.ok) return reply(interaction, 'There is nothing to post: that activity has no active content. Add some with `/engage content add`.');
        state.countPost(now);
        return reply(interaction, `Posted in ${channel}.`);
      } catch (err) { return reply(interaction, `I couldn't post there: ${err.message}`); }
    }
    case 'reveal': {
      const feature = interaction.options.getString('feature') || 'challenge';
      const ev = state.openPublicEvent(feature);
      if (!ev) return reply(interaction, 'There is no open question of that kind.');
      await scheduler.revealPublic(interaction.guild, ev.id, { now });
      return reply(interaction, 'Solution revealed.');
    }
  }
}

module.exports = { data, execute, autocomplete, category };
