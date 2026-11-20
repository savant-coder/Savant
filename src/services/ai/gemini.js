/**
 * Google Gemini adapter for Savant AI (official @google/genai SDK).
 *
 * - The API key and model come from the server environment only
 *   (GEMINI_API_KEY, AI_MODEL). Neither is ever sent to the browser or logged.
 * - The configured model is used as-is. If it fails we report it; we never
 *   silently fall back to a different model.
 * - Tool calls are executed through the `runTool` callback supplied by the
 *   route, which validates and authorises every call. Gemini has no direct
 *   database access.
 * - No Google Search grounding, code execution or other optional tools.
 */
const { GoogleGenAI, ApiError, FunctionCallingConfigMode } = require('@google/genai');
const { AiError, aiError } = require('./provider');

const TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 25000);
// Newer Gemini models spend part of this budget on internal "thinking", so leave room for the answer.
const MAX_OUTPUT_TOKENS = Number(process.env.AI_MAX_OUTPUT_TOKENS || 4096);
// v1beta is the Gemini API version that documents system instructions and function calling.
const API_VERSION = (process.env.AI_API_VERSION || 'v1beta').trim();

/** The most recent failure, for the admin diagnostics (no secrets). */
let lastFailure = null;
const getLastFailure = () => lastFailure;

/** Map SDK / network errors to friendly AiErrors and log a diagnostic without secrets. */
function translate(error, model) {
  if (error instanceof AiError) return error;
  const status = error instanceof ApiError ? error.status : Number(error && error.status) || 0;
  const aborted = error && (error.name === 'AbortError' || /aborted|timed? ?out/i.test(String(error.message)));
  let code = 'unavailable';
  if (aborted) code = 'timeout';
  else if (status === 503 || /overloaded|high demand/i.test(String(error && error.message))) code = 'overloaded';
  else if (status === 429) code = 'rate_limited';
  else if (status === 401 || status === 403) code = 'auth';
  else if (status === 404) code = 'model';
  else if (status === 400 && /api key/i.test(String(error.message))) code = 'auth';
  else if (status === 400) code = 'bad_response';
  // Server-side diagnostic: status and category only. The SDK message can echo
  // request details, so only a short, key-free excerpt is kept.
  const hint = String((error && error.message) || '').replace(/key=[^&\s]+/gi, 'key=[redacted]').replace(/AIza[\w-]{20,}/g, '[redacted]').slice(0, 160);
  console.error(`[savant-ai] Gemini request failed: category=${code} status=${status || 'n/a'} model=${model}${code === 'model' ? ' (check AI_MODEL; no fallback model is used)' : ''}${code === 'auth' ? ' (check GEMINI_API_KEY)' : ''} error=${(error && error.name) || 'Error'} detail="${hint}"`);
  lastFailure = { at: new Date().toISOString(), category: code, status: status || null, error: (error && error.name) || 'Error', detail: hint };
  const out = aiError(code);
  out.detail = lastFailure;
  return out;
}

