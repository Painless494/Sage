// /word — today's Word of the Day (the same word all day; no AI, no cost).
const { SlashCommandBuilder } = require('discord.js');
const store = require('../engagement/contentStore');
const render = require('../engagement/render');
const settings = require('../engagement/settings');
const state = require('../engagement/state');
const { serve } = require('../engagement/publicCommand');

const category = 'Engagement & Fun';
const memberFacing = true;

const data = new SlashCommandBuilder()
  .setName('word')
  .setDescription('Show today\'s Word of the Day');

/** Today's word: whatever was already posted/chosen today, otherwise pick one and remember it. */
function todaysWord() {
  const now = Date.now();
  const today = state.periodKeys(now).day;
  const saved = state.getState('word:today');
  if (saved && saved.startsWith(`${today}|`)) {
    const item = store.getByKey(saved.slice(today.length + 1));
    if (item) return item;
  }
  const item = store.pick('word', { categories: settings.get('engage_word_categories'), window: 60 });
  if (item) { state.setState('word:today', `${today}|${item.key}`); store.recordPosted('word', item.key, now); }
  return item;
}

const execute = interaction => serve(interaction, 'word', item => render.wordEmbed(item), todaysWord);
module.exports = { data, execute, category, memberFacing, todaysWord };
