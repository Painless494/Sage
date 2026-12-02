// /leaderboard — Brain Challenge and TUN Trivia standings (daily, weekly, monthly, all-time).
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const config = require('../config/configManager');
const settings = require('../engagement/settings');
const state = require('../engagement/state');
const render = require('../engagement/render');
const gate = require('../engagement/gate');

const category = 'Engagement & Fun';
const memberFacing = true;

const data = new SlashCommandBuilder()
  .setName('leaderboard')
  .setDescription('Show the Brain Challenge and Trivia leaderboards')
  .addStringOption(o => o.setName('period').setDescription('Time period (default: this month)').setRequired(false)
    .addChoices({ name: 'Today', value: 'daily' }, { name: 'This week', value: 'weekly' }, { name: 'This month', value: 'monthly' }, { name: 'All time', value: 'overall' }))
  .addStringOption(o => o.setName('board').setDescription('Which game (default: everything combined)').setRequired(false)
    .addChoices({ name: 'Everything combined', value: 'all' }, { name: 'Brain Challenge', value: 'brain' }, { name: 'TUN Trivia', value: 'trivia' }))
  .addBooleanOption(o => o.setName('share').setDescription('Post it in the channel for everyone (default: only you see it)').setRequired(false));

async function execute(interaction) {
  const ephemeral = payload => interaction.reply({ ...payload, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  if (config.getBool('lockdown_enabled')) return ephemeral({ content: 'UNAI is in lockdown right now, so engagement features are paused.' });
  if (!settings.get('engage_enabled')) return ephemeral({ content: 'Engagement features are not turned on in this server.' });
  if (interaction.channel && config.isChannelBlocked(interaction.channel.id, interaction.channel.parentId)) return ephemeral({ content: 'Engagement features are not available in this channel.' });

  const period = interaction.options.getString('period') || 'monthly';
  const board = interaction.options.getString('board') || 'all';
  const share = !!interaction.options.getBoolean('share');

  if (share) {
    const g = gate.check({ channel: interaction.channel, userId: interaction.user.id, feature: 'joke', kind: 'public' });
    if (!g.ok && /Try again|just had one/.test(g.message)) return ephemeral({ content: g.message });   // honour the anti-spam cooldowns for public posts
  }
  const rows = state.leaderboard({ board, period, limit: 10 });
  const callerRank = state.rankOf(interaction.user.id, { board, period });
  const embed = render.leaderboardEmbed({ rows, board, period, callerRank });
  if (share) { gate.touch({ channel: interaction.channel, userId: interaction.user.id, feature: 'joke', kind: 'public' }); return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } }); }
  return ephemeral({ embeds: [embed] });
}

module.exports = { data, execute, category, memberFacing };
