// ============================================================
// Buttons and forms for the question games. Posted questions keep working after a
// restart because every button id is  eng:<action>:<eventId>[:<arg>]  and everything
// else is looked up on the server. The client never tells us whether it was right.
// ============================================================
const { MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
const config = require('../config/configManager');
const settings = require('./settings');
const state = require('./state');
const store = require('./contentStore');
const play = require('./play');
const render = require('./render');
const gate = require('./gate');

const EPHEMERAL = MessageFlags.Ephemeral;
const NO_PING = { parse: [] };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Turns a scoring result into text for the member who answered. */
function describe(result) {
  const s = result.event?.snapshot;
  switch (result.status) {
    case 'correct': {
      let t = result.points > 0
        ? `✅ **Correct!** +${plural(result.points, 'point')}${result.bonus ? ` (including a +${result.bonus} first-solver bonus ⚡)` : ''}`
        : '✅ **Correct!**';
      if (result.alreadyScored) t += '\nYou had already earned points for this question.';
      if (result.capped) t += '\nYou have reached today\'s limit for personal trivia points.';
      return t;
    }
    case 'wrong': return result.attemptsLeft > 0 ? `❌ Not quite. You have ${plural(result.attemptsLeft, 'attempt')} left.` : '❌ Not quite, and that was your last attempt.';
    case 'solved': return '✅ You have already solved this one.';
    case 'locked': return 'You have used all your attempts on this question.';
    case 'slow': return '⏳ Slow down a little — try again in a few seconds.';
    case 'closed': return '🔒 This question is closed.';
    case 'not_owner': return 'That question belongs to someone else. Use `/trivia` to get your own.';
    case 'bad_input': return 'Please type a short answer (up to 200 characters).';
    default: return 'That question is no longer available.';
  }
}

/** Does this result end the member's play on a personal question (so we show the solution)? */
const finished = r => r.status === 'correct' || r.status === 'locked' || (r.status === 'wrong' && r.attemptsLeft === 0);

function personalReveal(result) {
  const s = result.event.snapshot;
  const parts = [describe(result), `**Answer:** ${render.solutionText(s)}`];
  if (s.explanation) parts.push(s.explanation);
  if (s.context) parts.push(`📜 ${s.context}`);
  const status = render.badge(s);
  if (s.source || status) parts.push(`📚 ${[s.source && `Source: ${s.source}`, status].filter(Boolean).join(' — ')}`);
  return parts.join('\n\n').slice(0, 1900);
}

/** Basic checks for any button/form press. @returns {string|null} a refusal message */
function refusal(interaction) {
  if (config.getBool('lockdown_enabled')) return 'UNAI is in lockdown right now, so engagement features are paused.';
  if (!settings.get('engage_enabled')) return 'Engagement features are turned off in this server.';
  if (interaction.channel && config.isChannelBlocked(interaction.channel.id, interaction.channel.parentId)) return 'Engagement features are not available in this channel.';
  return null;
}

const reply = (interaction, content, extra = {}) => interaction.reply({ content, flags: EPHEMERAL, allowedMentions: NO_PING, ...extra });

// ---------- personal trivia (used by /trivia and the "Another question" button) ----------
/**
 * Starts a personal trivia question for one member.
 * @param {object} interaction - a command or button interaction we can reply to
 * @param {{category?: string, mode?: 'reply'|'update'}} opts
 */
async function sendPersonalTrivia(interaction, { category = null, mode = 'reply', now = Date.now() } = {}) {
  const userId = interaction.user.id;
  const send = payload => (mode === 'update' && interaction.update ? interaction.update(payload) : interaction.reply({ flags: EPHEMERAL, allowedMentions: NO_PING, ...payload }));

  const cats = category ? [category] : settings.get('engage_trivia_categories');
  if (store.pool('trivia', { categories: cats.length ? cats : [] }).length === 0 && store.pool('trivia').length === 0) {
    return send({ content: 'There are no trivia questions yet. An admin can add some with `/engage content add feature:trivia` (or import a file).', components: [], embeds: [] });
  }
  const solved = state.solvedTriviaKeys(userId);
  let item = store.pick('trivia', { categories: cats, window: 60, exclude: solved });
  let replay = false;
  if (!item) { item = store.pick('trivia', { categories: cats, window: 60 }); replay = true; }   // everything solved: replay for fun
  if (!item) return send({ content: 'No trivia questions match that category.', components: [], embeds: [] });

  const ev = play.openEvent({ feature: 'trivia', item, kind: 'personal', ownerId: userId, channelId: interaction.channelId, now });
  const msg = render.questionMessage({ eventId: ev.id, snapshot: ev.snapshot, kind: 'personal' });
  return send({ content: replay ? '*You have answered every question in this category: replaying for fun (no new points).*' : '', ...msg });
}

// ---------- handlers ----------
async function onChoice(interaction, eventId, index) {
  const result = play.submitAnswer({ eventId, userId: interaction.user.id, choiceIndex: Number(index) });
  return respond(interaction, result);
}

async function onText(interaction, eventId) {
  const event = state.getEvent(eventId);
  if (!event || event.status !== 'open') return reply(interaction, describe({ status: event ? 'closed' : 'missing' }));
  if (event.kind === 'personal' && event.owner_id !== interaction.user.id) return reply(interaction, describe({ status: 'not_owner' }));
  const row = state.getAnswerRow(eventId, interaction.user.id);
  if (row?.correct) return reply(interaction, describe({ status: 'solved' }));
  if (row && row.attempts >= event.snapshot.maxAttempts) return reply(interaction, describe({ status: 'locked' }));

  const modal = new ModalBuilder().setCustomId(`eng:m:${eventId}`).setTitle('Your answer').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('answer').setLabel('Type your answer').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(200))
  );
  return interaction.showModal(modal);
}

