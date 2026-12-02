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
    const v = store.validate(f, { ...it.data, category: it.category }); assert.ok(v.ok, `${it.key}: ${v.error}`); assert.ok(!keys.has(it.key)); keys.add(it.key);
    assert.ok(store.CATEGORIES[f].includes(it.category), `${it.key} category ${it.category}`);
  }
  assert.ok(store.BUILTIN.joke.length >= 60 && store.BUILTIN.challenge.length >= 60 && store.BUILTIN.fact.length >= 50 && store.BUILTIN.word.length >= 40);
});
await t('no duplicate jokes, questions, facts or words; every category is represented', () => {
  for (const [f, get] of [['joke', d => d.text], ['challenge', d => d.question], ['fact', d => d.text], ['word', d => d.word]]) {
    const seen = new Set(); for (const it of store.BUILTIN[f]) { const k = get(it.data).toLowerCase(); assert.ok(!seen.has(k), `${f} duplicate: ${k}`); seen.add(k); }
  }
  for (const f of ['joke', 'fact', 'word']) for (const c of store.CATEGORIES[f]) assert.ok(store.BUILTIN[f].some(i => i.category === c), `${f}/${c} has no items`);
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
  ok('fact', { text: 'A verified test fact about something.', category: 'history', note: 'src' });
  ok('word', { word: 'quorum', pos: 'noun', definition: 'A minimum number present.', example: 'We had a quorum.', category: 'political' });
  const tk = ok('trivia', { question: 'Which institution handles X?', answers: 'The Assembly\nAssembly', explanation: 'Because.', difficulty: 'easy', category: 'institutions', context: 'As of the current constitution' });
  const ck = ok('challenge', { question: 'Pick the right one?', choices: 'Right\nWrong\nAlso wrong', difficulty: 'medium', category: 'logic' });
  assert.strictEqual(store.pool('trivia').length, 1); assert.strictEqual(store.getByKey(tk).data.context, 'As of the current constitution');
  for (const bad of [{ feature: 'joke', x: { text: 'x' } }, { feature: 'trivia', x: { question: 'A long enough question?' } }, { feature: 'trivia', x: { question: 'A long enough question?', choices: 'only one' } },
    { feature: 'trivia', x: { question: 'A long enough question?', choices: 'a\nA' } }, { feature: 'challenge', x: { question: 'A long enough question?', answers: 'x', difficulty: 'impossible' } },
    { feature: 'joke', x: { text: 'A fine joke here.', category: 'Bad Cat!' } }, { feature: 'word', x: { word: 'a', definition: 'b' } }, { feature: 'nope', x: {} }])
    assert.ok(!store.addCustom(bad.feature, bad.x, 'a').ok, JSON.stringify(bad));
  assert.ok(store.updateCustom(Number(jk.slice(2)), { text: 'An edited joke text here.', category: 'tech' }).ok); assert.strictEqual(store.getByKey(jk).category, 'tech');
  assert.ok(store.setEnabled(jk, false)); assert.ok(!store.pool('joke').some(i => i.key === jk));
  const b = store.BUILTIN.joke[0].key; assert.ok(store.setEnabled(b, false)); assert.ok(!store.pool('joke').some(i => i.key === b)); assert.ok(store.setEnabled(b, true)); assert.ok(store.pool('joke').some(i => i.key === b));
  assert.ok(!store.setEnabled('b:joke:zzz', false)); assert.ok(store.removeCustom(Number(ck.slice(2)))); assert.ok(!store.removeCustom(9999));
});
await t('export/import round-trips; example and invalid entries are skipped and reported; size is capped', () => {
  resetGuild(); store.addCustom('joke', { text: 'Roundtrip joke number one.', category: 'tech' }, 'a'); const ex = store.exportCustom(); assert.strictEqual(ex.items.length, 1);
  resetGuild(); const r = store.importItems({ items: [...ex.items, { _example: true, feature: 'joke', text: 'EXAMPLE joke text here' }, { feature: 'fact', text: 'short' }, null, { feature: 'trivia', question: 'Imported question text?', answers: ['yes'], category: 'tun', difficulty: 'hard', context: 'Historical: founding era', enabled: false }] }, 'a');
  assert.strictEqual(r.added, 2); assert.strictEqual(r.skipped.length, 3); assert.strictEqual(store.pool('trivia').length, 0, 'imported as switched off'); assert.strictEqual(store.counts('trivia').custom, 1);
  assert.ok(!store.importItems({ items: new Array(501).fill({}) }, 'a').ok); assert.ok(!store.importItems({ nope: 1 }, 'a').ok);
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
  const mk = n => store.getByKey(store.addCustom('trivia', { question: `Trivia question number ${n}?`, answers: [`ans${n}`], difficulty: 'medium', category: 'tun', context: 'Current' }, 'a').key);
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
  for (let n = 1; n <= 3; n++) store.addCustom('trivia', { question: `TUN trivia question ${n}, what is it?`, choices: [`right${n}`, `wrong${n}a`, `wrong${n}b`], difficulty: 'easy', category: 'tun', context: 'Current constitution', explanation: `Because ${n}.` }, 'a');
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
  resetGuild(); let i = admin('add', { feature: 'trivia' }, { group: 'content', modal: { question: 'When was the alliance founded?', answers: 'TBD\nplaceholder', explanation: 'Historical record.', meta: 'tun | hard | Historical: founding', choices: '' } }); await cmds.engage.execute(i);
  assert.strictEqual(i.modals.length, 1); assert.ok(/Added \*\*trivia\*\* item `c:1`/.test(i.submitted.replies[0].content)); assert.strictEqual(store.getByKey('c:1').data.context, 'Historical: founding'); assert.strictEqual(store.getByKey('c:1').category, 'tun');
  i = admin('add', { feature: 'joke' }, { group: 'content', modal: { text: 'x', category: '' } }); await cmds.engage.execute(i); assert.ok(/Could not add it/.test(i.submitted.replies[0].content));
  i = admin('add', { feature: 'word' }, { group: 'content', modal: { word: 'quorum', posPron: 'noun | KWOR-um', definition: 'Minimum present.', example: 'We had a quorum.', category: 'political' } }); await cmds.engage.execute(i); assert.strictEqual(store.getByKey('c:2').data.pron, 'KWOR-um');
  i = admin('list', { feature: 'trivia' }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/yours: 1/.test(text(i)) && /c:1/.test(text(i)));
  i = admin('view', { key: 'c:1' }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/context:\*\* Historical: founding/.test(text(i))); i = admin('view', { key: 'b:joke:j001' }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/builtin/.test(text(i)));
  i = admin('edit', { id: 1 }, { group: 'content', modal: { question: 'When was the alliance founded (edited)?', answers: 'x', explanation: 'e', meta: 'tun | easy | Current', choices: '' } }); await cmds.engage.execute(i); assert.ok(/Updated `c:1`/.test(i.submitted.replies[0].content)); assert.strictEqual(store.getByKey('c:1').data.difficulty, 'easy');
  i = admin('edit', { id: 99 }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/No custom item/.test(text(i)));
  i = admin('switch', { key: 'b:joke:j001', enabled: false }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/now \*\*off\*\*/.test(text(i))); i = admin('switch', { key: 'zzz', enabled: false }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/No item/.test(text(i)));
  i = admin('remove', { id: 2 }, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/Deleted/.test(text(i)));
});
await t('content export (file) and import (file download is stubbed): imported items join the pools', async () => {
  resetGuild(); store.addCustom('joke', { text: 'Exportable joke for the test.', category: 'tech' }, 'a');
  let i = admin('export', {}, { group: 'content' }); await cmds.engage.execute(i); assert.ok(/unai-engagement-content\.json/.test(JSON.stringify(i.replies[0].files[0])) || i.replies[0].files.length === 1);
  const payload = JSON.stringify({ items: [{ feature: 'trivia', question: 'Imported TUN question here?', answers: ['yes'], category: 'tun', difficulty: 'easy', context: 'Current' }, { _example: true, feature: 'joke', text: 'EXAMPLE ENTRY' }] });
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
