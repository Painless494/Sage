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
function buildForm(feature, customId, existing = null, prefill = {}) {
  const c = prefill.category ?? existing?.category ?? '';
  const d = { ...(existing?.data || {}), ...(prefill.data || {}) };
  const title = `${existing ? 'Edit' : 'Add'} ${feature}`;
  const m = new ModalBuilder().setCustomId(customId).setTitle(title.slice(0, 45));
  switch (feature) {
    case 'joke':
      return m.addComponents(field('text', 'Joke', PARA, { value: d.text, required: true, max: 500 }), field('category', 'Category', SHORT, { value: c, placeholder: 'tun, diplomacy, economics, military, tech, general…', max: 30 }));
    case 'fact':
      return m.addComponents(
        field('text', 'Fact (must be verifiable)', PARA, { value: d.text, required: true, max: 600 }),
        field('meta', 'Category | Status | As of', SHORT, { value: [c || 'tun', d.status || '', d.as_of || ''].join(' | ').replace(/( \| )+$/, ''), placeholder: 'tun | current | 2026-01   (status: current, event, historical, superseded, proposed)', max: 200 }),
        field('source', 'Source (document, section, version)', SHORT, { value: d.source || d.note, required: true, placeholder: 'Constitution, Art. IV §2, v3.1', max: 200 }));
    case 'word':
      return m.addComponents(
        field('word', 'Word', SHORT, { value: d.word, required: true, max: 60 }),
        field('posPron', 'Part of speech | pronunciation', SHORT, { value: [d.pos, d.pron].filter(Boolean).join(' | '), placeholder: 'noun | day-TAHNT', max: 100 }),
        field('definition', 'Definition', PARA, { value: d.definition, required: true, max: 400 }),
        field('example', 'Example sentence', PARA, { value: d.example, required: true, max: 300 }),
        field('category', 'Category', SHORT, { value: c, placeholder: 'diplomacy, political, administrative, economic, military…', max: 30 }));
    case 'challenge':
      return m.addComponents(
        field('question', 'Question', PARA, { value: d.question, required: true, max: 600 }),
        field('answers', 'Accepted answers (one per line)', PARA, { value: lines(d.answers), placeholder: 'Leave empty if you give choices below', max: 600 }),
        field('explanation', 'Explanation (shown at the reveal)', PARA, { value: d.explanation, max: 600 }),
        field('meta', 'Category | Difficulty', SHORT, { value: [c, d.difficulty].filter(Boolean).join(' | '), placeholder: 'strategy | hard', max: 250 }),
        field('choices', 'Choices (optional, correct one FIRST)', PARA, { value: lines(d.choices), placeholder: 'One per line, 2 to 5. Shown as buttons, shuffled.', max: 800 }));
    case 'trivia':
      return m.addComponents(
        field('question', 'Question', PARA, { value: d.question, required: true, max: 600 }),
        field('answers', 'Answers (one per line), or choices', PARA, { value: d.choices ? `choices:\n${lines(d.choices)}` : lines(d.answers), placeholder: 'For buttons, start with a line "choices:" then the correct option FIRST, then the wrong ones.', max: 800 }),
        field('explanation', 'Explanation (shown at the reveal)', PARA, { value: d.explanation, max: 600 }),
        field('meta', 'Category | Difficulty | Status | As of', SHORT, { value: [c || 'tun', d.difficulty || 'medium', d.status || '', d.as_of || ''].join(' | ').replace(/( \| )+$/, ''), placeholder: 'constitution | medium | current | 2026-01', max: 250 }),
        field('source', 'Source (document, section, version)', SHORT, { value: d.source, required: true, placeholder: 'Constitution, Art. IV §2, v3.1', max: 200 }));
  }
  throw new Error(`No form for ${feature}`);
}

/** Reads a submitted form into the plain object contentStore.validate expects. */
function readForm(feature, fields) {
  const get = id => { try { return fields.getTextInputValue(id) || ''; } catch { return ''; } };
  const parts = text => text.split('|').map(x => x.trim());
  switch (feature) {
    case 'joke': return { text: get('text'), category: get('category') };
    case 'fact': {
      const [cat, status, ...asOf] = parts(get('meta'));
      return { text: get('text'), category: cat || 'tun', status, as_of: asOf.join(' | '), source: get('source') };
    }
    case 'word': {
      const [pos, ...rest] = parts(get('posPron'));
      return { word: get('word'), pos, pron: rest.join('|'), definition: get('definition'), example: get('example'), category: get('category') };
    }
    case 'challenge': {
      const [cat, difficulty] = parts(get('meta'));
      return { question: get('question'), answers: get('answers'), explanation: get('explanation'), category: cat || 'general', difficulty: (difficulty || 'medium').toLowerCase(), choices: get('choices') };
    }
    case 'trivia': {
      const [cat, difficulty, status, ...asOf] = parts(get('meta'));
      const lines = get('answers').split('\n').map(x => x.trim()).filter(Boolean);
      const isChoices = /^choices?:?$/i.test(lines[0] || '');
      return {
        question: get('question'), explanation: get('explanation'), category: cat || 'tun', difficulty: (difficulty || 'medium').toLowerCase(), status: (status || '').toLowerCase(), as_of: asOf.join(' | '),
        source: get('source'), ...(isChoices ? { choices: lines.slice(1) } : { answers: lines })
      };
    }
  }
  return {};
}

module.exports = { buildForm, readForm };
