// /joke — a random joke from UNAI's local collection (no AI, no cost).
const { SlashCommandBuilder } = require('discord.js');
const store = require('../engagement/contentStore');
const render = require('../engagement/render');
const { serve } = require('../engagement/publicCommand');

const category = 'Engagement & Fun';
const memberFacing = true;

const data = new SlashCommandBuilder()
  .setName('joke')
  .setDescription('Get a random joke or witty remark from UNAI')
  .addStringOption(o => o.setName('category').setDescription('Optional: pick a style').setRequired(false)
    .addChoices(...store.CATEGORIES.joke.map(c => ({ name: render.label(c), value: c }))));

const execute = interaction => serve(interaction, 'joke', render.jokeEmbed);
module.exports = { data, execute, category, memberFacing };
