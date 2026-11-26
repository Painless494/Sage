// ============================================================
// Greeting Detector
// Fast, deterministic (zero-API-cost) detection of a pure greeting
// directed at the bot via @mention — "hello", "hi", "good morning",
// etc. with nothing else attached. Deliberately narrow: any message
// that pairs a greeting with actual substance ("hey, what's our tax
// rate?") is NOT treated as a pure greeting and flows through the
// normal pipeline instead, since that's a real question that deserves
// a real answer, not a canned one.
//
// Also recognizes common greetings in other languages and reports
// which language, so the reply can match it for free.
// ============================================================
const GREETING_PATTERNS = {
  en: [
    /^h(?:ello+|i+|ey+|owdy)$/,
    /^h(?:ello|i|ey|owdy)\s+(?:there|sage)$/,
    /^good\s?(?:morning|afternoon|evening|day)$/,
    /^(?:yo|sup|greetings|hiya|heya)$/,
    /^what'?s\s?up$/
  ],
  es: [/^(?:hola|buenas|buenos d[ií]as|buenas (?:tardes|noches))$/],
  fr: [/^(?:bonjour|bonsoir|salut|coucou)$/],
  de: [/^(?:hallo+|guten (?:morgen|tag|abend)|servus|moin|gr(?:ü|ue)ß gott|hi zusammen)$/],
  pt: [/^(?:ol[aá]|oi|bom dia|boa (?:tarde|noite))$/],
  it: [/^(?:ciao|buongiorno|buonasera|salve)$/],
  ru: [/^(?:привет|здравствуйте|добрый (?:день|вечер)|доброе утро)$/],
  tr: [/^(?:merhaba|selam|g[üu]nayd[ıi]n)$/],
  nl: [/^(?:hoi|goedemorgen|goedemiddag|goedenavond)$/],
  pl: [/^(?:cze[śs][ćc]|dzie[ńn] dobry)$/],
  ar: [/^(?:مرحبا|مرحباً|أهلا|اهلا|أهلاً|السلام عليكم|سلام|صباح الخير|مساء الخير)$/]
};

function stripMentions(content) {
  return content.replace(/<@!?\d+>/g, ' ').trim();
}

function normalize(text) {
  return text
    .toLowerCase()
    .replace(/[!.,?~]+$/g, '') // trailing punctuation
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * @returns {{isGreeting: boolean, language: string|null}} language is the
 *   greeting's language code (e.g. "de"), or null if not a greeting.
 */
function detectGreeting(rawContent) {
  const stripped = stripMentions(rawContent);
  if (!stripped || stripped.length > 30) return { isGreeting: false, language: null }; // real questions run longer than a greeting
  const normalized = normalize(stripped);
  for (const [language, patterns] of Object.entries(GREETING_PATTERNS)) {
    if (patterns.some(p => p.test(normalized))) return { isGreeting: true, language };
  }
  return { isGreeting: false, language: null };
}

/** True only for a short, pure greeting with no other substance attached. */
function isPureGreeting(rawContent) {
  return detectGreeting(rawContent).isGreeting;
}

const GREETING_RESPONSES = {
  professional: 'Hello. How can I help you?',
  friendly: 'Hey there! 👋 How can I help you today?',
  mentor: "Hello! I'm happy to help — what would you like to know?"
};

function greetingResponse(personality) {
  return GREETING_RESPONSES[personality] || GREETING_RESPONSES.professional;
}

module.exports = { isPureGreeting, detectGreeting, greetingResponse };
