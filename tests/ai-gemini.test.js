/**
 * Unit tests for the Gemini adapter. The real @google/genai SDK runs, but
 * global fetch is stubbed, so no request leaves the machine and no credits are used.
 */
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createGeminiProvider } = require('../src/services/ai/gemini');
const { AiError } = require('../src/services/ai/provider');

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const tool = { name: 'get_platform_guide', description: 'Guide', parameters: { type: 'object', properties: { topic: { type: 'string' } } } };
const quiet = async fn => { const orig = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = orig; } };

test('runs the tool loop, echoes the model turn and uses the configured model only', async () => {
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), body: JSON.parse(init.body) });
    return sent.length === 1
      ? reply({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'get_platform_guide', args: { topic: 'payments' } }, thoughtSignature: 'sig-1' }] }, finishReason: 'STOP' }] })
      : reply({ candidates: [{ content: { role: 'model', parts: [{ text: 'Payments are made over UPI.' }] }, finishReason: 'STOP' }] });
  };
  const ran = [];
  const p = createGeminiProvider({ apiKey: 'test-key', model: 'configured-model' });
  const out = await p.generate({ system: 'rules', history: [{ role: 'user', content: 'How do payments work?' }], tools: [tool], runTool: async (n, a) => { ran.push([n, a]); return { untrusted_data: { ok: true } }; } });
  assert.equal(out.text, 'Payments are made over UPI.');
  assert.deepEqual(ran, [['get_platform_guide', { topic: 'payments' }]]);
  assert.equal(sent.length, 2);
  assert.ok(sent.every(s => s.url.includes('/models/configured-model:generateContent')));
  assert.ok(JSON.stringify(sent[1].body).includes('sig-1'), 'thought signature must be echoed back');
  assert.equal(sent[0].body.generationConfig.maxOutputTokens > 0, true);
  assert.ok(!JSON.stringify(sent[0].body).includes('googleSearch'), 'no search grounding');
});

test('stops calling tools after the step limit', async () => {
  let n = 0;
  globalThis.fetch = async (url, init) => {
    n += 1;
    const body = JSON.parse(init.body);
    if (body.toolConfig && body.toolConfig.functionCallingConfig.mode === 'NONE') return reply({ candidates: [{ content: { role: 'model', parts: [{ text: 'Done.' }] } }] });
    return reply({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'get_platform_guide', args: {} } }] } }] });
  };
  const p = createGeminiProvider({ apiKey: 'k', model: 'm' });
  const out = await p.generate({ system: 's', history: [{ role: 'user', content: 'loop' }], tools: [tool], runTool: async () => ({}), maxSteps: 2 });
  assert.equal(out.text, 'Done.');
  assert.equal(n, 3);
});

test('maps HTTP failures and malformed replies to friendly errors', async () => {
  const p = createGeminiProvider({ apiKey: 'k', model: 'm' });
  const run = () => p.generate({ system: 's', history: [{ role: 'user', content: 'hi' }], tools: [], runTool: async () => ({}) });
  for (const [status, code] of [[429, 'rate_limited'], [403, 'auth'], [404, 'model'], [503, 'overloaded'], [500, 'unavailable']]) {
    globalThis.fetch = async () => reply({ error: { code: status, message: 'x', status: 'ERR' } }, status);
    const err = await quiet(() => run().catch(e => e));
    assert.ok(err instanceof AiError, `status ${status}`);
    assert.equal(err.code, code);
  }
  globalThis.fetch = async () => reply({ candidates: [] });
  assert.equal((await quiet(() => run().catch(e => e))).code, 'bad_response');
  globalThis.fetch = async () => reply({ candidates: [{ content: { role: 'model', parts: [] }, finishReason: 'SAFETY' }] });
  assert.equal((await quiet(() => run().catch(e => e))).code, 'blocked');
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  assert.equal((await quiet(() => run().catch(e => e))).code, 'unavailable');
});

const busy = () => reply({ error: { code: 503, message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary.', status: 'UNAVAILABLE' } }, 503);
const ok = text => reply({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] });

test('a busy model is retried and the answer still arrives', async () => {
  let n = 0;
  globalThis.fetch = async () => (++n < 3 ? busy() : ok('Hello after retries'));
  const p = createGeminiProvider({ apiKey: 'k', model: 'busy-model' });
  const out = await quiet(() => p.generate({ system: 's', history: [{ role: 'user', content: 'hi' }], tools: [], runTool: async () => ({}) }));
  assert.equal(out.text, 'Hello after retries');
  assert.equal(n, 3, 'two retries, then success');
});

test('when the main model stays busy, AI_FALLBACK_MODEL answers and the switch is logged', async () => {
  const urls = [];
  globalThis.fetch = async url => { urls.push(String(url)); return String(url).includes('/models/busy-model:') ? busy() : ok('Answered by the fallback'); };
  const logs = []; const warn = console.warn; console.warn = m => logs.push(String(m));
  try {
    const p = createGeminiProvider({ apiKey: 'k', model: 'busy-model', fallbackModel: 'spare-model' });
    const out = await quiet(() => p.generate({ system: 's', history: [{ role: 'user', content: 'hi' }], tools: [], runTool: async () => ({}) }));
    assert.equal(out.text, 'Answered by the fallback');
    assert.equal(out.model, 'spare-model');
  } finally { console.warn = warn; }
  assert.equal(urls.filter(u => u.includes('busy-model')).length, 3);
  assert.ok(urls.at(-1).includes('/models/spare-model:'));
  assert.ok(logs.some(l => l.includes('AI_FALLBACK_MODEL=spare-model')));
});

test('without a fallback, a model that stays busy gives a clear "busy" error', async () => {
  globalThis.fetch = async () => busy();
  const p = createGeminiProvider({ apiKey: 'k', model: 'busy-model' });
  const err = await quiet(() => p.generate({ system: 's', history: [{ role: 'user', content: 'hi' }], tools: [], runTool: async () => ({}) }).catch(e => e));
  assert.equal(err.code, 'overloaded');
  assert.match(err.message, /very busy/);
});