async function onModal(interaction, eventId) {
  const result = play.submitAnswer({ eventId, userId: interaction.user.id, text: interaction.fields.getTextInputValue('answer') });
  return respond(interaction, result);
}

async function respond(interaction, result) {
  const personalDone = result.event?.kind === 'personal' && finished(result);
  if (personalDone) {
    const payload = { content: personalReveal(result), embeds: [], components: render.anotherButton(result.event.id), allowedMentions: NO_PING };
    if (interaction.update && (interaction.isButton?.() || interaction.isFromMessage?.())) return interaction.update(payload);
    return interaction.reply({ ...payload, flags: EPHEMERAL });
  }
  return reply(interaction, describe(result));
}

async function onLeaderboard(interaction) {
  const rows = state.leaderboard({ board: 'all', period: 'monthly', limit: 10 });
  const callerRank = state.rankOf(interaction.user.id, { board: 'all', period: 'monthly' });
  return reply(interaction, '', { embeds: [render.leaderboardEmbed({ rows, board: 'all', period: 'monthly', callerRank })] });
}

async function onNext(interaction, eventId) {
  const event = state.getEvent(eventId);
  if (!event || event.owner_id !== interaction.user.id) return reply(interaction, describe({ status: 'not_owner' }));
  const g = gate.check({ channel: interaction.channel, userId: interaction.user.id, feature: 'trivia', kind: 'personal' });
  if (!g.ok) return reply(interaction, g.message);
  gate.touch({ channel: interaction.channel, userId: interaction.user.id, feature: 'trivia', kind: 'personal' });
  return sendPersonalTrivia(interaction, { mode: 'update' });
}

/** Entry point for every  eng:*  button press and form submission. */
async function handle(interaction) {
  if (interaction.user?.bot) return;
  const [, action, idText, arg] = String(interaction.customId || '').split(':');
  const eventId = Number(idText);
  if (!Number.isInteger(eventId) || eventId < 1) return;

  const blocked = refusal(interaction);
  if (blocked) return reply(interaction, blocked);

  try {
    if (interaction.isButton?.()) {
      if (action === 'a') return await onChoice(interaction, eventId, arg);
      if (action === 't') return await onText(interaction, eventId);
      if (action === 'lb') return await onLeaderboard(interaction);
      if (action === 'nt') return await onNext(interaction, eventId);
    } else if (interaction.isModalSubmit?.() && action === 'm') {
      return await onModal(interaction, eventId);
    }
  } catch (err) {
    console.error('[UNAI] Engagement interaction error:', err);
    if (!interaction.replied && !interaction.deferred) await reply(interaction, 'Something went wrong. Please try again.').catch(() => {});
  }
}

module.exports = { handle, sendPersonalTrivia, describe };
