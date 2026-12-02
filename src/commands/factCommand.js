// /fact — a "Did you know?" fact from UNAI's curated local collection (no AI, no cost).
const { SlashCommandBuilder } = require('discord.js');
const store = require('../engagement/contentStore');
const render = require('../engagement/render');
const { serve } = require('../engagement/publicCommand');

const category = 'Engagement & Fun';
const memberFacing = true;

const data = new SlashCommandBuilder()
  .setName('fact')
  .setDescription('Get a "Did you know?" fact')
  .addStringOption(o => o.setName('category').setDescription('Optional: pick a subject').setRequired(false)
    .addChoices(...store.CATEGORIES.fact.map(c => ({ name: render.label(c), value: c }))));

const execute = interaction => serve(interaction, 'fact', render.factEmbed);
module.exports = { data, execute, category, memberFacing };
