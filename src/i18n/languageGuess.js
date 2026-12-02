// ============================================================
// Offline language guess (zero API cost)
// Used to decide whether a question probably isn't English, so UNAI can run its
// classifier (which supplies an English search rewrite) even in "tagged" mode.
// Deliberately simple: script detection (Cyrillic, Arabic, CJK, ...) plus
// stop-word hits for the Latin-script languages members use most. It only ever
// answers "probably not English: <code>" or null (English or unsure), and a wrong
// guess costs at most one extra classifier call — it never changes what UNAI says.
// ============================================================
const STOP = {
  en: 'the is are what how do does can i you we our of to and in for with that this it my your about when where who why which should will would'.split(' '),
  de: 'der die das und ist nicht ein eine wie was wer wo wann warum ich wir sie ihr mit für von zu den dem auf im ist sind kann können muss wird gibt über welche welcher unsere allianz'.split(' '),
  fr: 'le la les des une est pas que qui quoi comment pourquoi quand où je nous vous ils pour avec dans sur sont peut être faire quel quelle quels notre votre entre du au aux'.split(' '),
  es: 'el la los las una es no que qué quién cómo cuándo dónde por para con en de del al se puede son hay cuál cuáles nuestra nuestro mi tu su como cuando donde quien cual'.split(' '),
  pt: 'o a os as um uma é não que quem como quando onde porque para com em de do da dos das no na pode são há qual quais nosso nossa meu seu você vocês'.split(' '),
  it: 'il lo la gli le un una è non che chi come quando dove perché per con in di del della sono può quale nostro nostra mio tuo'.split(' '),
  nl: 'de het een is niet wat hoe wie waar wanneer waarom ik wij jullie met voor van naar op zijn kan welke ons onze'.split(' ')
};
const SETS = Object.fromEntries(Object.entries(STOP).map(([k, v]) => [k, new Set(v)]));

// Non-Latin scripts: a clear majority of letters in one script is decisive.
const SCRIPTS = [
  ['ru', /[\u0400-\u04FF]/g], ['ar', /[\u0600-\u06FF]/g], ['zh-Hans', /[\u4E00-\u9FFF]/g], ['ja', /[\u3040-\u30FF]/g],
  ['ko', /[\uAC00-\uD7AF]/g], ['el', /[\u0370-\u03FF]/g], ['he', /[\u0590-\u05FF]/g], ['hi', /[\u0900-\u097F]/g], ['th', /[\u0E00-\u0E7F]/g]
];

const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** @returns {string|null} a language code when the text is probably NOT English, else null */
function guessNonEnglish(text) {
  const clean = String(text || '').replace(/<[^>]+>/g, ' ').replace(/https?:\/\/\S+/g, ' ');
  const letters = (clean.match(/\p{L}/gu) || []).length;
  if (letters < 3) return null;

  for (const [code, re] of SCRIPTS) {
    const hits = (clean.match(re) || []).length;
    if (hits / letters > 0.4) return code;
  }

  const words = fold(clean).split(/[^\p{L}]+/u).filter(Boolean);
  if (words.length < 2) return null;
  const score = {};
  for (const [code, set] of Object.entries(SETS)) {
    // Compare accent-folded words so "qué" and "que" both count.
    score[code] = words.filter(w => set.has(w) || set.has(fold(w))).length;
  }
  let best = null;
  for (const code of Object.keys(score)) {
    if (code === 'en') continue;
    if (!best || score[code] > score[best]) best = code;
  }
  // Needs real evidence: at least 2 hits and clearly more than English.
  if (best && score[best] >= 2 && score[best] > score.en) return best;
  // Accented Latin letters with zero English evidence is a strong hint too.
  if (best && score[best] >= 1 && score.en === 0 && /[àâäçèéêëîïôöùûüÿñáíóúãõß]/i.test(clean)) return best;
  return null;
}

/**
 * True only when we are SURE the text is written in `code`, using the same offline stop-word method
 * (no API call). Used to skip pointless translation requests ("translate this German text into German").
 * Deliberately conservative: needs at least 6 words, Latin script only, a clear lead over every other
 * language and a healthy share of stop words — otherwise it says false and the AI decides as usual.
 * Only covers languages with stop-word lists (en, de, fr, es, pt, it, nl); never non-Latin scripts,
 * which are too ambiguous (Cyrillic covers several languages, Arabic script covers several, etc.).
 */
function confidentlyIs(text, code) {
  if (!SETS[code]) return false;
  const clean = String(text || '').replace(/<[^>]+>/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/`[^`]*`/g, ' ');
  if ([...clean].some(ch => /\p{L}/u.test(ch) && !/\p{Script=Latin}/u.test(ch))) return false;
  const words = fold(clean).split(/[^\p{L}]+/u).filter(Boolean);
  if (words.length < 6) return false;
  const score = {};
  for (const [lang, set] of Object.entries(SETS)) score[lang] = words.filter(w => set.has(w)).length;
  const mine = score[code];
  const rival = Math.max(...Object.entries(score).filter(([l]) => l !== code).map(([, v]) => v));
  return mine >= 4 && mine >= 2 * rival && mine / words.length >= 0.3;
}

module.exports = { guessNonEnglish, confidentlyIs };
