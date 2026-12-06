// ============================================================
// The engagement scheduler: decides WHEN automated posts happen and posts them.
// One tick a minute, per server, inside that server's own data scope. No AI.
//
// Anti-spam rules (all configurable, all enforced here):
//   - everything is off until an admin enables it; one master switch + one pause switch
//   - quiet hours (server time): no automated posts
//   - at most N automated posts per day across ALL features
//   - at least M minutes between any two automated posts (so events never overlap)
//   - at most ONE post per tick, even if several features are due
//   - randomised timing: interval features wait a random time between their min and max;
//     daily features post at their time ± random jitter, and a missed slot is skipped
//   - a new challenge/trivia question waits until the previous one has been revealed
//   - recently used content isn't repeated (see contentStore.pick)
//   - lockdown stops everything; blocked channels are never posted in
// ============================================================
const { PermissionFlagsBits } = require('discord.js');
const db = require('../config/db');
const config = require('../config/configManager');
const settings = require('./settings');
const state = require('./state');
const store = require('./contentStore');
const play = require('./play');
const render = require('./render');
const tz = require('./tz');

const ORDER = ['challenge', 'word', 'trivia', 'fact', 'joke'];      // when several are due, this is the priority
const DAILY = new Set(['challenge', 'word']);
const STALE_DAILY_MS = 6 * 3600 * 1000;
const RETRY_AFTER_ERROR_MS = 60 * 60 * 1000;
const NO_PING = { parse: [] };

// ---------- scheduling math ----------
const zone = () => settings.raw('engage_timezone');
const jitterMs = (minutes, rng) => (rng() * 2 - 1) * minutes * 60 * 1000;

function pushOutOfQuiet(ms) {
  if (!settings.get('engage_quiet_enabled')) return ms;
  return tz.endOfQuiet(ms, zone(), settings.raw('engage_quiet_start'), settings.raw('engage_quiet_end'));
}

/** Next time a feature should post, measured from `now`. */
function computeNext(feature, now, rng = Math.random) {
  let t;
  if (DAILY.has(feature)) {
    const base = tz.nextDailyOccurrence(now, settings.raw(`engage_${feature}_time`), zone());
    t = base + jitterMs(settings.get(`engage_${feature}_jitter_minutes`), rng);
    t = Math.max(t, now + 5 * 60 * 1000);
  } else {
    const min = settings.get(`engage_${feature}_min_hours`);
    const max = Math.max(min, settings.get(`engage_${feature}_max_hours`));
    t = now + (min + rng() * (max - min)) * 3600 * 1000;
  }
  return pushOutOfQuiet(t);
}

const nextKey = f => `next:${f}`;
const getNext = f => Number(state.getState(nextKey(f)) || 0);
/** Forget a feature's planned time (called when its schedule settings change). */
const resetSchedule = f => state.delState(nextKey(f));

// ---------- channels ----------
/** @returns {Promise<{channel?: object, error?: string}>} */
async function resolveChannel(guild, feature) {
  const id = settings.raw(`engage_${feature}_channel_id`) || settings.raw('engage_channel_id');
  if (!id) return { error: 'No channel set (use /engage setup or /engage channel).' };
  const channel = await guild.channels.fetch(id).catch(() => null);
  if (!channel || !channel.isTextBased?.()) return { error: `Channel <#${id}> is missing or is not a text channel.` };
  if (config.isChannelBlocked(channel.id, channel.parentId)) return { error: `<#${id}> is a UNAI-blocked channel.` };
  const me = guild.members?.me;
  const perms = channel.permissionsFor?.(me);
  if (perms && !perms.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    return { error: `I need View Channel, Send Messages and Embed Links in <#${id}>.` };
  }
  return { channel };
}

// ---------- posting ----------
const REPEAT_WINDOW = { joke: 40, fact: 40, word: 60, challenge: 60, trivia: 60 };

