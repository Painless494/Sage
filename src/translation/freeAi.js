// ============================================================
// The only door translation (and UI-string localization) uses to reach an AI.
//   - provider is hard-coded to Gemini: no setting, no fallback, no override
//   - model is the Flash-Lite family only (translation_model, else the chat model)
//   - refuses to call while the free quota is paused or nearly spent
// Every failure here is "translation unavailable", never "try another provider".
// ============================================================
const ai = require('../ai/providerManager');
const freeQuota = require('./freeQuota');

class FreeQuotaPausedError extends Error {
  constructor(availability) {
    super('Free AI quota is paused or exhausted.');
    this.name = 'FreeQuotaPausedError';
    this.until = availability.until;
    this.reason = availability.reason;
  }
}
class NoFreeProviderError extends Error {
  constructor() { super('GEMINI_API_KEY is not set, so free translation is unavailable.'); this.name = 'NoFreeProviderError'; }
}

/** @param {{purpose: string, maxTokens?: number}} opts */
async function chat(messages, opts) {
  if (!process.env.GEMINI_API_KEY) throw new NoFreeProviderError();
  const free = freeQuota.availability();
  if (!free.ok) throw new FreeQuotaPausedError(free);
  return ai.chat(messages, { ...opts, provider: 'gemini', model: freeQuota.translationModel() });
}

module.exports = { chat, FreeQuotaPausedError, NoFreeProviderError };
