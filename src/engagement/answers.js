// ============================================================
// Answer checking — plain string/number logic, no AI.
// Forgiving about capitalisation, accents, punctuation, a leading "the/a/an", number
// words ("twelve" = 12) and thousands separators; optionally tolerates a single typo in
// longer words. Strict enough that guesses don't pass: a wrong number never matches.
// ============================================================
const NUMBER_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100
};

function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1') // 1,440 -> 1440
    .replace(/&/g, ' and ')
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9./\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(the|a|an) /, '');
}

/** Parses "1,440", "1440", "12", "twelve", "1/2", "0.5", "-3" into a number; null if it isn't one. */
function toNumber(norm) {
  const s = norm.replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  const frac = /^(-?\d+)\s*\/\s*(\d+)$/.exec(s);
  if (frac && Number(frac[2]) !== 0) return Number(frac[1]) / Number(frac[2]);
  if (s in NUMBER_WORDS) return NUMBER_WORDS[s];
  const tens = /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -](one|two|three|four|five|six|seven|eight|nine)$/.exec(s);
  if (tens) return NUMBER_WORDS[tens[1]] + NUMBER_WORDS[tens[2]];
  return null;
}

function editDistanceAtMost1(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * @param {string} input - what the member typed
 * @param {string[]} accepted - the accepted answers (any one is enough)
 * @param {{typoTolerance?: boolean}} [opts]
 */
function matches(input, accepted, { typoTolerance = true } = {}) {
  const given = normalize(input);
  if (!given) return false;
  const givenNum = toNumber(given);
  for (const raw of accepted) {
    const want = normalize(raw);
    if (!want) continue;
    if (given === want) return true;
    const wantNum = toNumber(want);
    if (wantNum !== null || givenNum !== null) {
      if (wantNum !== null && givenNum !== null && Math.abs(wantNum - givenNum) < 1e-9) return true;
      continue; // numeric answers never get fuzzy matching
    }
    if (typoTolerance && want.length >= 7 && editDistanceAtMost1(given, want)) return true;
  }
  return false;
}

module.exports = { normalize, toNumber, matches };
