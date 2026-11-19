/**
 * Provider-agnostic entry point for Savant AI.
 *
 * Routes only ever call `getProvider()` and `AiError`. The concrete provider is
 * chosen by AI_PROVIDER (currently only "gemini"), so another provider can be
 * added later as a sibling module with the same `generate()` contract:
 *
 *   generate({ system, history, tools, runTool, maxSteps }) ->
 *     { text, toolCalls: [{ name, ok }], model }
 *
 * `runTool(name, args)` is supplied by the caller and is the ONLY way the model
 * can reach Savant data. Providers never touch the database themselves.
 */

/** Errors safe to show to users. `code` is stable; the message is friendly. */
class AiError extends Error {
  constructor(code, message, status = 503) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const MESSAGES = {
  not_configured: 'Savant AI is not set up on this server yet. Everything else on Savant still works.',
  auth: 'Savant AI is temporarily unavailable. The team has been notified in the server logs.',
  model: 'Savant AI is temporarily unavailable because its model could not be reached.',
  rate_limited: 'Savant AI is getting a lot of questions right now. Please try again in a minute.',
  timeout: 'Savant AI took too long to answer. Please try again.',
  unavailable: 'Savant AI is temporarily unavailable. Please try again shortly.',
  bad_response: 'Savant AI could not produce a proper answer to that. Please rephrase and try again.',
  blocked: 'Savant AI cannot help with that request. Try asking in a different way.'
};

const aiError = (code, status) => new AiError(code, MESSAGES[code] || MESSAGES.unavailable, status || (code === 'rate_limited' ? 429 : code === 'blocked' || code === 'bad_response' ? 502 : 503));

let override = null;
let cached = null;

/** Read configuration from the environment on each call (Render can change it between deploys). */
function settings() {
  return {
    provider: (process.env.AI_PROVIDER || 'gemini').trim().toLowerCase(),
    apiKey: (process.env.GEMINI_API_KEY || '').trim(),
    model: (process.env.AI_MODEL || '').trim()
  };
}

/** Status for /api/assistant/status and server diagnostics. Never includes the key. */
function status() {
  if (override) return { available: true, provider: 'test', model: 'mock' };
  const s = settings();
  const missing = [];
  if (s.provider !== 'gemini') missing.push('AI_PROVIDER');
  if (!s.apiKey) missing.push('GEMINI_API_KEY');
  if (!s.model) missing.push('AI_MODEL');
  return { available: missing.length === 0, provider: s.provider, model: s.model || null, missing };
}

/** Return the configured provider, or throw AiError('not_configured'). */
function getProvider() {
  if (override) return override;
  const s = status();
  if (!s.available) throw aiError('not_configured');
  const { apiKey, model } = settings();
  if (cached && cached.key === apiKey && cached.model === model) return cached.provider;
  const { createGeminiProvider } = require('./gemini');
  cached = { key: apiKey, model, provider: createGeminiProvider({ apiKey, model }) };
  return cached.provider;
}

/** Tests inject a fake provider so no real API credits are used. */
function setProviderForTests(provider) { override = provider; cached = null; }

module.exports = { AiError, aiError, getProvider, status, setProviderForTests, MESSAGES };
