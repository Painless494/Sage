// Shared plumbing for the simple "give me one" member commands (/joke, /fact, /word).
// No AI: pick a stored item, show it. Gated and rate-limited by gate.js.
const { MessageFlags } = require('discord.js');
const settings = require('./settings');
const store = require('./contentStore');
const gate = require('./gate');

const EPHEMERAL = MessageFlags.Ephemeral;
const NO_PING = { parse: [] };
const WINDOW = { joke: 40, fact: 40, word: 60 };

/**
 * @param {object} interaction
 * @param {'joke'|'fact'|'word'} feature
 * @param {(item: object) => object} build - turns an item into an embed
 * @param {(feature: string) => object|null} [choose] - optional custom chooser (used by /word)
 */
async function serve(interaction, feature, build, choose) {
  const g = gate.check({ channel: interaction.channel, userId: interaction.user.id, feature, kind: 'public' });
  if (!g.ok) return interaction.reply({ content: g.message, flags: EPHEMERAL });

  const category = interaction.options.getString?.('category');
  const item = choose ? choose(category) : store.pick(feature, {
    categories: category ? [category] : settings.get(`engage_${feature}_categories`), window: WINDOW[feature]
  });
  if (!item) return interaction.reply({ content: 'There is nothing to show yet — an admin can add content with `/engage content add`.', flags: EPHEMERAL });

  gate.touch({ channel: interaction.channel, userId: interaction.user.id, feature, kind: 'public' });
  if (!choose) store.recordPosted(feature, item.key);
  return interaction.reply({ embeds: [build(item)], allowedMentions: NO_PING });
}

module.exports = { serve, EPHEMERAL, NO_PING };
