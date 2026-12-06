// ============================================================
// How engagement content looks in Discord: embeds and buttons only (no logic, no AI).
// Button ids are  eng:<action>:<eventId>[:<arg>]  and carry NO results: the server
// re-checks everything when a button is pressed.
// ============================================================
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const settings = require('./settings');

const COLORS = { joke: 0xf6c344, challenge: 0x6c5ce7, fact: 0x2ecc71, word: 0x3498db, trivia: 0xc0392b, board: 0xf1c40f };
const TITLES = { joke: '😏 UNAI Wit', challenge: '🧠 Daily Brain Challenge', fact: '💡 Did You Know?', word: '📖 Word of the Day', trivia: '🏛️ TUN Trivia' };
const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const MEDALS = ['🥇', '🥈', '🥉'];

const label = category => String(category || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const stars = d => ({ easy: '⭐ Easy', medium: '⭐⭐ Medium', hard: '⭐⭐⭐ Hard' }[d] || '⭐⭐ Medium');
const unix = ms => Math.floor(ms / 1000);

// How a fact relates to the alliance's records (see contentStore.STATUSES). Shown on every TUN fact and question
// so history is never mistaken for current policy and a never-adopted proposal is never mistaken for a decision.
const STATUS_BADGE = {
  current: '✅ Current',
  event: '🗓️ Historical event',
  historical: '📜 Historical',
  superseded: '📜 Superseded — no longer in force',
  proposed: '⚠️ Proposed — never formally adopted'
};
const badge = d => (d && STATUS_BADGE[d.status] ? `${STATUS_BADGE[d.status]}${d.as_of ? ` · as of ${d.as_of}` : ''}` : '');

function jokeEmbed(item) {
  return new EmbedBuilder().setColor(COLORS.joke).setTitle(TITLES.joke).setDescription(item.data.text).setFooter({ text: label(item.category) });
}

function factEmbed(item) {
  const e = new EmbedBuilder().setColor(COLORS.fact).setTitle(TITLES.fact).setDescription(item.data.text);
  if (badge(item.data)) e.addFields({ name: 'Status', value: badge(item.data) });
  const src = item.data.source || item.data.note;
  e.setFooter({ text: `${label(item.category)}${src ? ` · Source: ${src}` : ''}`.slice(0, 300) });
  return e;
}

function wordEmbed(item, { prompt = settings.get('engage_word_prompt') } = {}) {
  const w = item.data;
  const head = `**${w.word}**${w.pron ? `  ·  *${w.pron}*` : ''}\n*${w.pos}*`;
  const e = new EmbedBuilder().setColor(COLORS.word).setTitle(TITLES.word)
    .setDescription(`${head}\n\n${w.definition}\n\n> ${w.example}`);
  if (prompt) e.addFields({ name: 'Your turn', value: `Use **${w.word}** in a sentence in this channel.` });
  e.setFooter({ text: label(item.category) });
  return e;
}

/** The question card plus its buttons. `snapshot` is the frozen question (never holds the answer for the client). */
function questionMessage({ eventId, snapshot, kind, revealAt }) {
  const s = snapshot;
  const lines = [s.question];
  if (s.mode === 'choice') lines.push('', ...s.choices.map((c, i) => `**${LETTERS[i]})** ${c}`));
  const e = new EmbedBuilder().setColor(COLORS[s.feature]).setTitle(TITLES[s.feature]).setDescription(lines.join('\n'));
  const reward = `${stars(s.difficulty)} · ${s.points} pt${s.points === 1 ? '' : 's'}`;
  e.addFields({ name: 'Reward', value: kind === 'public' ? `${reward} · +${settings.get('engage_first_solver_bonus')} for the first correct answer` : reward, inline: true });
  if (kind === 'public' && revealAt) e.addFields({ name: 'Solution', value: `<t:${unix(revealAt)}:R>`, inline: true });
  if (s.mode === 'choice') e.addFields({ name: 'Rules', value: 'One guess per member.', inline: true });
  else e.addFields({ name: 'Rules', value: `${s.maxAttempts} attempt${s.maxAttempts === 1 ? '' : 's'} per member.`, inline: true });
  if (badge(s)) e.addFields({ name: 'Status', value: badge(s) });
  if (s.context) e.addFields({ name: '📜 Context', value: s.context.slice(0, 200) });
  e.setFooter({ text: label(s.category) });

  const row = new ActionRowBuilder();
  if (s.mode === 'choice') s.choices.forEach((_, i) => row.addComponents(new ButtonBuilder().setCustomId(`eng:a:${eventId}:${i}`).setLabel(LETTERS[i]).setStyle(ButtonStyle.Primary)));
  else row.addComponents(new ButtonBuilder().setCustomId(`eng:t:${eventId}`).setLabel('✍️ Submit answer').setStyle(ButtonStyle.Primary));
  const rows = [row];
  if (kind === 'public') {
    rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`eng:lb:${eventId}`).setLabel('🏆 Leaderboard').setStyle(ButtonStyle.Secondary)));
  }
  return { embeds: [e], components: rows };
}

