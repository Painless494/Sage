// ============================================================
// 🌐 reaction translation
// A member reacts to any message with 🌐 and receives the translation privately.
//
// Discord limits that shape this feature:
//   - A reaction is NOT an interaction, so it can't be answered with an ephemeral
//     message. The only private channel to a member is a direct message, so the
//     translation is delivered by DM — never in the channel.
//   - If the member's DMs are closed, nothing is translated (no quota is spent): a
//     short notice with no translated text appears in the channel and deletes itself.
//   - Removing the member's own 🌐 afterwards needs the "Manage Messages" permission
//     in that channel; without it the reaction simply stays.
//   - Needs the GuildMessageReactions intent (not privileged — no portal toggle) and
//     the Message/Channel/Reaction partials so reactions on older, uncached messages
//     still arrive.
// It uses the exact same flow as Apps → Translate Message (translateAndReply), so
// limits, caching, the free-quota guard, blocked channels and lockdown all apply.
// ============================================================
const configManager = require('../config/configManager');
const i18n = require('../i18n/i18n');
const languagePrefs = require('../i18n/languagePrefs');
const service = require('./translationService');
const flow = require('./translateFlow');
const limits = require('./limits');

const TRIGGER_EMOJI = '🌐';
const COOLDOWN_MS = 4000;
const NOTICE_LIFETIME_MS = 15000;
const lastTrigger = new Map(); // userId -> timestamp (ignores rapid-fire reacting)
let warnedNoRemovePermission = false;

async function removeReaction(reaction, user) {
  try {
    await reaction.users.remove(user.id);
  } catch (err) {
    if (!warnedNoRemovePermission) {
      warnedNoRemovePermission = true;
      console.warn('[UNAI] Could not remove a 🌐 reaction (the bot needs "Manage Messages" in that channel). It will stay on the message. Further occurrences are not logged.');
    }
  }
}

/** Short, self-deleting channel notice used ONLY when a DM can't be delivered. Contains no translated text. */
async function postDmFailedNotice(channel, user, uiLang) {
  try {
    await i18n.ensure(uiLang);
    const notice = await channel.send({
      content: i18n.t('tr.dm_failed', uiLang, { user: `<@${user.id}>` }),
      allowedMentions: { users: [user.id] }
    });
    setTimeout(() => notice.delete().catch(() => {}), NOTICE_LIFETIME_MS);
  } catch { /* no permission to post: nothing more we can do */ }
}

async function handleReactionAdd(reaction, user) {
  // Cheapest checks first: no fetches for reactions we don't care about.
  if (user.bot || reaction.emoji?.name !== TRIGGER_EMOJI) return;
  if (!configManager.getBool('translation_reactions_enabled')) return;

  try {
    if (reaction.partial) reaction = await reaction.fetch();
    let message = reaction.message;
    if (message.partial) message = await message.fetch();
    if (user.partial) user = await user.fetch();
    if (!message.guild) return; // guild messages only

    // Same safeguards as every other translation path. Silent on purpose: no reply
    // to a reaction should reveal why a channel or feature is restricted.
    if (flow.blockedReason({ channel: message.channel })) return;

    // Ignore rapid repeats and a member who already has a translation running.
    const now = Date.now();
    if (now - (lastTrigger.get(user.id) || 0) < COOLDOWN_MS || limits.isBusy(user.id)) {
      await removeReaction(reaction, user);
      return;
    }
    lastTrigger.set(user.id, now);

    const prefs = languagePrefs.get(user.id);
    // A reaction carries no Discord app-language, so without a saved preference we use English.
    const targetCode = languagePrefs.effectiveTranslationLanguage(user.id, null);
    const uiLang = languagePrefs.interfaceLanguage(user.id, null);
    await i18n.ensure(uiLang);

    // Open the DM first with a placeholder: if the member's DMs are closed we find out
    // BEFORE spending any of the free quota.
    let dm;
    try {
      dm = await user.send({ content: i18n.t('tr.working', uiLang), allowedMentions: { parse: [] } });
    } catch {
      await postDmFailedNotice(message.channel, user, uiLang);
      await removeReaction(reaction, user);
      return;
    }

    const responder = {
      editReply: p => dm.edit({ content: p.content, allowedMentions: { parse: [] } }),
      followUp: p => user.send({ content: p.content, allowedMentions: { parse: [] } })
    };

    await flow.translateAndReply(responder, {
      rawText: service.extractMessageText(message),
      targetCode, userId: user.id, uiLang,
      sourceLink: message.url,
      hint: !prefs.saved
    });

    await removeReaction(reaction, user);
  } catch (err) {
    console.error('[UNAI] 🌐 reaction translation error:', err.message);
  }
}

module.exports = { handleReactionAdd, TRIGGER_EMOJI };
