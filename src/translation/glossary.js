// ============================================================
// TUN / Politics & War terminology the translator must respect.
// Edit freely — this list is sent with every translation request, so each entry
// costs a few tokens: keep it to terms that machine translation actually gets
// wrong. Format: [term, short meaning]. Acronyms are kept exactly as written;
// the meaning is only there so the model understands context.
// Please check the meanings below match how TUN actually uses them.
// ============================================================
const ACRONYMS = [
  ['UNGA', 'General Assembly'],
  ['UNSC', 'Security Council'],
  ['SG', 'Secretary-General'],
  ['MILCOM', 'Military Command'],
  ['FA', 'Foreign Affairs'],
  ['IA', 'Internal Affairs'],
  ['MDP', 'Mutual Defense Pact'],
  ['ODP', 'Optional Defense Pact'],
  ['MMR', 'Military Maintenance Requirements']
];

// Official/game terms: translate by meaning, keep the English term in parentheses on first use.
const OFFICIAL_TERMS = ['Protectorate', 'Military Maintenance Requirements', 'city build'];

// Common in-game words players say in English even in other languages: leave as is.
const KEEP_AS_IS = ['beige', 'raid', 'warchest', 'infra', 'MAPs'];

function promptFragment() {
  return [
    `Keep acronyms exactly as written (never translate or expand them): ${ACRONYMS.map(([a, m]) => `${a} = ${m}`).join('; ')}.`,
    `Official titles/terms (${OFFICIAL_TERMS.join(', ')}): translate the meaning and add the English term in parentheses on first use.`,
    `Leave these game words in English: ${KEEP_AS_IS.join(', ')}.`
  ].join('\n');
}

module.exports = { ACRONYMS, OFFICIAL_TERMS, KEEP_AS_IS, promptFragment };
