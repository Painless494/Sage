// Shared Gemini model names. Kept separate from the provider so quota code can
// reference them without loading the SDK.
const CHAT_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-lite-latest';
const EMBED_MODEL = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';

// Translation may only ever use the Flash-LITE family: the cheapest class, and the
// one Google keeps a free daily quota for. Anything else (Pro, plain Flash, a typo)
// is ignored and the chat model is used instead.
const FREE_TRANSLATION_MODEL = /^gemini-[\w.\-]*flash-lite[\w.\-]*$/i;

function isFreeTranslationModel(name) {
  return typeof name === 'string' && FREE_TRANSLATION_MODEL.test(name.trim());
}

module.exports = { CHAT_MODEL, EMBED_MODEL, isFreeTranslationModel };
