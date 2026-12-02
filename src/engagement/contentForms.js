// Edit forms (Discord modals) for engagement content. A modal holds at most five fields,
// so a few related values share one line separated by "|". Nothing here talks to an AI.
const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');

const field = (id, label, style, { value = '', required = false, placeholder = '', max = 1000 } = {}) => {
  const t = new TextInputBuilder().setCustomId(id).setLabel(label.slice(0, 45)).setStyle(style).setRequired(required).setMaxLength(max);
  if (placeholder) t.setPlaceholder(placeholder.slice(0, 100));
  if (value) t.setValue(String(value).slice(0, max));
  return new ActionRowBuilder().addComponents(t);
};
const SHORT = TextInputStyle.Short, PARA = TextInputStyle.Paragraph;
const lines = v => (Array.isArray(v) ? v.join('\n') : v || '');

/** Builds the form for a feature, pre-filled from `existing` ({category, data}) when editing. */
function buildForm(feature, customId, existing = null) {
  const c = existing?.category || '', d = existing?.data || {};
  const title = `${existing ? 'Edit' : 'Add'} ${feature}`;
  const m = new ModalBuilder().setCustomId(customId).setTitle(title.slice(0, 45));
  switch (feature) {
    case 'joke':
      return m.addComponents(field('text', 'Joke', PARA, { value: d.text, required: true, max: 500 }), field('category', 'Category', SHORT, { value: c, placeholder: 'diplomacy, economics, military, tech, general…', max: 30 }));
    case 'fact':
      return m.addComponents(field('text', 'Fact (must be verifiable)', PARA, { value: d.text, required: true, max: 600 }), field('category', 'Category', SHORT, { value: c, placeholder: 'history, science, geography…', max: 30 }), field('note', 'Source / note (recommended)', SHORT, { value: d.note, max: 200 }));
    case 'word':
      return m.addComponents(
        field('word', 'Word', SHORT, { value: d.word, required: true, max: 60 }),
        field('posPron', 'Part of speech | pronunciation', SHORT, { value: [d.pos, d.pron].filter(Boolean).join(' | '), placeholder: 'noun | day-TAHNT', max: 100 }),
        field('definition', 'Definition', PARA, { value: d.definition, required: true, max: 400 }),
        field('example', 'Example sentence', PARA, { value: d.example, required: true, max: 300 }),
        field('category', 'Category', SHORT, { value: c, placeholder: 'diplomacy, political, advanced_english…', max: 30 }));
    case 'challenge':
    case 'trivia': {
      const third = feature === 'trivia';
      return m.addComponents(
        field('question', 'Question', PARA, { value: d.question, required: true, max: 600 }),
        field('answers', 'Accepted answers (one per line)', PARA, { value: lines(d.answers), placeholder: 'Leave empty if you give choices below', max: 600 }),
        field('explanation', 'Explanation (shown at the reveal)', PARA, { value: d.explanation, max: 600 }),
        field('meta', third ? 'Category | Difficulty | Context note' : 'Category | Difficulty', SHORT,
          { value: [c, d.difficulty, third ? d.context : ''].filter((x, i) => i < 2 || third).join(' | ').replace(/( \| )+$/, ''), placeholder: third ? 'constitution | medium | As of the current constitution' : 'logic | hard', max: 250 }),
        field('choices', 'Choices (optional, correct one FIRST)', PARA, { value: lines(d.choices), placeholder: 'One per line, 2 to 5. Shown as buttons, shuffled.', max: 800 }));
    }
  }
  throw new Error(`No form for ${feature}`);
}

/** Reads a submitted form into the plain object contentStore.validate expects. */
function readForm(feature, fields) {
  const get = id => { try { return fields.getTextInputValue(id) || ''; } catch { return ''; } };
  switch (feature) {
    case 'joke': return { text: get('text'), category: get('category') };
    case 'fact': return { text: get('text'), category: get('category'), note: get('note') };
    case 'word': {
      const [pos, ...rest] = get('posPron').split('|').map(s => s.trim());
      return { word: get('word'), pos, pron: rest.join('|'), definition: get('definition'), example: get('example'), category: get('category') };
    }
    case 'challenge':
    case 'trivia': {
      const [cat, difficulty, ...context] = get('meta').split('|').map(s => s.trim());
      return { question: get('question'), answers: get('answers'), explanation: get('explanation'), category: cat || 'general', difficulty: (difficulty || 'medium').toLowerCase(), context: context.join(' | '), choices: get('choices') };
    }
  }
  return {};
}

module.exports = { buildForm, readForm };