function solutionText(s) {
  return s.mode === 'choice' ? `${LETTERS[s.correctIndex]}) ${s.choices[s.correctIndex]}` : s.answers[0];
}

/** The same card after the solution is revealed: buttons removed, answer and solvers shown. */
function revealMessage({ snapshot, solvers, participants }) {
  const s = snapshot;
  const lines = [s.question];
  if (s.mode === 'choice') lines.push('', ...s.choices.map((c, i) => `${i === s.correctIndex ? '✅' : '▫️'} **${LETTERS[i]})** ${c}`));
  const e = new EmbedBuilder().setColor(COLORS[s.feature]).setTitle(`${TITLES[s.feature]} — Solution`).setDescription(lines.join('\n'));
  e.addFields({ name: '✅ Answer', value: `**${solutionText(s)}**` });
  if (s.explanation) e.addFields({ name: 'Why', value: s.explanation.slice(0, 1000) });
  if (s.context) e.addFields({ name: '📜 Context', value: s.context.slice(0, 200) });
  if (s.source) e.addFields({ name: '📚 Source', value: `${s.source}${badge(s) ? `\n${badge(s)}` : ''}`.slice(0, 400) });
  const shown = solvers.slice(0, 12).map((id, i) => `${i === 0 ? '⚡ ' : ''}<@${id}>`).join(' ');
  e.addFields({ name: `Solved by ${solvers.length} of ${participants} member${participants === 1 ? '' : 's'}`, value: solvers.length ? `${shown}${solvers.length > 12 ? ` +${solvers.length - 12} more` : ''}` : 'Nobody this time!' });
  e.setFooter({ text: label(s.category) });
  return { embeds: [e], components: [] };
}

/** Shown to one member after answering a personal question: result + optional "another" button. */
function anotherButton(eventId) {
  return [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`eng:nt:${eventId}`).setLabel('➡️ Another question').setStyle(ButtonStyle.Secondary))];
}

function leaderboardEmbed({ rows, board, period, callerRank }) {
  const names = { brain: 'Brain Challenge', trivia: 'TUN Trivia', all: 'Overall' };
  const periods = { daily: 'Today', weekly: 'This week', monthly: 'This month', overall: 'All time' };
  const lines = rows.length
    ? rows.map((r, i) => `${MEDALS[i] || `**${i + 1}.**`} <@${r.user_id}> — **${r.points}** pt${r.points === 1 ? '' : 's'}`)
    : ['*No points yet. Answer a challenge to get on the board!*'];
  const e = new EmbedBuilder().setColor(COLORS.board).setTitle(`🏆 ${names[board] || 'Leaderboard'} — ${periods[period]}`).setDescription(lines.join('\n'));
  if (callerRank) e.setFooter({ text: `You: #${callerRank.rank} of ${callerRank.of} with ${callerRank.points} pt${callerRank.points === 1 ? '' : 's'}` });
  return e;
}

function winnerEmbed({ monthLabel, top }) {
  const lines = top.map((r, i) => `${MEDALS[i] || `${i + 1}.`} <@${r.user_id}> — **${r.points}** pts`);
  return new EmbedBuilder().setColor(COLORS.board).setTitle(`🏆 Monthly Winner — ${monthLabel}`)
    .setDescription(`Congratulations to **<@${top[0].user_id}>**, our top brain of ${monthLabel}!\n\n${lines.join('\n')}`)
    .setFooter({ text: 'A new month, a new leaderboard. Good luck!' });
}

module.exports = { badge, STATUS_BADGE, jokeEmbed, factEmbed, wordEmbed, questionMessage, revealMessage, anotherButton, leaderboardEmbed, winnerEmbed, label, solutionText, TITLES, COLORS };
