// Run with: npm run test:engagement  (in-memory database; no network, no API keys, no AI)
if (process.env.UNAI_TEST_SHIM) require(process.env.UNAI_TEST_SHIM);
process.env.DATABASE_PATH = ':memory:';
delete process.env.GEMINI_API_KEY; // the engagement module must work with NO AI configured at all
process.chdir(require('path').join(__dirname, '..'));
const assert = require('assert');
const path = require('path').join(__dirname, '..', 'src') + '/';
let passed = 0;
const t = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ', name); } catch (e) { console.log('  FAIL', name, '\n      ', e.stack.split('\n').slice(0, 4).join('\n       ')); process.exitCode = 1; } };

const db = require(path + 'config/db');
const G1 = '111111111111111111', G2 = '222222222222222222';
db.enterGuild(G1);
const config = require(path + 'config/configManager');
const settings = require(path + 'engagement/settings');
const tz = require(path + 'engagement/tz');
const answers = require(path + 'engagement/answers');
const store = require(path + 'engagement/contentStore');
const jsUpload = require(path + 'engagement/jsUpload');
const literal = require(path + 'engagement/literalParser');
const state = require(path + 'engagement/state');
const play = require(path + 'engagement/play');
const scheduler = require(path + 'engagement/scheduler');
const gate = require(path + 'engagement/gate');
const interactions = require(path + 'engagement/interactions');
const render = require(path + 'engagement/render');
const cmds = Object.fromEntries(['joke', 'fact', 'word', 'trivia', 'brain', 'leaderboard', 'engage'].map(n => [n, require(path + `commands/${n}Command`)]));

const H = 3600 * 1000, MIN = 60 * 1000;
const T0 = Date.parse('2026-12-01T10:00:00Z'); // a Tuesday, 10:00 UTC
const resetGuild = () => {
  for (const tbl of ['engage_content', 'engage_builtin_state', 'engage_history', 'engage_events', 'engage_answers', 'engage_scores', 'engage_state', 'engage_monthly_winners']) db.prepare(`DELETE FROM ${tbl}`).run();
  db.prepare("DELETE FROM config WHERE key LIKE 'engage_%'").run(); db.prepare("DELETE FROM sqlite_sequence WHERE name LIKE 'engage_%'").run(); gate.reset();
};
const set = (k, v) => { const r = settings.set(k, String(v)); assert.ok(r.ok, `${k}=${v}: ${r.error}`); };
const seq = (...vals) => { let i = 0; return () => vals[i++ % vals.length]; };

// ---- fakes ----
let msgCounter = 0;
const mkChannel = (id = '500100000000000000', { canSend = true, parentId = null, failSend = false } = {}) => {
  const ch = { id, parentId, sent: [], map: new Map(), isTextBased: () => true, permissionsFor: () => ({ has: () => canSend }) };
  ch.send = async p => {
    if (failSend) throw new Error('Missing Access');
    const m = { id: `m${++msgCounter}`, edits: [], replies: [], edit: async e => { m.edits.push(e); }, reply: async r => { m.replies.push(r); } };
    ch.sent.push({ ...p, msg: m }); ch.map.set(m.id, m); return m;
  };
  ch.messages = { fetch: async mid => ch.map.get(mid) || null };
  return ch;
};
const mkGuild = (channels, id = G1) => ({ id, channels: { fetch: async cid => channels[cid] || null }, members: { me: {} } });

const mkInteraction = ({ userId = 'u1', channel = mkChannel('700100000000000000'), opts = {}, admin = false, guild, group = null, sub = null, modal = {} } = {}) => {
  const i = { user: { id: userId, bot: false }, channel, channelId: channel.id, guildId: G1, guild, replies: [], edits: [], updates: [], modals: [], deferred: false, replied: false,
    member: { permissions: { has: () => admin }, roles: { cache: new Map() } },
    options: { getString: n => opts[n] ?? null, getInteger: n => opts[n] ?? null, getBoolean: n => opts[n] ?? null, getChannel: n => opts[n] ?? null, getUser: n => opts[n] ?? null,
      getAttachment: n => opts[n] ?? null, getSubcommand: () => sub, getSubcommandGroup: () => group },
    reply: async p => { i.replies.push(p); i.replied = true; return { createMessageComponentCollector: () => i.collector }; },
    deferReply: async () => { i.deferred = true; }, editReply: async p => { i.edits.push(p); },
    update: async p => { i.updates.push(p); }, showModal: async m => { i.modals.push(m); },
    awaitModalSubmit: async () => { const s = { fields: { getTextInputValue: id => modal[id] ?? '' }, replies: [], reply: async p => { s.replies.push(p); } }; i.submitted = s; return s; },
    isButton: () => false, isModalSubmit: () => false };
  return i;
};
const text = i => (i.replies.at(-1)?.content ?? '') + (i.edits.at(-1)?.content ?? '');
const lastEmbed = i => (i.replies.at(-1) || i.edits.at(-1)).embeds[0].d;

