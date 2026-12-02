// ============================================================
// Who may use an engagement command right now, and how often.
// Respects the module's own switches, lockdown, UNAI's blocked channels and optional
// command-channel restriction, plus per-member and per-channel cooldowns, so activities
// can't be spammed. (Not tied to any AI setting: these features keep working when the
// AI quota is exhausted or AI is switched off.)
// ============================================================
const db = require('../config/db');
const config = require('../config/configManager');
const settings = require('./settings');

const userLast = new Map();     // `${guild}:${feature}:${user}` -> ms
const channelLast = new Map();  // `${guild}:${channel}` -> ms

/**
 * @param {{channel: {id: string, parentId?: string}, userId: string, feature: string, kind: 'public'|'personal'}} args
 * @returns {{ok: true} | {ok: false, message: string}}
 */
function check({ channel, userId, feature, kind, now = Date.now() }) {
  if (config.getBool('lockdown_enabled')) return { ok: false, message: 'UNAI is in lockdown right now, so engagement features are paused.' };
  if (!settings.get('engage_enabled') || !settings.get(`engage_${feature}_enabled`)) return { ok: false, message: 'That feature is not turned on in this server. An admin can enable it with `/engage toggle`.' };
  if (channel && config.isChannelBlocked(channel.id, channel.parentId)) return { ok: false, message: 'Engagement features are not available in this channel.' };

  if (kind === 'public') {
    const only = settings.raw('engage_commands_channel_id');
    if (only && channel && channel.id !== only) return { ok: false, message: `Please use this in <#${only}>.` };
  }

  const guild = db.currentGuildId();
  const perUser = (feature === 'trivia' ? settings.get('engage_trivia_cooldown_seconds') : settings.get('engage_command_cooldown_seconds')) * 1000;
  const lastUser = userLast.get(`${guild}:${feature}:${userId}`) || 0;
  if (perUser && now - lastUser < perUser) {
    return { ok: false, message: `Easy there! Try again in ${Math.ceil((perUser - (now - lastUser)) / 1000)}s.` };
  }
  if (kind === 'public' && channel) {
    const perChannel = settings.get('engage_channel_cooldown_seconds') * 1000;
    const lastChan = channelLast.get(`${guild}:${channel.id}`) || 0;
    if (perChannel && now - lastChan < perChannel) return { ok: false, message: 'This channel just had one — give it a moment.' };
  }
  return { ok: true };
}

/** Records a successful use (call after check() passed and the command ran). */
function touch({ channel, userId, feature, kind, now = Date.now() }) {
  const guild = db.currentGuildId();
  userLast.set(`${guild}:${feature}:${userId}`, now);
  if (kind === 'public' && channel) channelLast.set(`${guild}:${channel.id}`, now);
}

function reset() { userLast.clear(); channelLast.clear(); }

module.exports = { check, touch, reset };
