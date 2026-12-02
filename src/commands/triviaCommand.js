// /trivia — a personal TUN trivia question, answered privately with buttons or a form.
// Questions come from the server's own library (admins add TUN/constitution/history items).
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const store = require('../engagement/contentStore');
const render = require('../engagement/render');
const gate = require('../engagement/gate');
const interactions = require('../engagement/interactions');

const category = 'Engagement & Fun';
const memberFacing = true;

const data = new SlashCommandBuilder()
  .setName('trivia')
  .setDescription('Test your knowledge of TUN with a private trivia question')
  .addStringOption(o => o.setName('category').setDescription('Optional: pick a subject').setRequired(false)
    .addChoices(...store.CATEGORIES.trivia.map(c => ({ name: render.label(c), value: c }))));

async function execute(interaction) {
  const args = { channel: interaction.channel, userId: interaction.user.id, feature: 'trivia', kind: 'personal' };
  const g = gate.check(args);
  if (!g.ok) return interaction.reply({ content: g.message, flags: MessageFlags.Ephemeral });
  gate.touch(args);
  return interactions.sendPersonalTrivia(interaction, { category: interaction.options.getString('category') });
}

module.exports = { data, execute, category, memberFacing };
