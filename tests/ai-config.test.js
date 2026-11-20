/**
 * Savant AI configuration: tolerant reading of Render environment variables
 * and clear reasons when something is missing. No network, no API key needed.
 */
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const KEYS = ['AI_PROVIDER', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'AI_MODEL', 'GEMINI_MODEL'];
let saved;
beforeEach(() => { saved = Object.fromEntries(KEYS.map(k => [k, process.env[k]])); KEYS.forEach(k => delete process.env[k]); });
afterEach(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
const provider = () => require('../src/services/ai/provider');
const FAKE_KEY = 'AIza' + 'x'.repeat(35);

test('nothing set: unavailable, with a reason for each missing setting', () => {
  const s = provider().status();
  assert.equal(s.available, false);
  assert.deepEqual(s.missing.sort(), ['AI_MODEL', 'GEMINI_API_KEY']);
  assert.ok(s.problems.some(p => p.includes('GEMINI_API_KEY')));
  assert.ok(s.problems.some(p => p.includes('AI_MODEL')));
});

test('quotes, spaces and provider spelling are tolerated', () => {
  process.env.AI_PROVIDER = ' "Google" ';
  process.env.GEMINI_API_KEY = ` '${FAKE_KEY}' `;
  process.env.AI_MODEL = '"models/gemini-test-model"';
  const s = provider().status();
  assert.equal(s.available, true, JSON.stringify(s));
  assert.equal(s.provider, 'gemini');
  assert.equal(s.model, 'gemini-test-model');
});

test('alternative variable names are accepted', () => {
  process.env.GOOGLE_API_KEY = FAKE_KEY;
  process.env.GEMINI_MODEL = 'gemini-test-model';
  assert.equal(provider().status().available, true);
});

test('a wrong provider and a suspiciously short key are explained, and the key is never echoed', () => {
  process.env.AI_PROVIDER = 'openai';
  process.env.GEMINI_API_KEY = 'abc123';
  process.env.AI_MODEL = 'gemini-test-model';
  const s = provider().status();
  assert.equal(s.available, false);
  assert.ok(s.problems.some(p => p.includes('expected "gemini"')));
  assert.ok(s.problems.some(p => p.includes('too short')));
  assert.ok(!JSON.stringify(s).includes('abc123'));
});

test('connection test reports configuration problems without calling Gemini', async () => {
  const r = await provider().testConnection();
  assert.equal(r.ok, false);
  assert.equal(r.code, 'not_configured');
});
