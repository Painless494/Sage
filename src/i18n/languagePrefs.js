// ============================================================
// Member language preferences
// Two independent settings per member, by design:
//   response_language    - the language UNAI answers THEM in.
//                          NULL = auto (match the language they write in).
//   translation_language - the default target for Translate Message
//                          and /translate. NULL = their Discord app
//                          language, then English.
// They default to the same value when a member picks a language
// with the default "both" scope, but either can be changed alone
// and neither reads the other at runtime.
// Stored data is deliberately minimal: Discord ID + language codes. A member's own
// choice follows them across servers, so it lives in the bot-wide database.
// ============================================================
const db = require('../config/db');
const languages = require('./languages');

function get(userId) {
  const row = db.global.prepare('SELECT response_language, translation_language, write_language FROM member_language_prefs WHERE discord_id = ?').get(userId);
  return {
    response: row?.response_language || null,
    translation: row?.translation_language || null,
    write: row?.write_language || null,   // last language chosen in /write, so it can be pre-selected next time
    saved: !!row
  };
}

function upsert(userId, response, translation, write) {
  db.global.prepare(`
    INSERT INTO member_language_prefs (discord_id, response_language, translation_language, write_language, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(discord_id) DO UPDATE SET
      response_language = excluded.response_language,
      translation_language = excluded.translation_language,
      write_language = excluded.write_language,
      updated_at = CURRENT_TIMESTAMP
  `).run(userId, response, translation, write);
}

/**
 * @param {string} userId
 * @param {{response?: string|null, translation?: string|null}} changes
 *   Omit a key to leave it as-is; pass null to clear it back to its default.
 */
function set(userId, changes) {
  const cur = get(userId);
  const response = 'response' in changes ? changes.response : cur.response;
  const translation = 'translation' in changes ? changes.translation : cur.translation;
  const write = 'write' in changes ? changes.write : cur.write;
  if (response === null && translation === null && write === null) {
    remove(userId); // nothing left worth storing
    return;
  }
  upsert(userId, response, translation, write);
}

function remove(userId) {
  return db.global.prepare('DELETE FROM member_language_prefs WHERE discord_id = ?').run(userId).changes > 0;
}

/** Where Translate Message aims when the member doesn't choose: saved setting, Discord app language, English. */
function effectiveTranslationLanguage(userId, discordLocale) {
  const { translation } = get(userId);
  return translation || languages.fromDiscordLocale(discordLocale) || 'en';
}

/** Language for UNAI's own interface text to this member (prompts, errors, confirmations). */
function interfaceLanguage(userId, discordLocale) {
  const p = get(userId);
  return p.response || p.translation || languages.fromDiscordLocale(discordLocale) || 'en';
}

function exportAll() {
  return db.global.prepare('SELECT discord_id, response_language, translation_language, write_language FROM member_language_prefs').all();
}

module.exports = { get, set, remove, effectiveTranslationLanguage, interfaceLanguage, exportAll };