(async () => {

console.log('Zero AI');
await t('the whole module loads and runs with no AI modules, no API key and no provider', () => {
  const loaded = Object.keys(require.cache).filter(k => /providerManager|freeAi|translationService|freeQuota|[\\/]ai[\\/]providers|translateFlow|decisionEngine|answerEngine/.test(k));
  assert.deepStrictEqual(loaded, [], 'AI-related modules must not be loaded by the engagement module: ' + loaded.join(', '));
  assert.strictEqual(process.env.GEMINI_API_KEY, undefined);
});
await t('no engagement source file mentions an AI provider or the translation pipeline', () => {
  const fs = require('fs'), p = require('path'); const files = [];
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => (e.isDirectory() ? walk(p.join(d, e.name)) : files.push(p.join(d, e.name))));
  walk(path + 'engagement'); ['joke', 'fact', 'word', 'trivia', 'brain', 'leaderboard', 'engage'].forEach(n => files.push(path + `commands/${n}Command.js`));
  for (const f of files) { const src = fs.readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''); assert.ok(!/providerManager|freeAi|translationService|require\([^)]*\/ai\/|@google\/genai|openai|anthropic|\.chat\(/i.test(src), f); }
});

console.log('Built-in content');
await t('every built-in item is valid; ids are unique; sizes are sizeable', () => {
  const keys = new Set();
  for (const f of store.FEATURES) for (const it of store.BUILTIN[f]) {
    const v = store.validate(f, { status: 'current', ...it.data, category: it.category }); assert.ok(v.ok, `${it.key}: ${v.error}`); assert.ok(!keys.has(it.key)); keys.add(it.key);
    assert.ok(store.CATEGORIES[f].includes(it.category), `${it.key} category ${it.category}`);
  }
  assert.ok(store.BUILTIN.joke.length >= 60 && store.BUILTIN.challenge.length >= 60 && store.BUILTIN.fact.length >= 50 && store.BUILTIN.word.length >= 40);
});
await t('no duplicate jokes, questions, facts or words; every category is represented', () => {
  for (const [f, get] of [['joke', d => d.text], ['challenge', d => d.question], ['fact', d => d.text], ['word', d => d.word]]) {
    const seen = new Set(); for (const it of store.BUILTIN[f]) { const k = get(it.data).toLowerCase(); assert.ok(!seen.has(k), `${f} duplicate: ${k}`); seen.add(k); }
  }
  const ownOnly = ['tun', 'constitution', 'institutions', 'treaties', 'military_standards', 'economy', 'policy']; // categories reserved for the server's own, document-based facts
  for (const f of ['joke', 'fact', 'word']) for (const c of store.CATEGORIES[f].filter(c => f !== 'fact' || !ownOnly.includes(c))) assert.ok(store.BUILTIN[f].some(i => i.category === c), `${f}/${c} has no items`);
  for (const c of ['logic', 'riddle', 'math', 'lateral', 'history', 'geography', 'science', 'strategy', 'general'].filter(c => c !== 'general')) assert.ok(store.BUILTIN.challenge.some(i => i.category === c), c);
});
await t('challenge answers are self-consistent: typed answers match themselves; choices are 2-5 distinct; explanations exist; difficulty valid', () => {
  for (const c of store.BUILTIN.challenge) {
    const d = c.data; assert.ok(d.explanation && d.explanation.length > 10, c.key); assert.ok(['easy', 'medium', 'hard'].includes(d.difficulty), c.key);
    if (d.choices) assert.ok(d.choices.length >= 2 && d.choices.length <= 5, c.key);
    else for (const a of d.answers) assert.ok(answers.matches(a, d.answers), `${c.key}: "${a}"`);
  }
});
await t('built-in math answers are numerically correct (independent re-computation)', () => {
  const q = text => store.BUILTIN.challenge.find(c => c.data.question.startsWith(text)).data.answers;
  assert.ok(answers.matches(String(0.15 * 240), q('What is 15% of 240'))); assert.ok(answers.matches(String(24 * 60), q('How many minutes are there in one day')));
  assert.ok(answers.matches(String((100 * 101) / 2), q('What is the sum of all whole numbers from 1 to 100'))); assert.ok(answers.matches(String(7 * 8 + 6 / 2), q('What is 7 × 8')));
  assert.ok(answers.matches(String(2 ** 10), q('What is 2 to the power of 10'))); assert.ok(answers.matches('21', q('What comes next: 1, 1, 2')));
  const isPrime = n => { for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return n > 1; };
  let p = 51; while (!isPrime(p)) p++; assert.ok(answers.matches(String(p), q('What is the smallest prime number greater than 50')));
  assert.ok(answers.matches('42', q('What comes next in the sequence: 2, 6, 12')));
  let stones = 21, take = 1; assert.strictEqual((stones - take) % 4, 0); assert.ok(answers.matches('1', q('There are 21 stones')));
});
await t('no TUN or Politics & War claims are built in: those must come from the server\'s own admins', () => {
  assert.strictEqual(store.BUILTIN.trivia.length, 0); assert.ok(!store.BUILTIN.challenge.some(c => c.category === 'pnw'));
  const all = JSON.stringify([store.BUILTIN.joke, store.BUILTIN.fact, store.BUILTIN.word]);
  assert.ok(!/\bTUN\b|Union of Nations/.test(all));
});

console.log('Answer checking, time and settings');
await t('answers: forgiving about case, accents, articles, punctuation, number words and separators; strict about wrong numbers', () => {
  const m = answers.matches;
  assert.ok(m('THE Piano!', ['piano'])); assert.ok(m('  brasilia ', ['Brasília'])); assert.ok(m('1,440', ['1440'])); assert.ok(m('twelve', ['12'])); assert.ok(m('twenty-one', ['21']));
  assert.ok(m('1/2', ['0.5'])); assert.ok(m('The Peace of Westphalia', ['peace of westphalia'])); assert.ok(m('George  Washington', ['george washington']));
  assert.ok(!m('41', ['42'])); assert.ok(!m('420', ['42'])); assert.ok(!m('', ['piano'])); assert.ok(!m('pian', ['piano'])); assert.ok(!m('ottawa', ['canberra']));
});
await t('answers: one typo is tolerated only in longer words, never in numbers, and can be switched off', () => {
  assert.ok(answers.matches('Canbera', ['Canberra'])); assert.ok(answers.matches('Westphalia', ['Westphalia']));
  assert.ok(!answers.matches('Rome', ['Romeo'])); assert.ok(!answers.matches('chad', ['chard'])); assert.ok(!answers.matches('5', ['6']));
  assert.ok(!answers.matches('Canbera', ['Canberra'], { typoTolerance: false }));
});
await t('time: day/week/month keys follow the server timezone; DST-safe daily times; quiet hours cross midnight', () => {
  assert.strictEqual(tz.dayKey(new Date('2026-12-01T23:30:00Z'), 'Asia/Tokyo'), '2026-12-02'); assert.strictEqual(tz.dayKey(new Date('2026-12-01T23:30:00Z'), 'America/Los_Angeles'), '2026-12-01');
  assert.strictEqual(tz.weekKey(new Date('2026-12-31T12:00:00Z'), 'UTC'), '2026-W53'); assert.strictEqual(tz.weekKey(new Date('2027-01-04T12:00:00Z'), 'UTC'), '2027-W01'); assert.strictEqual(tz.monthKey(new Date('2026-12-01T00:30:00Z'), 'America/New_York'), '2026-11');
  assert.strictEqual(new Date(tz.nextDailyOccurrence(Date.parse('2026-03-07T20:00:00Z'), '09:00', 'America/New_York')).toISOString(), '2026-03-08T13:00:00.000Z', 'spring-forward day: 09:00 is 13:00Z, not 14:00Z');
  assert.ok(tz.isQuiet(new Date('2026-12-01T23:30:00Z'), 'UTC', '23:00', '07:00') && tz.isQuiet(new Date('2026-12-01T03:00:00Z'), 'UTC', '23:00', '07:00') && !tz.isQuiet(new Date('2026-12-01T07:00:00Z'), 'UTC', '23:00', '07:00') && !tz.isQuiet(new Date('2026-12-01T12:00:00Z'), 'UTC', '23:00', '07:00'));
  assert.strictEqual(new Date(tz.endOfQuiet(Date.parse('2026-12-01T23:30:00Z'), 'UTC', '23:00', '07:00')).toISOString(), '2026-12-02T07:00:00.000Z');
  assert.strictEqual(tz.previousMonthKey(new Date('2027-01-02T12:00:00Z'), 'UTC'), '2026-12'); assert.strictEqual(tz.parseHHMM('24:00'), null);
});
await t('settings: everything is OFF by default; values are validated; schedule changes say what to reset', () => {
  resetGuild();
  for (const f of settings.FEATURES) assert.strictEqual(settings.get(`engage_${f}_enabled`), false);
  assert.strictEqual(settings.get('engage_enabled'), false); assert.strictEqual(settings.get('engage_paused'), false);
  assert.deepStrictEqual(settings.set('engage_max_posts_per_day', '0'), { ok: false, error: 'Use a number from 1 to 24.' }); assert.ok(!settings.set('engage_max_posts_per_day', 'abc').ok);
  assert.ok(!settings.set('engage_timezone', 'Mars/Olympus').ok); assert.ok(!settings.set('engage_word_time', '25:00').ok); assert.ok(!settings.set('engage_enabled', 'maybe').ok); assert.ok(!settings.set('nonsense', '1').ok);
  assert.strictEqual(settings.set('engage_word_time', '9:05').value, '09:05'); assert.strictEqual(settings.set('engage_challenge_time', '18:30').resets, 'challenge');
  assert.deepStrictEqual(settings.get('engage_joke_categories'), []); settings.set('engage_joke_categories', 'Diplomacy, Tech'); assert.deepStrictEqual(settings.get('engage_joke_categories'), ['diplomacy', 'tech']);
});

console.log('Content library');
await t('pick avoids recent items until the pool is exhausted, honours categories, falls back sensibly', () => {
  resetGuild(); const n = store.pool('fact').length; const seen = [];
  for (let i = 0; i < n; i++) { const it = store.pick('fact', { window: n }); seen.push(it.key); store.recordPosted('fact', it.key, T0 + i); }
  assert.strictEqual(new Set(seen).size, n, 'every fact is used once before any repeats');
  const again = store.pick('fact', { window: n }); assert.ok(again);
  for (let i = 0; i < 25; i++) assert.strictEqual(store.pick('joke', { categories: ['diplomacy'] }).category, 'diplomacy');
  assert.ok(store.pick('joke', { categories: ['no_such_category'] }), 'a category filter that matches nothing falls back to everything');
  assert.strictEqual(store.pick('trivia'), null, 'empty pool -> null, never an invented question');
  const j1 = store.pick('joke', { rng: () => 0 }); store.recordPosted('joke', j1.key); assert.notStrictEqual(store.pick('joke', { rng: () => 0, window: 5 }).key, j1.key);
});
await t('custom content: add / edit / switch / remove for every feature, with strict validation', () => {
  resetGuild();
  const ok = (f, x) => { const r = store.addCustom(f, x, 'admin'); assert.ok(r.ok, JSON.stringify(r)); return r.key; };
  const jk = ok('joke', { text: 'A test joke about quorums.', category: 'Diplomacy' });
  ok('fact', { text: 'A verified test fact about something.', category: 'history', source: 'Test document §1', status: 'event' });
  ok('word', { word: 'quorum', pos: 'noun', definition: 'A minimum number present.', example: 'We had a quorum.', category: 'political' });
  const tk = ok('trivia', { question: 'Which institution handles X?', answers: 'The Assembly\nAssembly', explanation: 'Because.', difficulty: 'easy', category: 'institutions', context: 'As of the current constitution', source: 'Constitution Art. 2', status: 'current' });
  const ck = ok('challenge', { question: 'Pick the right one?', choices: 'Right\nWrong\nAlso wrong', difficulty: 'medium', category: 'logic' });
  assert.strictEqual(store.pool('trivia').length, 1); assert.strictEqual(store.getByKey(tk).data.context, 'As of the current constitution');
  for (const bad of [{ feature: 'joke', x: { text: 'x' } }, { feature: 'trivia', x: { question: 'A long enough question?' } }, { feature: 'trivia', x: { question: 'A long enough question?', choices: 'only one' } },
    { feature: 'trivia', x: { question: 'A long enough question?', choices: 'a\nA' } }, { feature: 'challenge', x: { question: 'A long enough question?', answers: 'x', difficulty: 'impossible' } },
    { feature: 'joke', x: { text: 'A fine joke here.', category: 'Bad Cat!' } }, { feature: 'fact', x: { text: 'A long enough verifiable fact.', status: 'current' } }, { feature: 'fact', x: { text: 'A long enough verifiable fact.', source: 'Doc §1' } }, { feature: 'fact', x: { text: 'A long enough verifiable fact.', source: 'Doc §1', status: 'rumoured' } }, { feature: 'trivia', x: { question: 'A long enough question?', answers: 'a', status: 'current' } }, { feature: 'word', x: { word: 'a', definition: 'b' } }, { feature: 'nope', x: {} }])
    assert.ok(!store.addCustom(bad.feature, bad.x, 'a').ok, JSON.stringify(bad));
  assert.ok(store.updateCustom(Number(jk.slice(2)), { text: 'An edited joke text here.', category: 'tech' }).ok); assert.strictEqual(store.getByKey(jk).category, 'tech');
  assert.ok(store.setEnabled(jk, false)); assert.ok(!store.pool('joke').some(i => i.key === jk));
  const b = store.BUILTIN.joke[0].key; assert.ok(store.setEnabled(b, false)); assert.ok(!store.pool('joke').some(i => i.key === b)); assert.ok(store.setEnabled(b, true)); assert.ok(store.pool('joke').some(i => i.key === b));
  assert.ok(!store.setEnabled('b:joke:zzz', false)); assert.ok(store.removeCustom(Number(ck.slice(2)))); assert.ok(!store.removeCustom(9999));
});
await t('export/import round-trips; example and invalid entries are skipped and reported; size is capped', () => {
  resetGuild(); store.addCustom('joke', { text: 'Roundtrip joke number one.', category: 'tech' }, 'a'); const ex = store.exportCustom(); assert.strictEqual(ex.items.length, 1);
  resetGuild(); const r = store.importItems({ items: [...ex.items, { _example: true, feature: 'joke', text: 'EXAMPLE joke text here' }, { feature: 'fact', text: 'short' }, null, { feature: 'trivia', question: 'Imported question text?', answers: ['yes'], category: 'tun', difficulty: 'hard', context: 'Historical: founding era', source: 'Doc A', status: 'historical', enabled: false }] }, 'a');
  assert.strictEqual(r.added, 2); assert.strictEqual(r.skipped.length, 3); assert.strictEqual(store.pool('trivia').length, 0, 'imported as switched off'); assert.strictEqual(store.counts('trivia').custom, 1);
  assert.ok(!store.importItems({ items: new Array(501).fill({}) }, 'a').ok); assert.ok(!store.importItems({ nope: 1 }, 'a').ok);
});

console.log('Upload of raw .js content files');
const fsx = require('fs'), pathx = require('path');
const up = (feature, text, opts) => jsUpload.importJs(feature, text, 'admin1', opts);
await t('UPLOAD: the reader gets the same data as running the built-in files, but never executes anything', () => {
  for (const f of ['jokes', 'challenges', 'facts', 'words']) { const file = pathx.join(__dirname, '..', 'src', 'engagement', 'content', `${f}.js`); assert.deepStrictEqual(literal.parse(fsx.readFileSync(file, 'utf8')), require(file), f); }
  delete globalThis.__PWNED;
  for (const evil of ['globalThis.__PWNED = 1; module.exports = [];', 'module.exports = (function () { globalThis.__PWNED = 1; return []; })();', "module.exports = [require('fs').readFileSync('/etc/passwd', 'utf8')];",
    'module.exports = [process.env.DISCORD_TOKEN];', "module.exports = [`${process.exit(1)}`];", "module.exports = [{ __proto__: { polluted: true } }];", "module.exports = ['a']; process.exit(1);"]) {
    resetGuild(); const r = up('joke', evil); assert.strictEqual(r.ok, false, evil); assert.strictEqual(store.counts('joke').custom, 0);
  }
  assert.strictEqual(globalThis.__PWNED, undefined, 'uploaded code must never run'); assert.strictEqual({}.polluted, undefined);
  assert.ok(/Line 3/.test(up('joke', "module.exports = [\n  'a joke that is long enough',\n  oops\n];").error), 'errors name the line');
});
await t('UPLOAD jokes: three entry shapes; duplicates, too-short and wrong-shape entries are reported; nothing is lost on a bad entry', () => {
  resetGuild();
  const r = up('joke', `module.exports = [
    // plain text, [category, text] and { object } forms
    'A plain text joke that is long enough.',
    ['tech', 'A categorised joke about servers and spreadsheets.'],
    { category: 'alliance', text: 'An object joke about alliance meetings.' },
    ['tech', 'a categorised JOKE about servers  and spreadsheets.'],
    'tiny', 42,
    { category: 'general', text: 'A switched-off joke for later use.', enabled: false }
  ];`);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.total, 7); assert.strictEqual(r.added, 4); assert.strictEqual(r.duplicates, 1); assert.strictEqual(r.rejected.length, 2);
  assert.ok(/^#5: /.test(r.rejected[0]) && /^#6: wrong shape/.test(r.rejected[1]), r.rejected.join('|'));
  assert.strictEqual(store.counts('joke').custom, 4); assert.strictEqual(store.counts('joke').activeOwn, 3, 'the enabled:false entry is saved switched off');
  assert.strictEqual(up('joke', "module.exports = ['A plain text joke that is long enough.'];").duplicates, 1, 're-uploading adds nothing');
  assert.strictEqual(store.counts('joke').custom, 4);
});
await t('UPLOAD every kind: facts (list form), words, challenges (answers and choices), trivia; the same source/status rules apply as for /engage content add', () => {
  resetGuild();
  const f = up('fact', `const facts = [
    ['constitution', 'The council is elected for a fixed term.', 'Constitution, Art. 2, v3', 'current', 'v3'],
    ['history', 'A proposal to merge two bodies was put forward but never adopted.', 'Archive note 12', 'proposed'],
    ['tun', 'A fact with no status given at all.', 'Somewhere']
  ];
  module.exports = facts;`);
  assert.strictEqual(f.added, 2); assert.ok(/^#3: State whether this is/.test(f.rejected[0]), f.rejected.join('|'));
  assert.strictEqual(store.pool('fact').filter(i => i.source === 'custom').length, 2);
  const w = up('word', "module.exports = [{ category: 'political', word: 'quorum', pos: 'noun', pron: 'KWOR-um', definition: 'The minimum number present.', example: 'The vote lacked a quorum.' }, { word: 'x' }];");
  assert.strictEqual(w.added, 1); assert.strictEqual(w.rejected.length, 1);
  const c = up('challenge', `module.exports = [
    { category: 'riddle', difficulty: 'easy', question: 'What has hands but cannot clap?', answers: ['clock', 'a clock'], explanation: 'A clock.' },
    { category: 'logic', difficulty: 'medium', question: 'Pick the right answer, please?', choices: ['Right', 'Wrong A', 'Wrong B'], explanation: 'Because.' },
    { question: 'Neither answers nor choices here?', difficulty: 'easy' }
  ];`);
  assert.strictEqual(c.added, 2); assert.strictEqual(c.rejected.length, 1);
  const q = up('trivia', "module.exports = { items: [{ category: 'constitution', difficulty: 'medium', question: 'Which body does the constitution name?', choices: ['The Council', 'The Senate'], source: 'Constitution, Art. 2', status: 'current' }, { question: 'No source or status given here?', answers: ['x'] }] };");
  assert.strictEqual(q.added, 1); assert.strictEqual(q.rejected.length, 1);
  assert.strictEqual(store.counts('trivia').custom, 1);
  const item = store.pool('trivia').find(i => i.source === 'custom'); assert.deepStrictEqual(item.data.choices, ['The Council', 'The Senate']); assert.strictEqual(item.data.status, 'current');
});
await t('UPLOAD dry_run checks and reports but saves nothing; example-flagged entries are skipped; size and count limits hold', () => {
  resetGuild();
  const text = "module.exports = [ { _example: true, text: 'An example joke that is skipped.' }, 'A real joke that would be added.' ];";
  const d = up('joke', text, { dryRun: true }); assert.strictEqual(d.added, 1); assert.strictEqual(d.examples, 1); assert.strictEqual(store.counts('joke').custom, 0); assert.ok(d.sample[0].startsWith('A real joke'));
  assert.strictEqual(up('joke', text).added, 1); assert.strictEqual(store.counts('joke').custom, 1);
  assert.ok(!up('joke', `module.exports = [${new Array(501).fill("'A joke that is long enough.'").join(',')}];`).ok);
  assert.ok(!up('joke', `module.exports = ['${'x'.repeat(jsUpload.MAX_BYTES)}'];`).ok);
  assert.ok(!up('joke', 'module.exports = [];').ok); assert.ok(!up('joke', "module.exports = { jokes: 'x' };").ok); assert.ok(!up('nope', 'module.exports = [];').ok);
});
await t('UPLOAD templates in docs/upload-templates parse, are all example-flagged (so uploading them as shipped adds nothing) and become valid once the flag is removed', () => {
  for (const [file, feature] of [['jokes', 'joke'], ['facts', 'fact'], ['words', 'word'], ['challenges', 'challenge'], ['trivia', 'trivia']]) {
    const text = fsx.readFileSync(pathx.join(__dirname, '..', 'docs', 'upload-templates', `${file}.js`), 'utf8');
    resetGuild(); const shipped = up(feature, text); assert.strictEqual(shipped.ok, true, file); assert.strictEqual(shipped.added, 0, file); assert.ok(shipped.examples > 0, file);
    const items = literal.parse(text); assert.ok(items.every(i => i._example), file);
    for (const it of items) { const copy = { ...it }; delete copy._example; const v = store.validate(feature, copy); assert.ok(v.ok, `${file}: ${v.error}`); }
    const unflagged = text.replace(/_example: true,\s*/g, ''); resetGuild(); assert.strictEqual(up(feature, unflagged).added, items.length, file);
  }
});
await t('UPLOAD command: /engage content upload downloads the file, reports what happened, supports dry_run, and refuses wrong file types, unreadable files and non-admins', async () => {
  resetGuild(); const realFetch = global.fetch; const files = { 'https://cdn.example/jokes.js': "module.exports = [['tech', 'A joke delivered through the command.'], 'short'];", 'https://cdn.example/bad.js': "module.exports = [process.exit(1)];" };
  global.fetch = async url => files[url] === undefined ? { ok: false, status: 404, text: async () => '' } : { ok: true, status: 200, text: async () => files[url] };
  try {
    const run = async (file, extra = {}, admin = true) => { const i = mkInteraction({ admin, group: 'content', sub: 'upload', opts: { feature: 'joke', file, ...extra } }); await cmds.engage.execute(i); return i; };
    let i = await run({ name: 'jokes.js', size: 100, url: 'https://cdn.example/jokes.js' }, { dry_run: true });
    assert.ok(i.deferred && /nothing was saved/i.test(i.edits[0].content) && /Would add \*\*1\*\*/.test(i.edits[0].content), i.edits[0].content); assert.strictEqual(store.counts('joke').custom, 0);
    i = await run({ name: 'jokes.js', size: 100, url: 'https://cdn.example/jokes.js' });
    assert.ok(/Added \*\*1\*\*/.test(i.edits[0].content) && /Rejected 1/.test(i.edits[0].content), i.edits[0].content); assert.strictEqual(store.counts('joke').custom, 1);
    i = await run({ name: 'jokes.js', size: 100, url: 'https://cdn.example/jokes.js' }); assert.ok(/Skipped 1 already/.test(i.edits[0].content), i.edits[0].content);
    i = await run({ name: 'picture.png', size: 100, url: 'https://cdn.example/jokes.js' }); assert.ok(/\.js/.test(i.replies[0].content)); assert.ok(!i.deferred);
    i = await run({ name: 'big.js', size: 900000, url: 'https://cdn.example/jokes.js' }); assert.ok(/too large/.test(i.replies[0].content));
    i = await run({ name: 'bad.js', size: 100, url: 'https://cdn.example/bad.js' }); assert.ok(/Nothing was saved/.test(i.edits[0].content), i.edits[0].content);
    i = await run({ name: 'gone.js', size: 100, url: 'https://cdn.example/gone.js' }); assert.ok(/couldn't download/.test(i.edits[0].content));
    const before = store.counts('joke').custom; files['https://cdn.example/more.js'] = "module.exports = ['Another joke that someone else uploaded.'];";
    i = await run({ name: 'more.js', size: 100, url: 'https://cdn.example/more.js' }, {}, false); assert.strictEqual(store.counts('joke').custom, before, 'non-admins cannot upload');
  } finally { global.fetch = realFetch; }
});

console.log('Playing: answers, attempts, points, anti-abuse');
const mkText = (over = {}) => { const k = store.addCustom('challenge', { question: 'What is the capital of Testland?', answers: ['Testville', 'Test Ville'], explanation: 'It is Testville.', difficulty: 'medium', category: 'geography', ...over }, 'a'); return store.getByKey(k.key); };
const mkChoice = () => store.getByKey(store.addCustom('challenge', { question: 'Choose the right answer please?', choices: ['Right', 'Wrong 1', 'Wrong 2'], difficulty: 'easy', category: 'logic' }, 'a').key);
await t('written answer: correct scores once with the first-solver bonus; later solvers get the base points only', () => {
  resetGuild(); const ev = play.openEvent({ feature: 'challenge', item: mkText(), kind: 'public', now: T0 });
  const a = play.submitAnswer({ eventId: ev.id, userId: 'A', text: 'testville', now: T0 + 1000 });
  assert.deepStrictEqual([a.status, a.points, a.bonus, a.first], ['correct', 3, 1, true]);
  const b = play.submitAnswer({ eventId: ev.id, userId: 'B', text: 'Test Ville!', now: T0 + 2000 }); assert.deepStrictEqual([b.status, b.points, b.bonus, b.first], ['correct', 2, 0, false]);
  assert.strictEqual(play.submitAnswer({ eventId: ev.id, userId: 'A', text: 'testville', now: T0 + 9000 }).status, 'solved');
  assert.strictEqual(state.leaderboard({ now: T0 }).find(r => r.user_id === 'A').points, 3, 'no double scoring');
});
await t('attempts are limited; "slow down" protects against rapid guessing; blank/huge input costs nothing', () => {
  resetGuild(); set('engage_challenge_max_attempts', 3); const ev = play.openEvent({ feature: 'challenge', item: mkText(), kind: 'public', now: T0 });
  const go = (text, at) => play.submitAnswer({ eventId: ev.id, userId: 'X', text, now: T0 + at });
  assert.strictEqual(go('a', 0).status, 'wrong'); assert.strictEqual(go('b', 500).status, 'slow'); assert.strictEqual(go('', 4000).status, 'bad_input'); assert.strictEqual(go('x'.repeat(300), 4000).status, 'bad_input');
  assert.deepStrictEqual([go('b', 5000).status, go('c', 10000).attemptsLeft], ['wrong', 0]); assert.strictEqual(go('testville', 20000).status, 'locked');
  assert.strictEqual(state.getAnswerRow(ev.id, 'X').attempts, 3);
});
await t('multiple choice allows exactly ONE guess (no brute-forcing); choices are shuffled; the answer is never in the client-visible message', () => {
  resetGuild(); const orders = new Set();
  for (let i = 0; i < 12; i++) { const e = play.openEvent({ feature: 'challenge', item: mkChoice(), kind: 'public', now: T0 }); orders.add(e.snapshot.choices.join('|')); }
  assert.ok(orders.size > 1, 'shuffled'); const ev = play.openEvent({ feature: 'challenge', item: mkChoice(), kind: 'public', now: T0 }); const s = ev.snapshot;
  const wrong = [0, 1, 2].find(i => i !== s.correctIndex); assert.deepStrictEqual([play.submitAnswer({ eventId: ev.id, userId: 'M', choiceIndex: wrong, now: T0 + 1 }).status, play.submitAnswer({ eventId: ev.id, userId: 'M', choiceIndex: s.correctIndex, now: T0 + 9000 }).status], ['wrong', 'locked']);
  assert.strictEqual(play.submitAnswer({ eventId: ev.id, userId: 'N', choiceIndex: s.correctIndex, now: T0 + 1 }).status, 'correct');
  assert.strictEqual(play.submitAnswer({ eventId: ev.id, userId: 'O', choiceIndex: 99, now: T0 + 1 }).status, 'bad_input'); assert.strictEqual(play.submitAnswer({ eventId: ev.id, userId: 'O', choiceIndex: 'x', now: T0 + 1 }).status, 'bad_input');
  const msg = JSON.stringify(render.questionMessage({ eventId: ev.id, snapshot: s, kind: 'public', revealAt: T0 + H })); assert.ok(!/correctIndex|"answers"/.test(msg)); const btn = render.questionMessage({ eventId: ev.id, snapshot: s, kind: 'public' }).components[0].d.components;
  assert.ok(btn.every(b => /^eng:a:\d+:\d$/.test(b.d.customid)), 'button ids carry no result');
});
await t('double-click race: two simultaneous correct submissions score exactly once', async () => {
  resetGuild(); const ev = play.openEvent({ feature: 'challenge', item: mkText(), kind: 'public', now: T0 });
  const rs = await Promise.all([1, 2, 3].map(() => Promise.resolve().then(() => play.submitAnswer({ eventId: ev.id, userId: 'R', text: 'testville', now: T0 + 10 }))));
  assert.deepStrictEqual(rs.map(r => r.status), ['correct', 'solved', 'solved']); assert.strictEqual(state.leaderboard({ now: T0 })[0].points, 3);
  assert.strictEqual(db.prepare("SELECT COUNT(*) c FROM engage_scores WHERE user_id='R'").get().c, 1);
});
await t('a closed, revealed, expired or missing question cannot be answered; revealing twice is harmless', () => {
  resetGuild(); const ev = play.openEvent({ feature: 'challenge', item: mkText(), kind: 'public', now: T0 }); set('engage_challenge_reveal_hours', 20);
  assert.strictEqual(play.submitAnswer({ eventId: ev.id, userId: 'L', text: 'testville', now: T0 + 21 * H }).status, 'closed', 'past its reveal time');
  const c = play.closeEvent(ev.id, T0 + 22 * H); assert.ok(c); assert.strictEqual(play.closeEvent(ev.id, T0 + 23 * H), null);
  assert.strictEqual(play.submitAnswer({ eventId: ev.id, userId: 'L', text: 'testville', now: T0 + 1 }).status, 'closed'); assert.strictEqual(play.submitAnswer({ eventId: 9999, userId: 'L', text: 'x' }).status, 'missing');
});
await t('personal trivia: only the owner may answer; each question pays once EVER; daily cap limits points; replays pay nothing', () => {
  resetGuild(); set('engage_trivia_daily_cap', 4);
  const mk = n => store.getByKey(store.addCustom('trivia', { question: `Trivia question number ${n}?`, answers: [`ans${n}`], difficulty: 'medium', category: 'tun', context: 'Current', source: 'Doc', status: 'current' }, 'a').key);
  const q1 = mk(1), q2 = mk(2), q3 = mk(3);
  const e1 = play.openEvent({ feature: 'trivia', item: q1, kind: 'personal', ownerId: 'P', now: T0 });
  assert.strictEqual(play.submitAnswer({ eventId: e1.id, userId: 'thief', text: 'ans1', now: T0 + 1 }).status, 'not_owner');
  assert.strictEqual(play.submitAnswer({ eventId: e1.id, userId: 'P', text: 'ans1', now: T0 + 1 }).points, 2);
  const again = play.openEvent({ feature: 'trivia', item: q1, kind: 'personal', ownerId: 'P', now: T0 + 10 * MIN }); const r = play.submitAnswer({ eventId: again.id, userId: 'P', text: 'ans1', now: T0 + 10 * MIN });
  assert.deepStrictEqual([r.status, r.points, r.alreadyScored], ['correct', 0, true]);
  const e2 = play.openEvent({ feature: 'trivia', item: q2, kind: 'personal', ownerId: 'P', now: T0 + 20 * MIN }); assert.strictEqual(play.submitAnswer({ eventId: e2.id, userId: 'P', text: 'ans2', now: T0 + 20 * MIN }).points, 2);
  const e3 = play.openEvent({ feature: 'trivia', item: q3, kind: 'personal', ownerId: 'P', now: T0 + 30 * MIN }); const c = play.submitAnswer({ eventId: e3.id, userId: 'P', text: 'ans3', now: T0 + 30 * MIN });
  assert.deepStrictEqual([c.status, c.points, c.capped], ['correct', 0, true], 'daily cap of 4 reached');
  assert.strictEqual(state.pointsToday('P', 'trivia', T0), 4); assert.ok(state.solvedTriviaKeys('P').has(q1.key));
  const e = play.openEvent({ feature: 'trivia', item: q1, kind: 'personal', ownerId: 'P', now: T0 }); assert.strictEqual(play.submitAnswer({ eventId: e.id, userId: 'P', text: 'ans1', now: T0 + 31 * MIN }).status, 'closed', 'personal questions expire after 30 minutes');
});

console.log('Leaderboards');
await t('daily / weekly / monthly / overall boards use the server timezone; ties go to whoever got there first', () => {
  resetGuild(); set('engage_timezone', 'Asia/Tokyo');
  const aw = (u, p, key, at) => state.award({ userId: u, feature: 'challenge', points: p, awardKey: key, now: Date.parse(at) });
  aw('A', 5, 'k1', '2026-11-30T14:00:00Z'); aw('B', 5, 'k2', '2026-11-30T16:00:00Z'); aw('A', 3, 'k3', '2026-12-02T01:00:00Z'); aw('C', 1, 'k4', '2026-11-29T01:00:00Z');
  const at = Date.parse('2026-12-01T03:00:00Z'); // 12:00 on Dec 1 in Tokyo
  assert.deepStrictEqual(state.leaderboard({ period: 'daily', now: at }).map(r => [r.user_id, r.points]), [['B', 5]], 'only B scored on Tokyo-Dec-1 (16:00Z = 01:00 Dec 1)');
  assert.deepStrictEqual(state.leaderboard({ period: 'monthly', now: at }).map(r => r.user_id), ['B', 'A'].slice(0, 2), 'A scored 5 on 30 Nov Tokyo-time (23:00 JST) -> November; in December only B and A(3)');
  assert.deepStrictEqual(state.leaderboard({ period: 'overall', now: at }).map(r => [r.user_id, r.points]), [['A', 8], ['B', 5], ['C', 1]]);
  aw('D', 8, 'k5', '2026-12-05T00:00:00Z'); assert.deepStrictEqual(state.leaderboard({ period: 'overall', now: at }).slice(0, 2).map(r => r.user_id), ['A', 'D'], 'tie on 8: A reached it first');
  assert.deepStrictEqual(state.rankOf('B', { period: 'overall', now: at }), { rank: 3, points: 5, of: 4 }); assert.strictEqual(state.rankOf('nobody', {}), null);
  assert.ok(!state.award({ userId: 'A', feature: 'challenge', points: 5, awardKey: 'k1' }), 'same award key never scores twice');
  assert.deepStrictEqual(state.leaderboard({ board: 'trivia', now: at }), []);
  assert.strictEqual(state.resetScores('month', at), 3); assert.strictEqual(state.leaderboard({ period: 'overall', now: at }).length, 2); assert.ok(state.resetScores('all', at) >= 2);
});

console.log('Scheduler: timing and anti-spam');
const setup = (features = ['joke'], extra = {}) => { resetGuild(); const ch = mkChannel('500100000000000000'); set('engage_enabled', 'true'); set('engage_channel_id', '500100000000000000'); set('engage_timezone', 'UTC'); set('engage_quiet_enabled', 'false'); set('engage_min_gap_minutes', 5); for (const f of features) set(`engage_${f}_enabled`, 'true'); for (const [k, v] of Object.entries(extra)) set(k, v); return { ch, guild: mkGuild({ '500100000000000000': ch }) }; };
await t('nothing posts until enabled; enabling plans a FUTURE time (no instant spam); disabling forgets the plan', async () => {
  const { guild, ch } = setup([]); assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 })).posted, null);
  set('engage_joke_enabled', 'true'); const r = await scheduler.tickGuild(guild, { now: T0, rng: () => 0.5 }); assert.strictEqual(r.posted, null);
  const next = scheduler.getNext('joke'); assert.ok(next >= T0 + 8 * H && next <= T0 + 20 * H, new Date(next).toISOString()); assert.strictEqual(ch.sent.length, 0);
  set('engage_joke_enabled', 'false'); await scheduler.tickGuild(guild, { now: T0 + MIN }); assert.strictEqual(scheduler.getNext('joke'), 0);
});
await t('interval features wait a RANDOM time between min and max, never a fixed one', async () => {
  const { guild } = setup(['joke'], { engage_joke_min_hours: 2, engage_joke_max_hours: 6 }); const times = new Set();
  for (const r of [0, 0.25, 0.5, 1]) { scheduler.resetSchedule('joke'); await scheduler.tickGuild(guild, { now: T0, rng: () => r }); const n = scheduler.getNext('joke'); assert.ok(n >= T0 + 2 * H && n <= T0 + 6 * H); times.add(n); }
  assert.strictEqual(times.size, 4);
});
await t('a due joke is posted once, then rescheduled; the post carries no pings and counts toward today', async () => {
  const { guild, ch } = setup(['joke']); await scheduler.tickGuild(guild, { now: T0, rng: () => 0 }); const due = scheduler.getNext('joke');
  const r = await scheduler.tickGuild(guild, { now: due + MIN, rng: () => 0.9 }); assert.strictEqual(r.posted, 'joke'); assert.strictEqual(ch.sent.length, 1);
  assert.deepStrictEqual(ch.sent[0].allowedMentions, { parse: [] }); assert.strictEqual(state.postsToday(due), 1); assert.ok(scheduler.getNext('joke') > due + 8 * H - MIN);
  assert.strictEqual((await scheduler.tickGuild(guild, { now: due + 2 * MIN })).posted, null);
});
const dueNow = async (guild, features, at, rng = () => 0) => { for (const f of features) scheduler.resetSchedule(f); await scheduler.tickGuild(guild, { now: at - 30 * H, rng }); for (const f of features) state.setState(`next:${f}`, at - MIN); };
await t('ONE post per tick even when several are due; priority challenge > word > trivia > fact > joke; min gap spaces them out', async () => {
  const { guild, ch } = setup(['joke', 'fact', 'word', 'challenge']); set('engage_min_gap_minutes', 30); await dueNow(guild, ['joke', 'fact', 'word', 'challenge'], T0);
  assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 })).posted, 'challenge'); assert.strictEqual(ch.sent.length, 1);
  assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 + 5 * MIN })).skipped, 'gap');
  assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 + 31 * MIN })).posted, 'word'); assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 + 62 * MIN })).posted, 'fact'); assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 + 93 * MIN })).posted, 'joke');
});
await t('maximum posts per day is enforced and resets the next day (server time)', async () => {
  const { guild, ch } = setup(['joke', 'fact', 'word'], { engage_max_posts_per_day: 2, engage_min_gap_minutes: 5 }); await dueNow(guild, ['joke', 'fact', 'word'], T0);
  assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 })).posted, 'word'); assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 + 10 * MIN })).posted, 'fact');
  assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 + 20 * MIN })).skipped, 'daily_limit'); assert.strictEqual(ch.sent.length, 2);
  state.setState('next:joke', T0 + 24 * H - MIN); assert.ok(['word', 'joke'].includes((await scheduler.tickGuild(guild, { now: T0 + 24 * H })).posted), 'a new day, a new allowance'); assert.strictEqual(ch.sent.length, 3);
});
await t('quiet hours block posting and push planned times to the end of the quiet window', async () => {
  const { guild, ch } = setup(['joke'], { engage_quiet_enabled: 'true', engage_quiet_start: '23:00', engage_quiet_end: '07:00' }); const night = Date.parse('2026-12-01T23:30:00Z');
  state.setState('next:joke', night - H); const r = await scheduler.tickGuild(guild, { now: night }); assert.strictEqual(r.skipped, 'quiet'); assert.strictEqual(ch.sent.length, 0);
  scheduler.resetSchedule('joke'); const n = scheduler.computeNext('joke', Date.parse('2026-12-01T21:00:00Z'), () => 0.9); assert.ok(!tz.isQuiet(new Date(n), 'UTC', '23:00', '07:00'), new Date(n).toISOString());
  const early = scheduler.computeNext('joke', Date.parse('2026-12-01T21:00:00Z'), () => 0); assert.ok(early >= Date.parse('2026-12-01T21:00:00Z') + 8 * H - 1 && !tz.isQuiet(new Date(early), 'UTC', '23:00', '07:00'));
});
await t('daily features post at their time ± jitter; a missed slot is skipped, not posted late', async () => {
  const { guild } = setup(['challenge'], { engage_challenge_time: '12:00', engage_challenge_jitter_minutes: 30 });
  const early = scheduler.computeNext('challenge', T0, () => 0), late = scheduler.computeNext('challenge', T0, () => 1);
  assert.strictEqual(new Date(early).toISOString(), '2026-12-01T11:30:00.000Z'); assert.strictEqual(new Date(late).toISOString(), '2026-12-01T12:30:00.000Z');
  state.setState('next:challenge', T0 - 7 * H); const r = await scheduler.tickGuild(guild, { now: T0, rng: () => 0.5 }); assert.strictEqual(r.posted, null);
  assert.ok(scheduler.getNext('challenge') > T0, 'stale slot replaced by the next one');
});
await t('pause, lockdown and the master switch stop automated posts; solutions are still revealed on time while paused', async () => {
  const { guild, ch } = setup(['joke', 'challenge']); await dueNow(guild, ['joke'], T0);
  set('engage_paused', 'true'); assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 })).skipped, 'paused'); set('engage_paused', 'false');
  config.set('lockdown_enabled', true); assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 })).skipped, 'lockdown'); config.set('lockdown_enabled', false);
  set('engage_enabled', 'false'); assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 })).skipped, 'disabled'); set('engage_enabled', 'true');
  const posted = await scheduler.postFeature(ch, 'challenge', { now: T0 }); set('engage_paused', 'true');
  const r = await scheduler.tickGuild(guild, { now: T0 + 21 * H }); assert.strictEqual(r.revealed, 1); assert.ok(ch.map.get(ch.sent[0].msg.id).edits.length === 1); assert.strictEqual(state.getEvent(posted.eventId).status, 'revealed');
});
await t('a new question waits for the previous one to be revealed (no overlapping events)', async () => {
  const { guild, ch } = setup(['challenge'], { engage_challenge_reveal_hours: 72 }); await dueNow(guild, ['challenge'], T0); await scheduler.tickGuild(guild, { now: T0 });
  state.setState('next:challenge', T0 + 23 * H); const r = await scheduler.tickGuild(guild, { now: T0 + 24 * H, rng: () => 0.5 }); assert.strictEqual(r.posted, null); assert.strictEqual(ch.sent.length, 1);
});
await t('problems are handled quietly: no permission, missing/blocked channel, nothing to post, failed send -> recorded, retried later, never crash', async () => {
  const s = setup(['joke']); const noPerm = mkChannel('500100000000000000', { canSend: false }); const g1 = mkGuild({ '500100000000000000': noPerm }); await dueNow(g1, ['joke'], T0);
  assert.strictEqual((await scheduler.tickGuild(g1, { now: T0 })).posted, null); assert.ok(/I need View Channel, Send Messages and Embed Links/.test(state.getState('error:joke')));
  assert.ok(scheduler.getNext('joke') >= T0 + 59 * MIN, 'retries in an hour, not every minute');
  await dueNow(s.guild, ['joke'], T0 + 2 * H); config.addBlockedChannel('500100000000000000', 'channel', G1, 'a'); assert.strictEqual((await scheduler.tickGuild(s.guild, { now: T0 + 2 * H })).posted, null); assert.ok(/blocked/.test(state.getState('error:joke')));
  db.prepare('DELETE FROM blocked_channels').run(); const missing = mkGuild({}); await dueNow(missing, ['joke'], T0 + 4 * H); assert.strictEqual((await scheduler.tickGuild(missing, { now: T0 + 4 * H })).posted, null); assert.ok(/missing/.test(state.getState('error:joke')));
  const failing = mkGuild({ '500100000000000000': mkChannel('500100000000000000', { failSend: true }) }); await dueNow(failing, ['joke'], T0 + 6 * H); assert.strictEqual((await scheduler.tickGuild(failing, { now: T0 + 6 * H })).posted, null); assert.ok(/Missing Access/.test(state.getState('error:joke')));
  const empty = setup(['trivia']); await dueNow(empty.guild, ['trivia'], T0); assert.strictEqual((await scheduler.tickGuild(empty.guild, { now: T0 })).posted, null); assert.ok(/No content/.test(state.getState('error:trivia'))); assert.strictEqual(empty.ch.sent.length, 0);
});
await t('per-feature channel override beats the default channel', async () => {
  const s = setup(['fact']); const other = mkChannel('500200000000000000'); const guild = mkGuild({ '500100000000000000': s.ch, '500200000000000000': other }); set('engage_fact_channel_id', '500200000000000000'); await dueNow(guild, ['fact'], T0);
  assert.strictEqual((await scheduler.tickGuild(guild, { now: T0 })).posted, 'fact'); assert.strictEqual(other.sent.length, 1); assert.strictEqual(s.ch.sent.length, 0);
});
await t('posting a question shows buttons; the revealed message shows the solution and who solved it', async () => {
  const { ch, guild } = setup(['challenge']); const post = await scheduler.postFeature(ch, 'challenge', { now: T0, rng: () => 0 }); const ev = state.getEvent(post.eventId);
  assert.strictEqual(ev.message_id, ch.sent[0].msg.id); assert.ok(ch.sent[0].components.length >= 1 && ch.sent[0].embeds[0].d.title.includes('Daily Brain Challenge'));
  play.submitAnswer({ eventId: ev.id, userId: 'S1', text: ev.snapshot.mode === 'text' ? ev.snapshot.answers[0] : undefined, choiceIndex: ev.snapshot.correctIndex, now: T0 + 1000 });
  assert.ok(await scheduler.revealPublic(guild, ev.id, { now: T0 + 21 * H })); assert.ok(!(await scheduler.revealPublic(guild, ev.id, { now: T0 + 22 * H })), 'second reveal is a no-op');
  const m = ch.sent[0].msg, e = m.edits[0].embeds[0].d; assert.ok(m.edits[0].components.length === 0 && /Solution/.test(e.title) && e.fields.some(f => /Answer/.test(f.name)) && e.fields.some(f => /Solved by 1 of 1/.test(f.name) && f.value.includes('<@S1>')));
  assert.strictEqual(m.replies.length, 1);
});
await t('monthly winner: announced once after the month turns, tie-broken, skipped when nobody scored', async () => {
  const { guild, ch } = setup(['challenge']); const dec = Date.parse('2026-12-03T12:00:00Z');
  state.award({ userId: 'W1', feature: 'challenge', points: 9, awardKey: 'a', now: Date.parse('2026-11-10T12:00:00Z') }); state.award({ userId: 'W2', feature: 'trivia', points: 12, awardKey: 'b', now: Date.parse('2026-11-12T12:00:00Z') }); state.award({ userId: 'W3', feature: 'challenge', points: 1, awardKey: 'c', now: Date.parse('2026-12-01T12:00:00Z') });
  const r = await scheduler.tickGuild(guild, { now: dec }); assert.strictEqual(r.posted, 'winner'); const d = ch.sent[0].embeds[0].d; assert.ok(/November 2026/.test(d.title) && d.description.includes('<@W2>') && d.description.indexOf('<@W2>') < d.description.indexOf('<@W1>'));
  state.setState('last_any', 0); assert.notStrictEqual((await scheduler.tickGuild(guild, { now: dec + 10 * MIN })).posted, 'winner'); assert.strictEqual(ch.sent.length, 1);
  assert.strictEqual(state.winnerAnnounced('2026-11'), true); const quiet = setup(['challenge']); assert.strictEqual((await scheduler.tickGuild(quiet.guild, { now: dec })).posted, null); assert.strictEqual(state.winnerAnnounced('2026-11'), true);
});