/**
 * Posts one item of a feature to a channel. Used by the scheduler and by `/engage post`.
 * @returns {Promise<{ok: true, key: string, eventId?: number} | {ok: false, reason: string}>}
 */
async function postFeature(channel, feature, { now = Date.now(), rng = Math.random } = {}) {
  const item = store.pick(feature, { categories: settings.get(`engage_${feature}_categories`), window: REPEAT_WINDOW[feature], rng });
  if (!item) return { ok: false, reason: 'no_content' };

  if (feature === 'joke') {
    await channel.send({ embeds: [render.jokeEmbed(item)], allowedMentions: NO_PING });
    store.recordPosted('joke', item.key, now);
  } else if (feature === 'fact') {
    await channel.send({ embeds: [render.factEmbed(item)], allowedMentions: NO_PING });
    store.recordPosted('fact', item.key, now);
  } else if (feature === 'word') {
    await channel.send({ embeds: [render.wordEmbed(item)], allowedMentions: NO_PING });
    store.recordPosted('word', item.key, now);
    state.setState('word:today', `${state.periodKeys(now).day}|${item.key}`);
  } else {
    const ev = play.openEvent({ feature, item, kind: 'public', channelId: channel.id, now, rng });
    try {
      const sent = await channel.send({ ...render.questionMessage({ eventId: ev.id, snapshot: ev.snapshot, kind: 'public', revealAt: ev.revealAt }), allowedMentions: NO_PING });
      state.setEventMessage(ev.id, channel.id, sent.id);
    } catch (err) {
      state.deleteEvent(ev.id);
      throw err;
    }
    return { ok: true, key: item.key, eventId: ev.id };
  }
  return { ok: true, key: item.key };
}

/**
 * Reveals a public question: closes it, then edits its message to show the solution.
 * @returns {Promise<boolean>} false if it was already revealed
 */
async function revealPublic(guild, eventId, { now = Date.now(), announce = true } = {}) {
  const closed = play.closeEvent(eventId, now);
  if (!closed) return false;
  const { event, solvers, participants } = closed;
  try {
    const channel = await guild.channels.fetch(event.channel_id).catch(() => null);
    const message = channel && event.message_id ? await channel.messages.fetch(event.message_id).catch(() => null) : null;
    if (message) {
      await message.edit({ ...render.revealMessage({ snapshot: event.snapshot, solvers, participants }), allowedMentions: NO_PING });
      if (announce) await message.reply({ content: '✅ The solution has been revealed above.', allowedMentions: NO_PING }).catch(() => {});
    }
  } catch (err) {
    console.warn('[UNAI] Could not edit the revealed question:', err.message);
  }
  return true;
}