/** Busy or server-side failures that are worth retrying. */
const RETRYABLE = new Set(['overloaded', 'unavailable']);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function createGeminiProvider({ apiKey, model, fallbackModel = '' }) {
  const ai = new GoogleGenAI({ apiKey, apiVersion: API_VERSION, httpOptions: { apiVersion: API_VERSION, timeout: TIMEOUT_MS, retryOptions: { attempts: 1 } } });

  /** One generateContent call with up to two quick retries when Gemini is busy. */
  async function call(contents, system, tools, allowTools, useModel = model) {
    const started = Date.now();
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await callOnce(contents, system, tools, allowTools, useModel);
      } catch (error) {
        const wait = [800, 2000][attempt];
        // Retry only busy/server errors, and only while there is time left in the request budget.
        if (!RETRYABLE.has(error.code) || wait === undefined || Date.now() - started + wait > TIMEOUT_MS) throw error;
        console.warn(`[savant-ai] ${useModel} ${error.code}; retrying in ${wait}ms (attempt ${attempt + 2} of 3)`);
        await sleep(wait);
      }
    }
  }

  async function callOnce(contents, system, tools, allowTools, useModel) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS + 1000);
    try {
      return await ai.models.generateContent({
        model: useModel,
        contents,
        config: {
          systemInstruction: system,
          temperature: 0.5,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          abortSignal: controller.signal,
          tools: tools.length ? [{ functionDeclarations: tools }] : undefined,
          toolConfig: tools.length ? { functionCallingConfig: { mode: allowTools ? FunctionCallingConfigMode.AUTO : FunctionCallingConfigMode.NONE } } : undefined
        }
      });
    } catch (error) {
      throw translate(error, useModel);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * history: [{ role: 'user'|'assistant', content }]
   * tools:   [{ name, description, parameters (JSON schema) }]
   */
  async function generate(input) {
    const toolCalls = [];
    try {
      return await runTurn(input, model, toolCalls);
    } catch (error) {
      // Only switch before any tool has run, so nothing (such as a draft) is done twice.
      if (!fallbackModel || fallbackModel === model || !RETRYABLE.has(error.code) || toolCalls.length) throw error;
      console.warn(`[savant-ai] ${model} is ${error.code}; answering this message with AI_FALLBACK_MODEL=${fallbackModel}`);
      return runTurn(input, fallbackModel, toolCalls);
    }
  }

  async function runTurn({ system, history, tools = [], runTool, maxSteps = 4 }, useModel, toolCalls) {
    const declarations = tools.map(t => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters }));
    const contents = history.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    for (let step = 0; step <= maxSteps; step++) {
      // On the last step tools are switched off so the model must answer in text.
      const response = await call(contents, system, declarations, step < maxSteps, useModel);
      const candidate = response && response.candidates && response.candidates[0];
      if (!candidate) {
        if (response && response.promptFeedback && response.promptFeedback.blockReason) throw aiError('blocked');
        throw aiError('bad_response');
      }
      let calls = [];
      try { calls = response.functionCalls || []; } catch { calls = []; }
      if (calls.length && step < maxSteps) {
        // Echo the model turn back unchanged (it may carry thought signatures).
        contents.push(candidate.content || { role: 'model', parts: calls.map(c => ({ functionCall: c })) });
        const parts = [];
        for (const fc of calls.slice(0, 4)) {
          const result = await runTool(fc.name, fc.args || {});
          toolCalls.push({ name: String(fc.name).slice(0, 60), ok: !result.error });
          parts.push({ functionResponse: { id: fc.id, name: fc.name, response: result } });
        }
        contents.push({ role: 'user', parts });
        continue;
      }
      let text = '';
      try { text = (response.text || '').trim(); } catch { text = ''; }
      if (!text) {
        if (candidate.finishReason === 'SAFETY' || candidate.finishReason === 'PROHIBITED_CONTENT') throw aiError('blocked');
        lastFailure = { at: new Date().toISOString(), category: 'bad_response', status: 200, error: 'EmptyAnswer', detail: `Gemini returned no text (finishReason=${candidate.finishReason || 'none'}).` };
        console.error(`[savant-ai] Gemini returned no text: finishReason=${candidate.finishReason || 'none'} model=${model}`);
        const out = aiError('bad_response'); out.detail = lastFailure; throw out;
      }
      return { text, toolCalls, model: useModel };
    }
    throw aiError('bad_response');
  }

  /** Minimal request used by the admin "Test connection" button. */
  async function ping() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      await ai.models.generateContent({ model, contents: [{ role: 'user', parts: [{ text: 'Reply with the word OK.' }] }], config: { maxOutputTokens: 5, abortSignal: controller.signal } });
    } catch (error) { throw translate(error, model); } finally { clearTimeout(timer); }
  }

  return { name: 'gemini', model, generate, ping };
}

module.exports = { createGeminiProvider, translate, getLastFailure, API_VERSION };