console.log('Member commands, buttons and forms');
const enableAll = () => { resetGuild(); set('engage_enabled', 'true'); for (const f of settings.FEATURES) set(`engage_${f}_enabled`, 'true'); set('engage_channel_cooldown_seconds', 0); set('engage_command_cooldown_seconds', 0); set('engage_trivia_cooldown_seconds', 0); };
await t('/joke /fact /word: public, no pings, remember what was used; /word shows the SAME word all day', async () => {
  enableAll(); for (const n of ['joke', 'fact']) { const i = mkInteraction(); await cmds[n].execute(i); assert.ok(i.replies[0].embeds[0].d.description.length > 10); assert.deepStrictEqual(i.replies[0].allowedMentions, { parse: [] }); assert.ok(!i.replies[0].flags); }
  const a = mkInteraction(), b = mkInteraction({ userId: 'u2' }); await cmds.word.execute(a); await cmds.word.execute(b); assert.strictEqual(a.replies[0].embeds[0].d.description, b.replies[0].embeds[0].d.description);
  const i = mkInteraction({ opts: { category: 'diplomacy' } }); await cmds.joke.execute(i); assert.ok(i.replies[0].embeds[0].d.footer.text === 'Diplomacy');
  assert.ok(db.prepare("SELECT COUNT(*) c FROM engage_history WHERE feature='joke'").get().c >= 2);
});
await t('commands refuse politely when off, in lockdown, in blocked channels, outside the commands channel, or too fast', async () => {
  resetGuild(); let i = mkInteraction(); await cmds.joke.execute(i); assert.ok(/not turned on/.test(i.replies[0].content) && i.replies[0].flags === 64);
  enableAll(); set('engage_joke_enabled', 'false'); i = mkInteraction(); await cmds.joke.execute(i); assert.ok(/not turned on/.test(text(i))); set('engage_joke_enabled', 'true');
  config.set('lockdown_enabled', true); i = mkInteraction(); await cmds.joke.execute(i); assert.ok(/lockdown/.test(text(i))); config.set('lockdown_enabled', false);
  config.addBlockedChannel('777700000000000000', 'channel', G1, 'a'); i = mkInteraction({ channel: mkChannel('777700000000000000') }); await cmds.fact.execute(i); assert.ok(/not available in this channel/.test(text(i)));
  set('engage_commands_channel_id', '700200000000000000'); i = mkInteraction(); await cmds.joke.execute(i); assert.ok(/<#700200000000000000>/.test(text(i))); i = mkInteraction({ channel: mkChannel('700200000000000000') }); await cmds.joke.execute(i); assert.ok(i.replies[0].embeds); set('engage_commands_channel_id', '');
  set('engage_command_cooldown_seconds', 60); set('engage_channel_cooldown_seconds', 30); gate.reset();
  const a = mkInteraction({ userId: 'cd', channel: mkChannel('701000000000000000') }); await cmds.joke.execute(a); assert.ok(a.replies[0].embeds);
  const b = mkInteraction({ userId: 'cd', channel: mkChannel('701100000000000000') }); await cmds.joke.execute(b); assert.ok(/Try again in \d+s/.test(text(b)), 'per-member cooldown');
  const c = mkInteraction({ userId: 'other', channel: mkChannel('701000000000000000') }); await cmds.fact.execute(c); assert.ok(/just had one/.test(text(c)), 'per-channel cooldown');
  const d = mkInteraction({ userId: 'other', channel: mkChannel('701200000000000000') }); await cmds.fact.execute(d); assert.ok(d.replies[0].embeds);
});
await t('commands keep working when the AI is unavailable (no key, no provider): nothing in this module needs one', async () => {
  enableAll(); delete process.env.GEMINI_API_KEY; const i = mkInteraction(); await cmds.joke.execute(i); assert.ok(i.replies[0].embeds);
  const j = mkInteraction(); await cmds.word.execute(j); assert.ok(j.replies[0].embeds);
});
const pressButton = async (customId, userId, { channel = mkChannel('700100000000000000'), extra = {} } = {}) => { const i = mkInteraction({ userId, channel }); i.customId = customId; i.isButton = () => true; Object.assign(i, extra); await interactions.handle(i); return i; };
const pressModal = async (customId, userId, answer) => { const i = mkInteraction({ userId }); i.customId = customId; i.isModalSubmit = () => true; i.fields = { getTextInputValue: () => answer }; i.isFromMessage = () => false; await interactions.handle(i); return i; };
await t('public challenge buttons: correct choice scores once, wrong is final, repeat presses are told so, results are private (ephemeral)', async () => {
  enableAll(); const ev = play.openEvent({ feature: 'challenge', item: mkChoice(), kind: 'public', channelId: '500100000000000000', now: Date.now() }); const ok = ev.snapshot.correctIndex, bad = [0, 1, 2].find(i => i !== ok);
  let r = await pressButton(`eng:a:${ev.id}:${ok}`, 'p1'); assert.ok(/Correct!.*\+2/.test(r.replies[0].content) && r.replies[0].flags === 64);
  r = await pressButton(`eng:a:${ev.id}:${ok}`, 'p1'); assert.ok(/already solved/.test(r.replies[0].content));
  r = await pressButton(`eng:a:${ev.id}:${bad}`, 'p2'); assert.ok(/Not quite/.test(r.replies[0].content)); r = await pressButton(`eng:a:${ev.id}:${ok}`, 'p2'); assert.ok(/used all your attempts/.test(r.replies[0].content));
  assert.strictEqual(state.leaderboard({}).length, 1);
});
await t('written challenge: the button opens a form; the form answer is judged on the server; a locked or solved member gets no form', async () => {
  enableAll(); const ev = play.openEvent({ feature: 'challenge', item: mkText(), kind: 'public', channelId: '500100000000000000', now: Date.now() });
  let r = await pressButton(`eng:t:${ev.id}`, 'q1'); assert.strictEqual(r.modals.length, 1); assert.strictEqual(r.modals[0].d.customid, `eng:m:${ev.id}`);
  r = await pressModal(`eng:m:${ev.id}`, 'q1', 'nope'); assert.ok(/Not quite.*2 attempts left/.test(r.replies[0].content));
  await new Promise(res => setTimeout(res, 3100)); r = await pressModal(`eng:m:${ev.id}`, 'q1', 'testville'); assert.ok(/Correct!.*\+3/.test(r.replies[0].content));
  r = await pressButton(`eng:t:${ev.id}`, 'q1'); assert.ok(r.modals.length === 0 && /already solved/.test(r.replies[0].content));
});
await t('forged, stale or malformed button ids do nothing harmful; bots are ignored; module off / lockdown / blocked channel refuse', async () => {
  enableAll(); let r = await pressButton('eng:a:99999:0', 'z'); assert.ok(/no longer available/.test(r.replies[0].content)); r = await pressButton('eng:a:abc:0', 'z'); assert.strictEqual(r.replies.length, 0); r = await pressButton('eng:a:1', 'z'); assert.ok(r.replies.length <= 1);
  const ev = play.openEvent({ feature: 'challenge', item: mkChoice(), kind: 'public', channelId: '500100000000000000' }); const i = mkInteraction({ userId: 'bot' }); i.user.bot = true; i.customId = `eng:a:${ev.id}:0`; i.isButton = () => true; await interactions.handle(i); assert.strictEqual(i.replies.length, 0);
  r = await pressButton(`eng:a:${ev.id}:999`, 'z2'); assert.ok(/short answer|no longer|closed/.test(r.replies[0].content) || r.replies[0].content.includes('answer')); assert.strictEqual(state.getAnswerRow(ev.id, 'z2'), undefined);
  config.set('lockdown_enabled', true); r = await pressButton(`eng:a:${ev.id}:0`, 'z3'); assert.ok(/lockdown/.test(r.replies[0].content)); config.set('lockdown_enabled', false);
  set('engage_enabled', 'false'); r = await pressButton(`eng:a:${ev.id}:0`, 'z4'); assert.ok(/turned off/.test(r.replies[0].content)); set('engage_enabled', 'true');
  config.addBlockedChannel('777800000000000000', 'channel', G1, 'a'); r = await pressButton(`eng:a:${ev.id}:0`, 'z5', { channel: mkChannel('777800000000000000') }); assert.ok(/not available in this channel/.test(r.replies[0].content));
});
await t('/trivia: friendly message when no TUN questions exist; otherwise a private question; solved ones aren\'t repeated; "Another question" works', async () => {
  enableAll(); let i = mkInteraction({ userId: 'tv' }); await cmds.trivia.execute(i); assert.ok(/no trivia questions yet/.test(text(i)) && i.replies[0].flags === 64);
  for (let n = 1; n <= 3; n++) store.addCustom('trivia', { question: `TUN trivia question ${n}, what is it?`, choices: [`right${n}`, `wrong${n}a`, `wrong${n}b`], difficulty: 'easy', category: 'tun', context: 'Current constitution', explanation: `Because ${n}.`, source: 'Constitution', status: 'current' }, 'a');
  const solvedKeys = new Set();
  for (let n = 0; n < 3; n++) {
    i = mkInteraction({ userId: 'tv' }); await cmds.trivia.execute(i); assert.strictEqual(i.replies[0].flags, 64); const btn = i.replies[0].components[0].d.components[0].d.customid; const id = Number(btn.split(':')[2]); const ev = state.getEvent(id);
    assert.ok(!solvedKeys.has(ev.content_key), 'a solved question is not asked again'); solvedKeys.add(ev.content_key);
    const r = await pressButton(`eng:a:${id}:${ev.snapshot.correctIndex}`, 'tv'); assert.ok(/Correct!/.test(r.updates[0].content) && /Answer:/.test(r.updates[0].content) && /Because/.test(r.updates[0].content) && /Current constitution/.test(r.updates[0].content));
    assert.ok(r.updates[0].components[0].d.components[0].d.customid.startsWith('eng:nt:'));
  }
  assert.strictEqual(state.leaderboard({ board: 'trivia' })[0].points, 3);
  i = mkInteraction({ userId: 'tv' }); await cmds.trivia.execute(i); assert.ok(/replaying for fun/.test(i.replies[0].content)); const stranger = await pressButton(`eng:nt:${Number(i.replies[0].components[0].d.components[0].d.customid.split(':')[2])}`, 'someoneElse'); assert.ok(/belongs to someone else/.test(stranger.replies[0].content));
});
await t('/brain and /leaderboard: status of today\'s challenge with a link; boards for each period; share respects the anti-spam cooldown', async () => {
  enableAll(); let i = mkInteraction({ userId: 'bu' }); await cmds.brain.execute(i); assert.ok(/No challenge is open/.test(text(i)));
  const { ch, guild } = { ch: mkChannel('500100000000000000'), guild: null }; const post = await scheduler.postFeature(ch, 'challenge', { now: Date.now() }); i = mkInteraction({ userId: 'bu' }); await cmds.brain.execute(i);
  assert.ok(/not answered yet/.test(i.replies[0].content) && i.replies[0].components[0].d.components[0].d.url === `https://discord.com/channels/${G1}/500100000000000000/${ch.sent[0].msg.id}`);
  state.award({ userId: 'bu', feature: 'challenge', points: 4, awardKey: 'x' }); state.award({ userId: 'bv', feature: 'trivia', points: 2, awardKey: 'y' });
  i = mkInteraction({ userId: 'bu', opts: { period: 'daily', board: 'brain' } }); await cmds.leaderboard.execute(i); const e = i.replies[0].embeds[0].d; assert.ok(e.description.includes('<@bu>') && !e.description.includes('<@bv>') && /#1 of 1/.test(e.footer.text) && i.replies[0].flags === 64);
  i = mkInteraction({ userId: 'bu', opts: { board: 'all', period: 'overall', share: true } }); await cmds.leaderboard.execute(i); assert.ok(!i.replies[0].flags && i.replies[0].embeds[0].d.description.includes('<@bv>'));
  set('engage_channel_cooldown_seconds', 60); gate.reset(); const ch2 = mkChannel('900000000000000000'); i = mkInteraction({ userId: 'bu', channel: ch2, opts: { share: true } }); await cmds.leaderboard.execute(i); i = mkInteraction({ userId: 'bw', channel: ch2, opts: { share: true } }); await cmds.leaderboard.execute(i); assert.ok(/just had one/.test(text(i)));
});

console.log('/engage (admin)');
const admin = (sub, opts = {}, extra = {}) => mkInteraction({ admin: true, sub, opts, ...extra });
const adminCmd = async (sub, opts, extra) => { const i = admin(sub, opts, extra); await cmds.engage.execute(i); return i; };
await t('only admins may use /engage; members are refused before anything changes', async () => {
  resetGuild(); const i = mkInteraction({ admin: false, sub: 'toggle', opts: { feature: 'joke', enabled: true } }); await cmds.engage.execute(i); assert.strictEqual(settings.get('engage_joke_enabled'), false); assert.ok(i.replies.length === 1);
});
await t('setup, toggle (each activity independently), channel, set, pause/resume', async () => {
  resetGuild(); const chan = { id: '500100000000000000', toString: () => '<#500100000000000000>' };
  let i = await adminCmd('setup', { channel: chan, timezone: 'Europe/Berlin' }); assert.ok(/module is \*\*on\*\*/.test(text(i))); assert.deepStrictEqual([settings.get('engage_enabled'), settings.raw('engage_channel_id'), settings.raw('engage_timezone')], [true, '500100000000000000', 'Europe/Berlin']);
  for (const f of settings.FEATURES) assert.strictEqual(settings.get(`engage_${f}_enabled`), false, 'setup enables nothing by itself');
  i = await adminCmd('setup', { channel: chan, timezone: 'Nowhere/Land' }); assert.ok(/isn't valid/.test(text(i)));
  await adminCmd('toggle', { feature: 'joke', enabled: true }); await adminCmd('toggle', { feature: 'word', enabled: true }); assert.deepStrictEqual(settings.FEATURES.map(f => settings.get(`engage_${f}_enabled`)), [true, false, false, true, false]);
  await adminCmd('toggle', { feature: 'joke', enabled: false }); assert.strictEqual(settings.get('engage_joke_enabled'), false); assert.strictEqual(settings.get('engage_word_enabled'), true);
  await adminCmd('toggle', { feature: 'master', enabled: false }); assert.strictEqual(settings.get('engage_enabled'), false); await adminCmd('toggle', { feature: 'master', enabled: true });
  await adminCmd('channel', { feature: 'fact', channel: { id: '500200000000000000', toString: () => '<#500200000000000000>' } }); assert.strictEqual(settings.raw('engage_fact_channel_id'), '500200000000000000'); await adminCmd('channel', { feature: 'fact' }); assert.strictEqual(settings.raw('engage_fact_channel_id'), '');
  i = await adminCmd('set', { setting: 'engage_max_posts_per_day', value: '3' }); assert.strictEqual(settings.get('engage_max_posts_per_day'), 3); i = await adminCmd('set', { setting: 'engage_max_posts_per_day', value: '99' }); assert.ok(/Not changed/.test(text(i)));
  state.setState('next:joke', 5); await adminCmd('set', { setting: 'engage_joke_min_hours', value: '2' }); assert.strictEqual(scheduler.getNext('joke'), 0, 'schedule re-planned after a timing change');
  await adminCmd('pause'); assert.strictEqual(settings.get('engage_paused'), true); await adminCmd('resume'); assert.strictEqual(settings.get('engage_paused'), false);
  i = await adminCmd('settings', {}); assert.ok(/Engagement settings/.test(text(i))); i = await adminCmd('status', {}); assert.ok(/Engagement status/.test(i.replies[0].embeds[0].d.title) && /No AI/.test(i.replies[0].embeds[0].d.footer.text));
});
await t('setting autocomplete searches keys and descriptions', async () => {
  const got = []; await cmds.engage.autocomplete({ options: { getFocused: () => 'cooldown' }, respond: async c => got.push(...c) }); assert.ok(got.length >= 3 && got.every(c => c.value.startsWith('engage_') && c.name.length <= 100));
});
await t('manual post and reveal: post now (respecting open questions); reveal ends the open question', async () => {
  resetGuild(); const ch = mkChannel('500100000000000000'); set('engage_channel_id', '500100000000000000'); const guild = mkGuild({ '500100000000000000': ch });
  let i = await adminCmd('post', { feature: 'joke' }, { guild }); assert.ok(/Posted in/.test(text(i)) && ch.sent.length === 1 && state.postsToday(Date.now()) === 1);
  i = await adminCmd('post', { feature: 'challenge' }, { guild }); assert.strictEqual(ch.sent.length, 2); i = await adminCmd('post', { feature: 'challenge' }, { guild }); assert.ok(/still open/.test(text(i)));
  i = await adminCmd('post', { feature: 'trivia' }, { guild }); assert.ok(/nothing to post/.test(text(i)));
  i = await adminCmd('reveal', {}, { guild }); assert.ok(/Solution revealed/.test(text(i))); assert.strictEqual(state.openPublicEvent('challenge'), null); i = await adminCmd('reveal', {}, { guild }); assert.ok(/no open question/.test(text(i)));
  i = await adminCmd('post', { feature: 'joke' }, { guild: mkGuild({}) }); assert.ok(/missing|set/.test(text(i)));
});
await t('content: add via form, list, view, edit, switch, remove — all server-side validated', async () => {
  resetGuild(); let i = admin('add', { feature: 'trivia' }, { group: 'content', modal: { question: 'When was the alliance founded?', answers: 'TBD\nplaceholder', explanation: 'Historical record.', meta: 'tun | hard | historical | 2026-01', source: 'Founding charter, §1' } }); await cmds.engage.execute(i);
  assert.strictEqual(i.modals.length, 1); assert.ok(/Added \*\*trivia\*\* item `c:1`/.test(i.submitted.replies[0].content)); assert.deepStrictEqual([store.getByKey('c:1').data.status, store.getByKey('c:1').data.as_of, store.getByKey('c:1').data.source, store.getByKey('c:1').category], ['historical', '2026-01', 'Founding charter, §1', 'tun']);
  i = admin('add', { feature: 'joke' }, { group: 'content', modal: { text: 'x', category: '' } }); await cmds.engage.execute(i); assert.ok(/Could not add it/.test(i.submitted.replies[0].content));
  i = admin('add', { feature: 'word' }, { group: 'content', modal: { word: 'quorum', posPron: 'noun | KWOR-um', definition: 'Minimum present.', example: 'We had a quorum.', category: 'political' } }); await cmds.engage.execute(i); assert.strictEqual(store.getByKey('c:2').data.pron, 'KWOR-um');
  i = admin('list', { feature: 'trivia' }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/yours: 1/.test(text(i)) && /c:1/.test(text(i)));
  i = admin('view', { key: 'c:1' }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/status:\*\* historical/.test(text(i)) && /source:\*\* Founding charter/.test(text(i))); i = admin('view', { key: 'b:joke:j001' }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/builtin/.test(text(i)));
  i = admin('edit', { id: 1 }, { group: 'content', modal: { question: 'When was the alliance founded (edited)?', answers: 'x', explanation: 'e', meta: 'tun | easy | current | v2', source: 'Charter v2' } }); await cmds.engage.execute(i); assert.ok(/Updated `c:1`/.test(i.submitted.replies[0].content)); assert.strictEqual(store.getByKey('c:1').data.difficulty, 'easy');
  i = admin('edit', { id: 99 }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/No custom item/.test(text(i)));
  i = admin('switch', { key: 'b:joke:j001', enabled: false }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/now \*\*off\*\*/.test(text(i))); i = admin('switch', { key: 'zzz', enabled: false }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/No item/.test(text(i)));
  i = admin('remove', { id: 2 }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/Deleted/.test(text(i)));
});
await t('content export (file) and import (file download is stubbed): imported items join the pools', async () => {
  resetGuild(); store.addCustom('joke', { text: 'Exportable joke for the test.', category: 'tech' }, 'a');
  let i = admin('export', {}, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/unai-engagement-content\.json/.test(JSON.stringify(i.replies[0].files[0])) || i.replies[0].files.length === 1);
  const payload = JSON.stringify({ items: [{ feature: 'trivia', question: 'Imported TUN question here?', answers: ['yes'], category: 'tun', difficulty: 'easy', context: 'Current', source: 'Doc B', status: 'current' }, { _example: true, feature: 'joke', text: 'EXAMPLE ENTRY' }] });
  const realFetch = global.fetch; global.fetch = async () => ({ ok: true, text: async () => payload });
  try {
    i = admin('import', { file: { url: 'https://cdn.example/x.json', size: payload.length } }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/Imported \*\*1\*\*/.test(text(i)) && /Skipped 1/.test(text(i))); assert.strictEqual(store.pool('trivia').length, 1);
    i = admin('import', { file: { url: 'https://cdn.example/x.json', size: 900000 } }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/too large/.test(text(i)));
    global.fetch = async () => ({ ok: true, text: async () => 'not json' }); i = admin('import', { file: { url: 'u', size: 5 } }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/couldn't read/.test(text(i)));
  } finally { global.fetch = realFetch; }
});
await t('scores: adjust (with a negative fix) and reset behind a confirmation button', async () => {
  enableAll(); const m = { id: 'adj1' }; let i = admin('adjust', { member: m, points: 5, board: 'trivia' }, { group: 'scores' }); await cmds.engage.execute(i); assert.ok(/\+5/.test(text(i))); assert.strictEqual(state.leaderboard({ board: 'trivia' })[0].points, 5);
  i = admin('adjust', { member: m, points: -2 }, { group: 'scores' }); await cmds.engage.execute(i); assert.strictEqual(state.leaderboard({ board: 'all' })[0].points, 3, 'combined board = trivia 5 + brain -2'); assert.strictEqual(state.leaderboard({ board: 'trivia' })[0].points, 5, 'the trivia board is unaffected'); assert.strictEqual(state.rankOf('adj1', { board: 'trivia' }).points, 5);
  const { EventEmitter } = require('events'); const col = new EventEmitter(); i = admin('reset', { scope: 'all' }, { group: 'scores' }); i.collector = col; col.stop = () => {}; await cmds.engage.execute(i);
  assert.ok(/permanently deletes/.test(i.replies[0].content) && i.replies[0].components.length === 1); assert.strictEqual(state.leaderboard({ board: 'trivia' }).length, 1, 'nothing deleted before confirming');
  const press = (id, uid) => { const b = { customId: id, user: { id: uid }, updates: [], replies: [], update: async p => b.updates.push(p), reply: async p => b.replies.push(p) }; col.emit('collect', b); return b; };
  const stranger = press('unai_eng_yes', 'intruder'); await new Promise(r => setTimeout(r, 5)); assert.ok(/belongs to someone else/.test(stranger.replies[0].content)); assert.strictEqual(state.leaderboard({ board: 'trivia' }).length, 1);
  const yes = press('unai_eng_yes', i.user.id); await new Promise(r => setTimeout(r, 5)); assert.ok(/Removed \d+ score/.test(yes.updates[0].content)); assert.strictEqual(state.leaderboard({ board: 'all' }).length, 0);
});


console.log('TUN content from your documents: provenance, status, extraction, audit');
const extractor = require(path + 'engagement/extractor');
const forms = require(path + 'engagement/contentForms');
const { EventEmitter } = require('events');
const addDoc = ({ title, content, visibility = 'members_only', status = 'approved', version = '1.0' }) =>
  Number(db.prepare("INSERT INTO documents (title, category, visibility, status, version, content) VALUES (?, 'constitution', ?, ?, ?, ?)").run(title, visibility, status, version, content).lastInsertRowid);
const addVersion = (docId, version, content) => db.prepare('INSERT INTO document_versions (document_id, version, content) VALUES (?, ?, ?)').run(docId, version, content);
const wipeDocs = () => { db.prepare('DELETE FROM document_versions').run(); db.prepare('DELETE FROM documents').run(); };
// A FICTIONAL document used only by the tests; nothing here is about TUN.
const SAMPLE = `CONSTITUTION OF THE EXAMPLE UNION
Table of Contents
Article IV — The Secretary-General
The Secretary-General shall be elected by the Assembly for a term of six months.
The Secretary-General is responsible for representing the Union in foreign affairs and for signing treaties
approved by the Council.
- A candidate must have been a member for at least 90 days.
Is this a question about the term of the Secretary-General?
Article V — Amendments
This constitution was ratified on 3 March 2021 and amended in 2023.
Amendments require a two-thirds majority of the Assembly.
click here https://example.com/constitution for more information about the constitution and its history
Short.
`;
const TERM = 'The Secretary-General shall be elected by the Assembly for a term of six months.';

await t('extractor proposes fact-like sentences with their heading and neighbours; skips headings, questions, boilerplate, links and fragments; re-joins wrapped lines', () => {
  const c = extractor.candidates(SAMPLE); const texts = c.map(x => x.text);
  assert.ok(texts.includes(TERM)); assert.ok(texts.some(x => x.startsWith('The Secretary-General is responsible for representing the Union in foreign affairs and for signing treaties approved by the Council.')), 'wrapped line re-joined');
  assert.ok(texts.includes('A candidate must have been a member for at least 90 days.')); assert.ok(texts.includes('This constitution was ratified on 3 March 2021 and amended in 2023.')); assert.ok(texts.includes('Amendments require a two-thirds majority of the Assembly.'));
  for (const bad of ['Table of Contents', 'Short.', 'CONSTITUTION OF THE EXAMPLE UNION']) assert.ok(!texts.includes(bad), bad);
  assert.ok(!texts.some(x => /\?$/.test(x) || /https?:/.test(x)), 'no questions or links'); const term = c.find(x => x.text === TERM);
  assert.strictEqual(term.heading, 'Article IV — The Secretary-General'); assert.ok(/responsible for representing/.test(term.after)); assert.deepStrictEqual(c.map(x => x.index), [...c.map(x => x.index)].sort((a, b) => a - b), 'in document order');
  assert.deepStrictEqual(extractor.candidates('Nothing useful here.\nJust some words.'), []);
});
await t('documents on offer: only approved/archived ones every member may read, unless restricted ones are explicitly requested; older versions are offered as "superseded"', () => {
  wipeDocs(); const pub = addDoc({ title: 'Public Charter', content: SAMPLE, visibility: 'public', version: '2.0' }); addVersion(pub, '1.0', 'The old term was one year.');
  const mem = addDoc({ title: 'Members Handbook', content: SAMPLE }); const gov = addDoc({ title: 'Government Notes', content: SAMPLE, visibility: 'government' }); addDoc({ title: 'Draft Policy', content: SAMPLE, status: 'pending' });
  const old = addDoc({ title: 'Old Constitution', content: SAMPLE, status: 'archived', visibility: 'public' });
  assert.deepStrictEqual(extractor.listDocuments().map(d => d.title).sort(), ['Members Handbook', 'Old Constitution', 'Public Charter']);
  assert.deepStrictEqual(extractor.listDocuments({ includeRestricted: true }).map(d => d.title).sort(), ['Government Notes', 'Members Handbook', 'Old Constitution', 'Public Charter']);
  const { doc, sources } = extractor.sourcesFor(pub); assert.deepStrictEqual(sources.map(x => [x.scope, x.version, x.suggestedStatus]), [['current', '2.0', 'current'], ['version', '1.0', 'superseded']]); assert.strictEqual(doc.memberVisible, true);
  assert.strictEqual(extractor.sourcesFor(old).sources[0].suggestedStatus, 'historical'); assert.strictEqual(extractor.sourcesFor(gov).doc.memberVisible, false); assert.strictEqual(extractor.sourcesFor(99999).doc, null);
  assert.ok(!extractor.listDocuments({ search: 'Handbook' }).some(d => d.title === 'Public Charter'));
});

const pressDraft = (i, customId, userId = i.user.id, modal = null) => {
  const sub = { fields: { getTextInputValue: id => (modal ? modal[id] ?? '' : '') }, deferred: 0, deferUpdate: async function () { this.deferred++; } };
  const b = { customId, user: { id: userId }, replies: [], showModal: async m => { b.modal = m; }, awaitModalSubmit: async () => { if (!modal) throw new Error('closed'); return sub; }, deferUpdate: async () => {}, reply: async p => b.replies.push(p) };
  i.collector.emit('collect', b); return b;
};
const draftIt = (opts) => { const i = admin('draft', opts, { group: 'content' }); i.collector = new EventEmitter(); i.collector.stop = () => {}; return i; };
const tick = () => new Promise(r => setTimeout(r, 10));

await t('/engage content draft: you review each candidate; adding creates an item with its source, status, as-of and a fingerprint of the exact passage', async () => {
  resetGuild(); wipeDocs(); const docId = addDoc({ title: 'Example Constitution', content: SAMPLE, visibility: 'public', version: '3.1' });
  const i = draftIt({ document: String(docId) }); await cmds.engage.execute(i);
  const first = i.replies[0]; assert.ok(/Example Constitution/.test(first.content) && /current text \(v3\.1\)/.test(first.content) && /Suggested status: \*\*current\*\*/.test(first.content) && /Candidate \*\*1 of \d+\*\*/.test(first.content));
  assert.deepStrictEqual(first.components[0].d.components.map(b => b.d.customid), ['unai_dr_fact', 'unai_dr_trivia', 'unai_dr_prev', 'unai_dr_next', 'unai_dr_done']);
  const shown = /> (.+)/.exec(first.content)[1];
  let b = pressDraft(i, 'unai_dr_fact', i.user.id, { text: shown, meta: 'constitution | current | v3.1', source: 'Example Constitution — Article IV, v3.1' }); await tick();
  const m = b.modal.d.components; assert.strictEqual(m[0].d.components[0].d.value, shown, 'the form is pre-filled with the sentence'); assert.ok(/current/.test(m[1].d.components[0].d.value) && /Example Constitution/.test(m[2].d.components[0].d.value));
  const item = store.getByKey('c:1'); assert.strictEqual(item.feature, 'fact'); assert.strictEqual(item.data.text, shown); assert.strictEqual(item.data.status, 'current'); assert.strictEqual(item.data.as_of, 'v3.1');
  assert.deepStrictEqual([item.data.source_doc, item.data.source_scope, item.data.source_version, item.data.visibility], [docId, 'current', '3.1', 'public']); assert.ok(item.data.source_excerpt && item.data.source_hash.length === 16);
  assert.ok(/Added `c:1` as fact/.test(i.edits.at(-1).content) && /Candidate \*\*2 of/.test(i.edits.at(-1).content), 'moves on to the next candidate');
  b = pressDraft(i, 'unai_dr_trivia', i.user.id, { question: 'For how long is the Secretary-General elected?', answers: 'six months\n6 months', explanation: shown, meta: 'constitution | medium | current | v3.1', source: 'Example Constitution — Article IV, v3.1' }); await tick();
  assert.ok(/Added `c:2` as trivia/.test(i.edits.at(-1).content)); assert.strictEqual(store.getByKey('c:2').data.answers[0], 'six months');
  pressDraft(i, 'unai_dr_next'); await tick(); assert.ok(/Candidate \*\*\d+ of/.test(i.edits.at(-1).content)); pressDraft(i, 'unai_dr_prev'); await tick();
  b = pressDraft(i, 'unai_dr_fact', i.user.id, { text: 'x', meta: 'tun | current', source: 'Doc' }); await tick(); assert.ok(/Not added: The fact is too short/.test(i.edits.at(-1).content), 'invalid items are refused with the reason, nothing is saved');
  assert.strictEqual(store.counts('fact').custom, 1);
  const stranger = pressDraft(i, 'unai_dr_next', 'intruder'); await tick(); assert.ok(/belongs to someone else/.test(stranger.replies[0].content));
  pressDraft(i, 'unai_dr_done'); await tick(); assert.ok(/Finished\. Added 2 items/.test(i.edits.at(-1).content));
});
await t('drafting from an OLDER version records it as superseded history, with that version as the source', async () => {
  resetGuild(); wipeDocs(); const docId = addDoc({ title: 'Charter', content: 'The current term is one year for every officer.', visibility: 'public', version: '2.0' });
  addVersion(docId, '1.0', 'The Treasurer shall serve a term of three months before standing for re-election.');
  const i = draftIt({ document: `${docId}:1.0` }); await cmds.engage.execute(i); assert.ok(/older version v1\.0 \(superseded\)/.test(i.replies[0].content) && /Suggested status: \*\*superseded\*\*/.test(i.replies[0].content));
  pressDraft(i, 'unai_dr_fact', i.user.id, { text: 'Under version 1.0 of the charter the Treasurer served a term of three months (since replaced).', meta: 'constitution | superseded | v1.0', source: 'Charter v1.0' }); await tick();
  const it = store.getByKey('c:1'); assert.deepStrictEqual([it.data.status, it.data.source_scope, it.data.source_version], ['superseded', 'version', '1.0']); assert.ok(/superseded/.test(render.badge(it.data)) || /Superseded/.test(render.badge(it.data)));
});
await t('restricted documents are refused by default; allowed only with an explicit opt-in that warns the content becomes public; missing documents are handled', async () => {
  resetGuild(); wipeDocs(); const gov = addDoc({ title: 'Government Only', content: SAMPLE, visibility: 'government' });
  let i = draftIt({ document: String(gov) }); await cmds.engage.execute(i); assert.ok(/not visible to every member/.test(text(i)) && i.replies[0].flags === 64 && !i.replies[0].components);
  i = draftIt({ document: String(gov), include_restricted: true }); await cmds.engage.execute(i); assert.ok(/not visible to all members; what you add becomes public/.test(i.replies[0].content));
  i = draftIt({ document: '99999' }); await cmds.engage.execute(i); assert.ok(/could not find that document/.test(text(i))); i = draftIt({ document: `${gov}:9.9`, include_restricted: true }); await cmds.engage.execute(i); assert.ok(/could not find that version/.test(text(i)));
  wipeDocs(); const empty = addDoc({ title: 'Empty', content: 'Nothing useful here.', visibility: 'public' }); i = draftIt({ document: String(empty) }); await cmds.engage.execute(i); assert.ok(/could not find any fact-like sentences/.test(text(i)));
  const got = []; await cmds.engage.autocomplete({ options: { getFocused: () => ({ name: 'document', value: 'gov' }) }, respond: async c => got.push(...c) }); wipeDocs();
});
await t('document autocomplete lists current texts and older versions (restricted ones marked 🔒)', async () => {
  wipeDocs(); const a = addDoc({ title: 'Alpha Charter', content: SAMPLE, visibility: 'public', version: '2.0' }); addVersion(a, '1.0', 'old'); addDoc({ title: 'Alpha Secret', content: SAMPLE, visibility: 'government' });
  const got = []; await cmds.engage.autocomplete({ options: { getFocused: () => ({ name: 'document', value: 'alpha' }) }, respond: async c => got.push(...c) });
  assert.deepStrictEqual(got.map(g => g.value), [String(a), `${a}:1.0`, String(a + 1)]); assert.ok(got[1].name.includes('older v1.0 (superseded)') && got[2].name.includes('🔒') && got.every(g => g.name.length <= 100)); wipeDocs();
});

const makeSourced = (docId, extra = {}) => store.getByKey(store.addCustom('fact', { text: TERM, category: 'constitution', status: 'current', as_of: 'v1.0', source: 'Charter Art. IV', source_doc: docId, source_excerpt: TERM, source_scope: 'current', source_version: '1.0', source_hash: 'x', visibility: 'public', ...extra }, 'a').key);
await t('AUDIT: an item whose source passage changed is switched OFF and flagged; unrelated edits to the document do not matter', () => {
  resetGuild(); wipeDocs(); const doc = addDoc({ title: 'Charter', content: SAMPLE, visibility: 'public' }); const item = makeSourced(doc); const key = item.key;
  db.prepare('UPDATE documents SET content = ? WHERE id = ?').run(SAMPLE + '\nAn unrelated new paragraph about something else entirely.', doc);
  let r = store.auditSources(); assert.strictEqual(r.checked, 1); assert.strictEqual(r.stale.length, 0); assert.ok(store.pool('fact').some(i => i.key === key), 'still live');
  db.prepare('UPDATE documents SET content = ?, version = ? WHERE id = ?').run(SAMPLE.replace('six months', 'one year'), '1.1', doc);
  r = store.auditSources(); assert.deepStrictEqual(r.stale.map(x => x.key), [key]); assert.ok(/passage this was based on has changed/.test(r.stale[0].reason) && /v1\.1/.test(r.stale[0].reason));
  assert.ok(!store.pool('fact').some(i => i.key === key), 'no longer posted'); assert.strictEqual(store.getByKey(key).enabled, false); assert.deepStrictEqual(store.staleItems().map(i => i.key), [key]);
  assert.strictEqual(store.auditSources().checked, 0, 'switched-off items are not re-flagged every time');
});
await t('AUDIT: deleted or archived source documents and removed versions are caught; items with no source document are never touched', () => {
  resetGuild(); wipeDocs(); const gone = addDoc({ title: 'Gone', content: SAMPLE, visibility: 'public' }), arch = addDoc({ title: 'Arch', content: SAMPLE, visibility: 'public' }); const ver = addDoc({ title: 'Ver', content: 'new text', visibility: 'public', version: '2.0' }); addVersion(ver, '1.0', TERM);
  makeSourced(gone); makeSourced(arch); const vi = makeSourced(ver, { source_scope: 'version', source_version: '1.0' }); const manual = store.getByKey(store.addCustom('fact', { text: 'A manually written verified fact.', status: 'event', source: 'Minutes 2021-03' }, 'a').key);
  db.prepare('DELETE FROM documents WHERE id = ?').run(gone); db.prepare("UPDATE documents SET status = 'archived' WHERE id = ?").run(arch);
  let r = store.auditSources(); assert.deepStrictEqual(r.stale.map(x => x.reason.replace(/\.$/, '')).sort(), ['the source document is now archived', 'the source document was deleted']); assert.strictEqual(store.getByKey(vi.key).enabled, true, 'an archived-VERSION item stays valid while that version exists');
  db.prepare('DELETE FROM document_versions WHERE document_id = ?').run(ver); r = store.auditSources(); assert.ok(/version 1\.0 of the source document no longer exists/.test(r.stale[0].reason)); assert.strictEqual(store.getByKey(manual.key).enabled, true);
});
await t('re-checking: switching a flagged item back on confirms it (fingerprint refreshed, flag cleared); an edited item stops tracking the old sentence', () => {
  resetGuild(); wipeDocs(); const doc = addDoc({ title: 'Charter', content: SAMPLE, visibility: 'public' }); const item = makeSourced(doc);
  db.prepare('UPDATE documents SET content = ? WHERE id = ?').run(SAMPLE.replace('six months', 'one year'), doc); store.auditSources(); assert.ok(store.getByKey(item.key).data.stale);
  assert.ok(store.updateCustom(Number(item.key.slice(2)), { text: 'The Secretary-General shall be elected by the Assembly for a term of one year.', category: 'constitution', status: 'current', source: 'Charter Art. IV (v1.1)' }).ok);
  assert.strictEqual(store.getByKey(item.key).data.source_doc, doc, 'editing keeps the link to the source document'); assert.ok(store.setEnabled(item.key, true));
  const after = store.getByKey(item.key); assert.strictEqual(after.enabled, true); assert.strictEqual(after.data.stale, undefined); assert.strictEqual(after.data.source_excerpt, undefined); assert.strictEqual(after.data.source_hash, store.hashOf(SAMPLE.replace('six months', 'one year')));
  assert.strictEqual(store.auditSources().stale.length, 0);
});
await t('the scheduler audits once a day and /engage content audit + status report what needs re-checking', async () => {
  resetGuild(); wipeDocs(); const doc = addDoc({ title: 'Charter', content: SAMPLE, visibility: 'public' }); const item = makeSourced(doc);
  const ch = mkChannel('500100000000000001'); set('engage_enabled', 'true'); set('engage_channel_id', '500100000000000001'); const guild = mkGuild({ '500100000000000001': ch });
  await scheduler.tickGuild(guild, { now: T0 }); db.prepare('UPDATE documents SET content = ? WHERE id = ?').run(SAMPLE.replace('six months', 'one year'), doc);
  await scheduler.tickGuild(guild, { now: T0 + 5 * MIN }); assert.strictEqual(store.getByKey(item.key).enabled, true, 'already audited today');
  await scheduler.tickGuild(guild, { now: T0 + 25 * H }); assert.strictEqual(store.getByKey(item.key).enabled, false, 'next day: switched off');
  let i = admin('status', {}); await cmds.engage.execute(i); assert.ok(/1 item switched off/.test(i.replies[0].embeds[0].d.description));
  i = admin('audit', {}, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/Nothing newly out of date/.test(text(i)) && /still waiting for your re-check/.test(text(i)));
  i = admin('list', { feature: 'fact' }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/🔄/.test(text(i)));
  db.prepare('UPDATE documents SET content = ? WHERE id = ?').run(SAMPLE, doc); store.setEnabled(item.key, true); i = admin('audit', {}, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/Checked \*\*1\*\*/.test(text(i)) && /Nothing newly/.test(text(i)));
});

console.log('Own content first, status badges, forms');
await t('OWN content is favoured: own_percent of posts come from your content; general can be switched off; empty pools fall back sensibly', () => {
  resetGuild(); const own = ['Our own fact number one, verified.', 'Our own fact number two, verified.'].map(x => store.addCustom('fact', { text: x, status: 'event', source: 'Doc' }, 'a').key);
  set('engage_fact_own_percent', 70); const roll = v => store.pick('fact', { rng: seq(v, 0) });
  assert.strictEqual(roll(0.1).source, 'custom'); assert.strictEqual(roll(0.69).source, 'custom'); assert.strictEqual(roll(0.9).source, 'builtin');
  set('engage_fact_own_percent', 100); assert.strictEqual(roll(0.99).source, 'custom'); set('engage_fact_own_percent', 0); assert.strictEqual(roll(0.0).source, 'builtin', '0% = general only');
  set('engage_fact_own_percent', 70); set('engage_fact_general_enabled', 'false'); for (let n = 0; n < 20; n++) assert.strictEqual(store.pick('fact').source, 'custom');
  own.forEach(k => store.setEnabled(k, false)); assert.strictEqual(store.pick('fact'), null, 'general off and nothing of your own: nothing is invented'); set('engage_fact_general_enabled', 'true'); assert.strictEqual(store.pick('fact').source, 'builtin');
  assert.strictEqual(settings.get('engage_fact_own_percent'), 70); resetGuild(); assert.strictEqual(settings.get('engage_fact_own_percent'), 80, 'facts default to 80% own content'); assert.strictEqual(settings.get('engage_joke_own_percent'), 70);
  for (let n = 0; n < 5; n++) store.addCustom('joke', { text: `Our own joke number ${n}, friendly.`, category: 'tun' }, 'a'); let ownHits = 0; for (let n = 0; n < 400; n++) if (store.pick('joke').source === 'custom') ownHits++; assert.ok(ownHits > 240 && ownHits < 320, `about 70% (${ownHits}/400)`);
});
await t('own items are not repeated back-to-back even in a small pool', () => {
  resetGuild(); set('engage_fact_own_percent', 100); const keys = ['A', 'B', 'C'].map(n => store.addCustom('fact', { text: `Own fact ${n}, verified well.`, status: 'event', source: 'Doc' }, 'a').key); let prev = null;
  for (let n = 0; n < 30; n++) { const it = store.pick('fact'); assert.notStrictEqual(it.key, prev); store.recordPosted('fact', it.key); prev = it.key; }
  assert.strictEqual(new Set(keys).size, 3);
});
await t('every TUN fact and trivia question must carry a source and one of the five statuses; as-of and document links are optional', () => {
  const v = (f, x) => store.validate(f, x);
  assert.ok(v('fact', { text: 'A verifiable fact about the Union.', source: 'Doc §1', status: 'current' }).ok); assert.ok(!v('fact', { text: 'A verifiable fact about the Union.', status: 'current' }).ok); assert.ok(!v('fact', { text: 'A verifiable fact about the Union.', source: 'Doc §1' }).ok);
  for (const st of store.STATUSES) assert.ok(v('trivia', { question: 'A question about the Union?', answers: 'x', source: 'Doc', status: st }).ok, st); assert.deepStrictEqual(store.STATUSES, ['current', 'event', 'historical', 'superseded', 'proposed']);
  assert.ok(!v('trivia', { question: 'A question about the Union?', answers: 'x', source: 'Doc', status: 'maybe' }).ok); assert.ok(!v('trivia', { question: 'A question about the Union?', answers: 'x', status: 'current' }).ok);
  assert.strictEqual(v('fact', { text: 'A verifiable fact about the Union.', note: 'Old-style note', status: 'event' }).data.source, 'Old-style note', 'older exports with "note" still import');
  assert.ok(v('challenge', { question: 'A hypothetical puzzle question?', answers: 'x' }).ok, 'puzzles need no source'); assert.ok(!v('fact', { text: 'A verifiable fact about the Union.', source: 'D', status: 'current', source_doc: 'abc' }).ok);
});
await t('status badges: current, event, historical, superseded and proposed are shown so history is never read as policy; the source is shown with the fact and at the reveal', () => {
  const mk = (status, as_of = '') => ({ key: 'c:1', category: 'constitution', data: { text: 'Some TUN fact text here.', status, as_of, source: 'Charter Art. IV, v2' } });
  const text = status => render.badge(mk(status, '2026-01').data);
  assert.strictEqual(text('current'), '✅ Current · as of 2026-01'); assert.ok(/Historical event/.test(text('event')) && /^📜 Historical/.test(text('historical')) && /Superseded — no longer in force/.test(text('superseded')) && /Proposed — never formally adopted/.test(text('proposed')));
  const e = render.factEmbed(mk('proposed')).d; assert.ok(e.fields.some(f => f.name === 'Status' && /never formally adopted/.test(f.value)) && /Source: Charter Art\. IV, v2/.test(e.footer.text));
  const general = render.factEmbed(store.BUILTIN.fact[0]).d; assert.ok(!general.fields && /Source: /.test(general.footer.text), 'built-in general facts show their source note, no status');
  const q = store.getByKey(store.addCustom('trivia', { question: 'Which office did the old charter create?', answers: 'x', source: 'Old Charter §3', status: 'superseded', as_of: 'v1.0', explanation: 'It was replaced later.' }, 'a').key);
  const ev = play.openEvent({ feature: 'trivia', item: q, kind: 'personal', ownerId: 'u', now: T0 }); const qm = render.questionMessage({ eventId: ev.id, snapshot: ev.snapshot, kind: 'personal' });
  assert.ok(qm.embeds[0].d.fields.some(f => f.name === 'Status' && /Superseded/.test(f.value) && /v1\.0/.test(f.value)), 'status is visible while the question is open');
  assert.ok(!JSON.stringify(qm).includes('Old Charter'), 'the source is held back until the answer is revealed');
  const rv = render.revealMessage({ snapshot: ev.snapshot, solvers: [], participants: 0 }).embeds[0].d; assert.ok(rv.fields.some(f => f.name.includes('Source') && /Old Charter §3/.test(f.value) && /Superseded/.test(f.value)));
  play.submitAnswer({ eventId: ev.id, userId: 'u', text: 'x', now: T0 + 1000 }); const pr = interactions.describe({ status: 'correct', points: 1, event: state.getEvent(ev.id) });
});
await t('forms: fact and trivia ask for source and status; a trivia "choices:" line makes buttons; editing keeps the document link', () => {
  const f = forms.buildForm('fact', 'id', null, { category: 'tun', data: { text: 'Prefilled.', status: 'event', as_of: 'v2', source: 'Doc' } }).d.components; assert.strictEqual(f.length, 3);
  assert.strictEqual(f[1].d.components[0].d.value, 'tun | event | v2'); assert.strictEqual(f[2].d.components[0].d.required, true);
  const g = forms.buildForm('trivia', 'id').d.components; assert.strictEqual(g.length, 5); assert.ok(/Source/.test(g[4].d.components[0].d.label) && /Status/.test(g[3].d.components[0].d.label));
  const read = (feature, v) => forms.readForm(feature, { getTextInputValue: id => v[id] ?? '' });
  assert.deepStrictEqual(read('fact', { text: 'T', meta: 'constitution | superseded | v1 | extra', source: 'S' }), { text: 'T', category: 'constitution', status: 'superseded', as_of: 'v1 | extra', source: 'S' });
  const tr = read('trivia', { question: 'Q', answers: 'choices:\nRight\nWrong 1\nWrong 2', explanation: 'E', meta: 'institutions | hard | current | v3', source: 'Constitution' }); assert.deepStrictEqual([tr.choices, tr.answers, tr.status, tr.as_of, tr.difficulty], [['Right', 'Wrong 1', 'Wrong 2'], undefined, 'current', 'v3', 'hard']);
  assert.deepStrictEqual(read('trivia', { question: 'Q', answers: 'a\nb', meta: 'x | easy | event', source: 'S' }).answers, ['a', 'b']);
  assert.strictEqual(forms.buildForm('trivia', 'id', { category: 'tun', data: { choices: ['A', 'B'], difficulty: 'easy', status: 'current', source: 'S' } }).d.components[1].d.components[0].d.value, 'choices:\nA\nB');
});
await t('/engage status shows how much of each activity is YOUR content versus general', async () => {
  resetGuild(); set('engage_enabled', 'true'); store.addCustom('fact', { text: 'Our own fact for the status test.', status: 'event', source: 'Doc' }, 'a'); set('engage_joke_general_enabled', 'false');
  const i = admin('status', {}); await cmds.engage.execute(i); const d = i.replies[0].embeds[0].d.description; assert.ok(/Did You Know\?\*\* — 59 items active: \*\*1 yours\*\* \+ 58 general · yours 80% of posts/.test(d), d.slice(0, 600)); assert.ok(/\(general OFF\)/.test(d));
});

console.log('Built-in content additions');
await t('new built-in content is valid and accurate: scenario puzzles recomputed, hypothetical ones labelled, new categories used', () => {
  assert.ok(store.BUILTIN.joke.length >= 86 && store.BUILTIN.word.length >= 72 && store.BUILTIN.challenge.length >= 78);
  for (const c of ['tun']) assert.ok(store.BUILTIN.joke.filter(j => j.category === c).length >= 8); for (const c of ['administrative', 'economic', 'military']) assert.ok(store.BUILTIN.word.filter(w => w.category === c).length >= 8, c);
  for (const c of ['economics', 'governance', 'military', 'strategy']) assert.ok(store.BUILTIN.challenge.some(x => x.category === c), c);
  const q = start => store.BUILTIN.challenge.find(c => c.data.question.includes(start)).data; const ok = (start, v) => assert.ok(answers.matches(String(v), q(start).answers), `${start} -> ${v}`);
  ok('starts at 50,000', (100000 - 50000) / 2500); ok('collects a 10% tax from 80 members', 80 * 2000 * 0.10); ok('council of 24 needs at least a two-thirds', Math.ceil((24 * 2) / 3));
  ok('quorum is defined as more than half of a 30-member', Math.floor(30 / 2) + 1); ok('attacker commits 14 units', 14 * 3); ok('Alliances A, B and C each have', 2);
  assert.ok(Math.abs(1.2 * 0.8 - 0.96) < 1e-9 && q('rises by 20%').choices[0] === '4% lower'); assert.strictEqual(q('Two alliances each choose once').answers.includes('2'), true); const coopTotal = 3 + 3, defectTotal = 1 + 1; assert.ok(5 > 3 && 1 > 0 && defectTotal === 2 && coopTotal === 6);
  assert.strictEqual(q('Alliance X has a mutual-defence pact with Y').choices[0], 'Only Y');
  for (const c of store.BUILTIN.challenge.filter(c => ['economics', 'governance'].includes(c.category) || /Alliance|alliance|council|Council|assembly/.test(c.data.question))) if (/Hypothetical|price rises|Two alliances/.test(c.data.question) === false && c.category !== 'general') assert.fail('unlabelled scenario: ' + c.key);
  for (const w of store.BUILTIN.word.filter(w => ['administrative', 'economic', 'military'].includes(w.category))) { const d = w.data; assert.ok(d.pron && d.definition.length > 20 && d.example.toLowerCase().includes(d.word.toLowerCase().split(' ')[0].slice(0, 6)), d.word); }
});
await t('/joke category:tun works and TUN jokes carry no factual claims (no dates, figures or named policies)', async () => {
  enableAll(); const i = mkInteraction({ opts: { category: 'tun' } }); await cmds.joke.execute(i); assert.ok(i.replies[0].embeds[0].d.footer.text === 'Tun' || /Tun|TUN/i.test(i.replies[0].embeds[0].d.footer.text));
  for (const j of store.BUILTIN.joke.filter(j => j.category === 'tun')) assert.ok(!/\d/.test(j.data.text), j.data.text);
});
await t('the import template is valid once its example flag is removed (so it teaches the right format), and is skipped as shipped', () => {
  const tpl = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'docs', 'engagement-content-template.json'), 'utf8'));
  resetGuild(); const asShipped = store.importItems(tpl, 'a'); assert.strictEqual(asShipped.added, 0); assert.strictEqual(asShipped.skipped.length, tpl.items.length);
  for (const it of tpl.items) { const copy = { ...it }; delete copy._example; const r = store.validate(copy.feature, copy); assert.ok(r.ok, `${copy.feature}/${copy.category}: ${r.error}`); }
  assert.deepStrictEqual([...new Set(tpl.items.filter(i => i.feature === 'fact').map(i => i.status))].sort(), ['current', 'event', 'proposed', 'superseded']);
});
await t('documents are per server: another server cannot see or draft from this server\'s documents', async () => {
  wipeDocs(); addDoc({ title: 'Only Here', content: SAMPLE, visibility: 'public' }); assert.strictEqual(extractor.listDocuments().length, 1);
  db.runInGuild(G2, () => { assert.strictEqual(extractor.listDocuments({ includeRestricted: true }).length, 0); assert.strictEqual(extractor.sourcesFor(1).doc, null); assert.deepStrictEqual(store.auditSources(), { checked: 0, stale: [] }); }); wipeDocs();
});

console.log('Multiple servers');
await t('every server has its own content, settings, schedule, scores and events; one server never affects another', async () => {
  enableAll(); store.addCustom('joke', { text: 'A joke that belongs to server one.', category: 'tech' }, 'a'); state.award({ userId: 'S', feature: 'challenge', points: 7, awardKey: 'g1' });
  const ev1 = play.openEvent({ feature: 'challenge', item: mkChoice(), kind: 'public', channelId: '500100000000000000' }); state.setState('next:joke', 123);
  await db.runInGuild(G2, async () => {
    assert.strictEqual(settings.get('engage_enabled'), false, 'a new server starts with everything off'); assert.strictEqual(store.counts('joke').custom, 0); assert.deepStrictEqual(state.leaderboard({}), []);
    assert.strictEqual(state.openPublicEvent('challenge'), null); assert.strictEqual(state.getState('next:joke'), null); assert.strictEqual(state.getEvent(ev1.id), null, 'event ids are per server');
    set('engage_enabled', 'true'); set('engage_joke_enabled', 'true'); state.award({ userId: 'S', feature: 'challenge', points: 1, awardKey: 'g1' });
    const ch = mkChannel('600100000000000000'); set('engage_channel_id', '600100000000000000'); set('engage_quiet_enabled', 'false'); const g2 = mkGuild({ '600100000000000000': ch }, G2); await dueNow(g2, ['joke'], T0); assert.strictEqual((await scheduler.tickGuild(g2, { now: T0 })).posted, 'joke');
    const i = mkInteraction({ userId: 'S' }); await cmds.joke.execute(i); assert.ok(i.replies[0].embeds);
  });
  assert.strictEqual(state.leaderboard({})[0].points, 7); assert.strictEqual(state.getState('next:joke'), '123'); assert.strictEqual(store.counts('joke').custom, 1);
  const r = await pressButton(`eng:a:${ev1.id}:${ev1.snapshot.correctIndex}`, 'S'); assert.ok(/Correct/.test(r.replies[0].content));
  await db.runInGuild(G2, async () => { const r2 = await pressButton(`eng:a:${ev1.id}:0`, 'S'); assert.ok(/no longer available/.test(r2.replies[0].content), 'a button from one server does nothing in another'); });
});

console.log(`\n${passed} passed`);
})();