// ---------- monthly winner ----------
async function maybeAnnounceWinner(guild, now) {
  if (!settings.get('engage_announce_monthly_winner')) return null;
  if (!settings.get('engage_challenge_enabled') && !settings.get('engage_trivia_enabled')) return null;
  const prev = tz.previousMonthKey(new Date(now), zone());
  if (state.winnerAnnounced(prev)) return null;

  const top = state.leaderboard({ board: 'all', month: prev, limit: 3 });
  if (!top.length) { state.recordWinner(prev, [], now); return null; }

  const { channel, error } = await resolveChannel(guild, 'challenge');
  if (error) return null;                                            // try again on a later tick
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${prev}-15T12:00:00Z`));
  await channel.send({ embeds: [render.winnerEmbed({ monthLabel, top })], allowedMentions: NO_PING });
  state.recordWinner(prev, top, now);
  state.countPost(now);
  return { posted: 'winner' };
}

// ---------- the tick ----------
/**
 * One scheduling pass for one server (the caller has already put the server in scope).
 * @returns {Promise<{posted: string|null, revealed: number, skipped: string|null}>}
 */
async function tickGuild(guild, { now = Date.now(), rng = Math.random } = {}) {
  const result = { posted: null, revealed: 0, skipped: null };
  if (config.getBool('lockdown_enabled')) { result.skipped = 'lockdown'; return result; }

  state.cleanup(now);

  // Once a day, re-check anything drawn from a knowledge-base document: if the passage it was based on
  // changed or went away, the item is switched off until an admin re-checks it (never shown as current by mistake).
  const today = state.periodKeys(now).day;
  if (state.getState('audit:day') !== today) { state.setState('audit:day', today); store.auditSources({ disable: true }); }

  // Solutions are revealed on time even if automated posting is paused or switched off.
  const quiet = settings.get('engage_quiet_enabled') && tz.isQuiet(new Date(now), zone(), settings.raw('engage_quiet_start'), settings.raw('engage_quiet_end'));
  for (const ev of state.dueReveals(now)) {
    if (await revealPublic(guild, ev.id, { now, announce: !quiet })) result.revealed++;
  }

  if (!settings.get('engage_enabled')) { result.skipped = 'disabled'; return result; }
  if (settings.get('engage_paused')) { result.skipped = 'paused'; return result; }

  // Keep every feature's schedule tidy: off = no plan; on = a plan (never "instantly").
  for (const f of ORDER) {
    if (!settings.get(`engage_${f}_enabled`)) { resetSchedule(f); continue; }
    const planned = getNext(f);
    if (!planned || (DAILY.has(f) && now - planned > STALE_DAILY_MS)) state.setState(nextKey(f), computeNext(f, now, rng));
  }

  if (quiet) { result.skipped = 'quiet'; return result; }
  if (state.postsToday(now) >= settings.get('engage_max_posts_per_day')) { result.skipped = 'daily_limit'; return result; }
  if (now - state.lastAnyPost() < settings.get('engage_min_gap_minutes') * 60 * 1000) { result.skipped = 'gap'; return result; }

  const winner = await maybeAnnounceWinner(guild, now);
  if (winner) { result.posted = 'winner'; return result; }

  for (const f of ORDER) {
    if (!settings.get(`engage_${f}_enabled`) || getNext(f) > now) continue;
    if ((f === 'challenge' || f === 'trivia') && state.openPublicEvent(f)) continue;   // wait for the last one to be revealed

    const { channel, error } = await resolveChannel(guild, f);
    if (error) { state.setState(`error:${f}`, `${now}|${error}`); state.setState(nextKey(f), now + RETRY_AFTER_ERROR_MS); continue; }
    try {
      const res = await postFeature(channel, f, { now, rng });
      if (!res.ok) { state.setState(`error:${f}`, `${now}|No content available (add some with /engage content add).`); state.setState(nextKey(f), computeNext(f, now, rng)); continue; }
      state.delState(`error:${f}`);
      state.countPost(now);
      state.setState(nextKey(f), computeNext(f, now, rng));
      result.posted = f;
      return result;                                                   // one post per tick
    } catch (err) {
      state.setState(`error:${f}`, `${now}|${err.message}`);
      state.setState(nextKey(f), now + RETRY_AFTER_ERROR_MS);
      console.warn(`[UNAI] Engagement post failed (${f}, server ${db.currentGuildId()}):`, err.message);
    }
  }
  result.skipped = 'nothing_due';
  return result;
}

// ---------- running it ----------
let timer = null;
let running = false;

async function runAll(client, guildAccess) {
  if (running) return;
  running = true;
  try {
    for (const guild of client.guilds.cache.values()) {
      if (guildAccess && !guildAccess.isGuildAllowed(guild.id)) continue;
      await db.runInGuild(guild.id, () => tickGuild(guild)).catch(err => console.warn(`[UNAI] Engagement tick failed (${guild.id}):`, err.message));
    }
  } finally { running = false; }
}

function start(client, guildAccess) {
  if (timer) return;
  timer = setInterval(() => runAll(client, guildAccess), 60 * 1000);
  setTimeout(() => runAll(client, guildAccess), 20 * 1000);
}

module.exports = { start, tickGuild, postFeature, revealPublic, resolveChannel, computeNext, resetSchedule, getNext, ORDER, DAILY };
