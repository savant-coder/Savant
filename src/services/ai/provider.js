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
  overloaded: 'Gemini, the model behind Savant AI, is very busy right now. Please try again in a moment.',
  timeout: 'Savant AI took too long to answer. Please try again.',
  unavailable: 'Savant AI is temporarily unavailable. Please try again shortly.',
  bad_response: 'Savant AI could not produce a proper answer to that. Please rephrase and try again.',
  blocked: 'Savant AI cannot help with that request. Try asking in a different way.'
};

const aiError = (code, status) => new AiError(code, MESSAGES[code] || MESSAGES.unavailable, status || (code === 'rate_limited' ? 429 : code === 'blocked' || code === 'bad_response' ? 502 : 503));

let override = null;
let cached = null;

/** Read configuration from the environment on each call (Render can change it between deploys). */
// Values pasted into a dashboard often carry quotes or spaces: strip them.
const clean = v => String(v || '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
function settings() {
  const provider = clean(process.env.AI_PROVIDER || 'gemini').toLowerCase();
  return {
    // "gemini", "google", "google-gemini" and similar all mean the Gemini Developer API.
    provider: /^(gemini|google)/.test(provider) ? 'gemini' : provider,
    apiKey: clean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ''),
    model: clean(process.env.AI_MODEL || process.env.GEMINI_MODEL || '').replace(/^models\//, ''),
    // Optional: answers a message when the main model is overloaded (never used silently; it is logged).
    fallbackModel: clean(process.env.AI_FALLBACK_MODEL || '').replace(/^models\//, '')
  };
}

/** Status for /api/assistant/status and server diagnostics. Never includes the key. */
function status() {
  if (override) return { available: true, provider: 'test', model: 'mock' };
  const s = settings();
  const missing = [];
  const problems = [];
  if (s.provider !== 'gemini') { missing.push('AI_PROVIDER'); problems.push(`AI_PROVIDER is "${s.provider}", expected "gemini".`); }
  if (!s.apiKey) { missing.push('GEMINI_API_KEY'); problems.push('GEMINI_API_KEY is not set.'); }
  else if (s.apiKey.length < 20) problems.push('GEMINI_API_KEY looks too short to be a real key.');
  if (!s.model) { missing.push('AI_MODEL'); problems.push('AI_MODEL is not set (use the model name shown in Google AI Studio).'); }
  return { available: missing.length === 0, provider: s.provider, model: s.model || null, fallbackModel: s.fallbackModel || null, missing, problems };
}

/** Return the configured provider, or throw AiError('not_configured'). */
function getProvider() {
  if (override) return override;
  const s = status();
  if (!s.available) throw aiError('not_configured');
  const { apiKey, model, fallbackModel } = settings();
  if (cached && cached.key === apiKey && cached.model === model && cached.fallback === fallbackModel) return cached.provider;
  const { createGeminiProvider } = require('./gemini');
  cached = { key: apiKey, model, fallback: fallbackModel, provider: createGeminiProvider({ apiKey, model, fallbackModel }) };
  return cached.provider;
}

/** Tests inject a fake provider so no real API credits are used. */
function setProviderForTests(provider) { override = provider; cached = null; }

/**
 * One tiny real request to Gemini, to tell an admin whether the key and model
 * work. Returns { ok, code, message } and never includes the key.
 */
async function testConnection() {
  const st = status();
  if (!st.available) return { ok: false, code: 'not_configured', message: st.problems.join(' ') };
  try {
    const provider = getProvider();
    if (!provider.ping) return { ok: true, code: 'ok', message: 'Provider loaded.' };
    await provider.ping();
    // A bare "hello" can work while real requests fail, so also send one shaped like a
    // chat turn: system instructions plus the assistant's tool declarations.
    const tools = require('./tools');
    await provider.generate({
      system: 'You are a connection test. Reply with the single word OK. Do not call any tools.',
      history: [{ role: 'user', content: 'Connection test: reply OK.' }],
      tools: tools.declarations(), runTool: async () => ({ ok: true }), maxSteps: 1
    });
    return { ok: true, code: 'ok', message: `Gemini answered a full assistant request using model ${st.model}.` };
  } catch (error) {
    const hints = {
      auth: 'Gemini rejected the API key. Check GEMINI_API_KEY (no quotes, no spaces) and that the key is enabled for the Gemini API in Google AI Studio.',
      model: `Gemini does not recognise the model "${st.model}". Check AI_MODEL against the model list in Google AI Studio.`,
      rate_limited: 'Gemini says the quota or rate limit for this key is used up. Try again later or check the key\'s quota.',
      overloaded: `Google says the model "${st.model}" is overloaded (high demand). Your key and settings are fine. Try again later, switch AI_MODEL to a less busy model, or set AI_FALLBACK_MODEL so a second model answers when this one is busy.`,
      timeout: 'Gemini did not answer in time. Try again in a minute.',
      unavailable: 'Gemini could not be reached or returned a server error. Try again in a minute.',
      bad_response: 'Gemini answered, but not in the expected format. Check AI_MODEL is a text model.'
    };
    const d = error.detail;
    const tech = d ? ` Technical detail: ${d.status ? `HTTP ${d.status}, ` : ''}${d.error}${d.detail ? `: ${d.detail}` : ''}` : '';
    return { ok: false, code: error.code || 'unavailable', message: (hints[error.code] || hints.unavailable) + tech };
  }
}

module.exports = { AiError, aiError, getProvider, status, setProviderForTests, testConnection, MESSAGES };
