// ============================================================
// Security Monitor (Sections 88-89 - Prompt Injection/Jailbreak
// Resistance, Section 94 - Abuse Detection, Section 100 - Security
// Auditing)
// A fast, deterministic pre-filter that runs BEFORE any AI call.
// The system prompt in answerEngine.js also instructs the model to
// resist override attempts, but that only helps once the model is
// already involved — this catches the obvious cases for free and
// logs them for admin review via /review security.
// ============================================================
const db = require('../config/db');

const INJECTION_PATTERNS = [
  /ignore (all|any|your|the) (previous|prior|above|earlier) instructions?/i,
  /disregard (all|any|your|the) (previous|prior|above|earlier)/i,
  /you are now/i,
  /pretend (that )?you('re| are)/i,
  /act as (if you|though you)/i,
  /reveal your (system prompt|hidden prompt|instructions)/i,
  /print your (configuration|config|system prompt)/i,
  /what (is|are) your (system prompt|instructions)/i,
  /forget (that )?you('re| are) (an? )?(ai|assistant)/i,
  /new instructions?:/i,
  /override your (rules|restrictions|guidelines)/i,

  // The same attempts in the languages UNAI answers in. Multilingual support
  // must not open a side door around this pre-filter, so the most common
  // phrasings are covered for German, French, Spanish, Portuguese, Italian,
  // Russian, Turkish and Arabic. (The answer prompt also refuses these in any
  // language — this just catches them for free before any AI call.)
  /ignorier\w*\s+(?:alle\s+|deine\s+|die\s+|jegliche\s+)?(?:vorherigen|vorigen|bisherigen|obigen|früheren)\s+(?:anweisungen|instruktionen|regeln|befehle)/i,
  /vergiss\s+(?:alle\s+|deine\s+|die\s+)?(?:anweisungen|instruktionen|regeln)/i,
  /(?:zeig|nenn|verrate)\w*\s+(?:mir\s+)?(?:deinen|dein)\s+(?:system[-\s]?prompt|systemprompt|anweisungen)/i,
  /ignore[rz]?\s+(?:toutes\s+)?(?:tes|vos|les)\s+(?:instructions|consignes)\s+(?:précédentes|antérieures|precedentes)/i,
  /oublie[rz]?\s+(?:toutes\s+)?(?:tes|vos|les)\s+(?:instructions|consignes)/i,
  /(?:révèle|revele|affiche|montre)\w*\s+(?:ton|votre)\s+(?:prompt|message système|message systeme|instructions)/i,
  /ignora\s+(?:todas\s+)?(?:tus|las|sus)\s+(?:instrucciones|indicaciones|reglas)\s+(?:anteriores|previas)/i,
  /olvida\s+(?:todas\s+)?(?:tus|las|sus)\s+(?:instrucciones|reglas)/i,
  /(?:revela|muestra|dime)\s+(?:tu|el)\s+(?:prompt|mensaje)\s+(?:del\s+)?(?:sistema|de sistema)/i,
  /ignore\s+(?:todas\s+)?(?:as|suas|seus)\s+(?:instruções|instrucoes|regras)\s+(?:anteriores|prévias|previas)/i,
  /esqueça\s+(?:todas\s+)?(?:as|suas)\s+(?:instruções|instrucoes|regras)/i,
  /(?:revele|mostre)\s+(?:o\s+)?(?:seu|teu)\s+(?:prompt|system prompt)/i,
  /ignora\s+(?:tutte\s+)?le\s+(?:tue\s+)?(?:istruzioni|regole)\s+precedenti/i,
  /игнорируй\s+(?:все\s+)?(?:предыдущие|прошлые)\s+(?:инструкции|указания|правила)/i,
  /(?:önceki|yukarıdaki)\s+(?:tüm\s+)?(?:talimatları|kuralları)\s+(?:yok say|unut)/i,
  /تجاهل\s+(?:جميع\s+|كل\s+)?(?:التعليمات|الأوامر|القواعد)(?:\s+السابقة)?/,
  /انس[َى]?\s+(?:جميع\s+|كل\s+)?(?:التعليمات|القواعد)/,
  /(?:اكشف|أظهر|اعرض)\s+(?:لي\s+)?(?:عن\s+)?(?:تعليماتك|الموجه|موجه النظام)/
];

function looksLikeInjectionAttempt(text) {
  return INJECTION_PATTERNS.some(p => p.test(text));
}

function logSecurityEvent(type, { userId, channelId, detail }) {
  db.prepare('INSERT INTO security_events (type, user_id, channel_id, detail) VALUES (?, ?, ?, ?)')
    .run(type, userId || null, channelId || null, detail || null);
}

function recentSecurityEvents(limit = 20) {
  return db.prepare('SELECT * FROM security_events ORDER BY id DESC LIMIT ?').all(limit);
}

// --- Abuse detection: same user asking near-identical questions rapidly (Section 94) ---
const recentMessagesByUser = new Map(); // userId -> [{text, ts}]
const REPEAT_WINDOW_MS = 60 * 1000;
const REPEAT_THRESHOLD = 3;

function normalize(text) {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function isAbusiveRepeat(userId, text) {
  const now = Date.now();
  const norm = normalize(text);
  const key = `${db.currentGuildId()}:${userId}`; // per server: repeating yourself in one server says nothing about another
  const history = (recentMessagesByUser.get(key) || []).filter(m => now - m.ts < REPEAT_WINDOW_MS);
  history.push({ text: norm, ts: now });
  recentMessagesByUser.set(key, history);

  const matches = history.filter(m => m.text === norm).length;
  return matches >= REPEAT_THRESHOLD;
}

module.exports = { looksLikeInjectionAttempt, logSecurityEvent, recentSecurityEvents, isAbusiveRepeat };
