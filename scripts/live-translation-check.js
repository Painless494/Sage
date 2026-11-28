// ============================================================
// Live translation-quality check against YOUR Gemini key (free tier).
//   npm run test:live
// Sends a small fixed set of sentences containing TUN / Politics & War terminology
// (UNGA, UNSC, SG, MILCOM, FA, IA, MDP, ODP, Protectorate, Military Maintenance
// Requirements, city builds) through the same translate() the bot uses, and checks
// that acronyms and protected terms come back intact. It stops at the first quota
// error and never calls anything but Gemini. Uses ~22 requests of the day's quota (16 reading,
// 6 writing). The writing cases also check that the formal/diplomatic tone is honoured only by
// eye — read those outputs yourself.
// Read the printed translations yourself too — the automatic checks only cover
// terminology preservation, not overall fluency.
// ============================================================
require('dotenv').config();
process.env.DATABASE_PATH = process.env.DATABASE_PATH || ':memory:'; // don't touch the real database

if (!process.env.GEMINI_API_KEY) { console.error('GEMINI_API_KEY is not set.'); process.exit(1); }

const service = require('../src/translation/translationService');

// [target language code, source text, terms that must survive unchanged]
const CASES = [
  ['en', 'Die UNGA stimmt morgen über den neuen MDP mit unserem Protektorat ab; der SG leitet die Sitzung.', ['UNGA', 'MDP']],
  ['en', 'Le UNSC doit approuver l\'ODP avant que MILCOM n\'ajuste les exigences militaires de maintenance.', ['UNSC', 'ODP', 'MILCOM']],
  ['en', 'FA necesita hablar con IA sobre el protectorado antes de que el SG firme el MDP.', ['FA', 'IA', 'SG', 'MDP']],
  ['en', 'O MILCOM vai rever os requisitos de manutenção militar; quem estiver abaixo do MMR fica em beige mais tempo.', ['MILCOM', 'MMR', 'beige']],
  ['en', 'يجب على الأعضاء الالتزام بـ MMR قبل أن يصوت UNGA على ODP الجديد.', ['MMR', 'UNGA', 'ODP']],
  ['en', 'Meine City-Builds brauchen mehr Infra, bevor ich raiden kann; der Warchest ist fast leer.', ['raid', 'warchest']],
  ['de', 'The UNGA will vote on the new MDP tomorrow; the SG will chair the session.', ['UNGA', 'MDP', 'SG']],
  ['fr', 'MILCOM will review the Military Maintenance Requirements; members below MMR stay beige longer.', ['MILCOM', 'MMR', 'beige']],
  ['es', 'FA must speak with IA about the Protectorate before the UNSC approves the ODP.', ['FA', 'IA', 'UNSC', 'ODP']],
  ['pt', 'Please post your city build in the thread; the SG will check it against the MMR.', ['SG', 'MMR']],
  ['ar', 'The UNGA and UNSC both ratified the MDP; the Protectorate keeps its ODP.', ['UNGA', 'UNSC', 'MDP', 'ODP']]
];

// Writing (outgoing): [target, tone, English draft, optional context, terms that must survive]
const WRITE_CASES = [
  ['de', 'formal', 'Dear Secretary-General, the UNSC would like to propose an MDP with your alliance. Please let FA know whether you accept.', '', ['UNSC', 'MDP', 'FA']],
  ['fr', 'formal', 'We kindly ask your Foreign Affairs team to review the ODP before the UNGA vote.', '', ['ODP', 'UNGA']],
  ['es', 'friendly', 'Hey! MILCOM says you are below the Military Maintenance Requirements, can you fix your city build today?', '', ['MILCOM']],
  ['pt', 'keep', 'Thanks for the protectorate offer, we will answer after the SG reviews it.', 'Podemos oferecer proteção à sua aliança?', ['SG']],
  ['de', 'keep', 'lol ok sounds good, send me the MMR numbers and I will raid with you', 'Hast du Zeit für einen Raid heute Abend?', ['MMR', 'raid']],
  ['ar', 'formal', 'The UNGA and UNSC both ratified the MDP; we thank IA for their work.', '', ['UNGA', 'UNSC', 'MDP', 'IA']]
];

(async () => {
  let ok = 0, warned = 0;
  for (const [target, text, terms] of CASES) {
    try {
      const r = await service.translate(text, target);
      const missing = terms.filter(t => !new RegExp(`(^|[^\\p{L}])${t}([^\\p{L}]|$)`, 'iu').test(r.translation));
      console.log(`\n[${target}] detected: ${r.sourceLanguage}\n  in : ${text}\n  out: ${r.translation.replace(/\n/g, ' ⏎ ')}`);
      if (missing.length) { warned++; console.log(`  ⚠ terms not found unchanged: ${missing.join(', ')}`); } else { ok++; console.log('  ✓ terminology preserved'); }
    } catch (err) {
      console.error(`\nStopped: ${err.message}`);
      if (err.isQuota) console.error('Free quota reached — nothing further was attempted. Try again after the reset.');
      process.exit(2);
    }
  }
  console.log('\n===== Writing (outgoing) =====');
  for (const [target, tone, draft, context, terms] of WRITE_CASES) {
    try {
      const out = await service.translateOutgoing({ draft, targetCode: target, tone, context });
      const missing = terms.filter(t => !new RegExp(`(^|[^\\p{L}])${t}([^\\p{L}]|$)`, 'iu').test(out));
      console.log(`\n[${target} · ${tone}]${context ? ` (replying to: ${context})` : ''}\n  in : ${draft}\n  out: ${out.replace(/\n/g, ' ⏎ ')}`);
      if (missing.length) { warned++; console.log(`  ⚠ terms not found unchanged: ${missing.join(', ')}`); } else { ok++; console.log('  ✓ terminology preserved'); }
    } catch (err) {
      console.error(`\nStopped: ${err.message}`);
      if (err.isQuota) console.error('Free quota reached — nothing further was attempted. Try again after the reset.');
      process.exit(2);
    }
  }
  console.log(`\n${ok} of ${CASES.length + WRITE_CASES.length} passed the terminology check${warned ? `, ${warned} need a look` : ''}.`);
})();
