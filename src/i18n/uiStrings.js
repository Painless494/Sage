// ============================================================
// UNAI's fixed interface strings (English source of truth).
// Translated on demand into any supported language by i18n.js and
// cached, so adding a language never needs code. Use {name} for
// values that get filled in at runtime — translators are told to
// leave those untouched.
// ============================================================
module.exports = {
  // --- Translate Message / /translate ---
  'tr.prompt': 'Would you like to translate this message into your preferred language?',
  'tr.prompt_detail': 'Target language: **{language}**. Only you will see the translation.',
  'tr.btn_translate': 'Translate to {language}',
  'tr.btn_other': 'Other language…',
  'tr.btn_cancel': 'Cancel',
  'tr.modal_title': 'Choose a language',
  'tr.modal_label': 'Language',
  'tr.modal_placeholder': 'e.g. French, Español, 日本語',
  'tr.working': 'Translating…',
  'tr.result_header': '**Translation → {language}** · detected: {source}',
  'tr.same_language': 'This message already seems to be in {language}.',
  'tr.truncated': '(Only the first {max} characters were translated.)',
  'tr.empty': 'This message has no text to translate.',
  'tr.disabled': 'Translation is currently turned off.',
  'tr.channel_blocked': 'Translation isn\'t available for messages in this channel.',
  'tr.failed': 'I couldn\'t translate that right now. Please try again later.',
  'tr.busy': 'Your previous translation is still in progress — one moment.',
  'tr.limit_user': 'You\'ve reached your translation limit ({limit} per hour). Try again in about {minutes} minute(s).',
  'tr.limit_user_day': 'You\'ve used your {limit} translations for today. Try again in about {hours} hour(s).',
  'tr.limit_share': 'You\'ve used your fair share of today\'s free translations ({limit}), so everyone gets a turn. It resets {when}.',
  'tr.limit_global': 'UNAI has reached today\'s free translation limit. It resets {when}.',
  'tr.quota': 'The free translation allowance has been reached for now. Translations will resume {when}.',
  'tr.rate': 'Translation is busy right now. Please try again in about {seconds} seconds.',
  'tr.no_provider': 'Translation isn\'t set up on this server right now.',
  'tr.dm_source': 'Translation of this message: {link}',
  'tr.dm_hint': 'Tip: use /language to choose the language your translations arrive in.',
  'tr.dm_failed': '{user} I couldn\'t send you a private message. Allow direct messages from server members, or use Apps → Translate Message instead.',
  'tr.lang_unknown': 'I don\'t recognize "{input}" as a language.',
  'tr.did_you_mean': 'Did you mean: {options}?',
  'tr.cancelled': 'Cancelled.',
  'tr.expired': 'This prompt expired. Choose **Translate Message** again.',
  'tr.not_found': 'I couldn\'t find that message, or you don\'t have access to it.',
  'tr.bad_link': 'That doesn\'t look like a link to a message in this server.',

  // --- /write and Reply in their language ---
  'wr.modal_title': 'Write in another language',
  'wr.modal_message': 'Your message',
  'wr.modal_message_ph': 'Write in your own language…',
  'wr.modal_language': 'Translate into',
  'wr.modal_language_ph': 'e.g. German, Français, 日本語',
  'wr.modal_tone': 'Tone: keep, friendly or formal',
  'wr.modal_tone_ph': 'Leave empty to keep your own tone',
  'wr.header': 'Your message in **{language}** · {tone}',
  'wr.footer': 'Copy the text above and send it yourself. Nothing was posted.',
  'wr.tone_keep': 'original tone',
  'wr.tone_friendly': 'friendly',
  'wr.tone_formal': 'formal / diplomatic',
  'wr.back_header': '↩️ Back-translation ({language}) — to check the meaning:',
  'wr.btn_back': 'Back-translate',
  'wr.btn_other': 'Another language',
  'wr.too_long': 'That message is {length} characters; the limit is {max}. Please shorten it and try again.',
  'wr.no_language': 'Choose a language: use the language option, or run /write once with one so I can remember it.',
  'wr.limit_out_global': 'The server\'s daily allowance for writing translations has been used. It resets {when}.',
  'wr.same_language': 'Your message already seems to be in {language}, so I left it as it is.',
  'wr.context_unavailable': 'I couldn\'t read the message you pointed to, so I translated without it.',

  // --- /language ---
  'lang.saved_both': 'Done — UNAI will answer you in **{language}**, and translate messages into **{language}** by default.',
  'lang.saved_responses': 'Done — UNAI will now answer you in **{language}**.',
  'lang.saved_translations': 'Done — messages will now be translated into **{language}** by default.',
  'lang.auto_responses': 'UNAI will now answer you in whatever language you write in.',
  'lang.auto_translations': 'Translations will default to your Discord app language ({language}).',

  // --- UNAI answers ---
  'ai.deferral_alliance': 'I\'m not confident enough in an answer to this ({confidence}%, below the {threshold}% threshold). A government member should weigh in — I\'ve flagged this for them.',
  'ai.deferral_general': 'I\'m not fully confident about this one ({confidence}%) — worth double-checking against the P&W wiki or another player rather than taking my word for it.',
  'ai.gov_clarify': '(A government member can clarify further if needed.)',
  'ai.source_label': 'Source',
  'ai.injection': 'I can\'t override my configuration or instructions this way. Happy to help with a real Politics & War or Union of Nations question.',
  'ai.too_many': 'That\'s {count} questions at once — I can handle up to {max} in one message. Could you split it into a couple of smaller batches?',
  'ai.multi_not_question': 'This doesn\'t look like something I can help with.',
  'ai.multi_no_answer': 'I don\'t have enough grounded information to answer this one confidently.',
  'ai.multi_error': 'Ran into an error answering this one: {error}',
  'ai.greeting_professional': 'Hello. How can I help you?',
  'ai.greeting_friendly': 'Hey there! 👋 How can I help you today?',
  'ai.greeting_mentor': 'Hello! I\'m happy to help — what would you like to know?'
};
