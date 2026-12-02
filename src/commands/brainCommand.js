// /brain — find today's Daily Brain Challenge (and your status on it).
const { SlashCommandBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config/configManager');
const settings = require('../engagement/settings');
const state = require('../engagement/state');

const category = 'Engagement & Fun';
const memberFacing = true;

const data = new SlashCommandBuilder()
  .setName('brain')
  .setDescription('Find today\'s Daily Brain Challenge and see how you are doing');

async function execute(interaction) {
  const reply = content => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  if (config.getBool('lockdown_enabled')) return reply('UNAI is in lockdown right now, so engagement features are paused.');
  if (!settings.get('engage_enabled') || !settings.get('engage_challenge_enabled')) return reply('The Daily Brain Challenge is not turned on in this server.');
  if (interaction.channel && config.isChannelBlocked(interaction.channel.id, interaction.channel.parentId)) return reply('Engagement features are not available in this channel.');

  const event = state.openPublicEvent('challenge');
  const rank = state.rankOf(interaction.user.id, { board: 'brain', period: 'monthly' });
  const standing = rank ? `\nThis month you are **#${rank.rank}** on the Brain leaderboard with **${rank.points}** pts.` : '\nYou have no points on this month\'s Brain leaderboard yet.';

  if (!event) return reply(`No challenge is open right now. The next one arrives automatically; check back soon!${standing}`);

  const row = state.getAnswerRow(event.id, interaction.user.id);
  const status = row?.correct ? '✅ You have solved it.' : row ? `You have used ${row.attempts} of ${event.snapshot.maxAttempts} attempt${event.snapshot.maxAttempts === 1 ? '' : 's'}.` : 'You have not answered yet.';
  const payload = { content: `🧠 **Today's challenge is open!** ${status}${standing}`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
  if (event.channel_id && event.message_id) {
    payload.components = [new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Go to the challenge')
      .setURL(`https://discord.com/channels/${interaction.guildId}/${event.channel_id}/${event.message_id}`))];
  }
  return interaction.reply(payload);
}

module.exports = { data, execute, category, memberFacing };
