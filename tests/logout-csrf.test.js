const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ||= 'postgres://localhost/savant_test';
process.env.SESSION_SECRET ||= 'savant-csrf-unit-test-secret-at-least-32';

const { requireSameOrigin } = require('../src/middleware');

function invoke(headers) {
  let status;
  let body;
  let continued = false;
  const req = {
    protocol: 'https',
    get(name) { return headers[name.toLowerCase()] || undefined; }
  };
  const res = {
    status(value) { status = value; return this; },
    json(value) { body = value; return this; }
  };
  requireSameOrigin(req, res, () => { continued = true; });
  return { status, body, continued };
}

test('same-origin guard allows a request from the application origin', () => {
  assert.deepEqual(invoke({ origin: 'https://savant.example', host: 'savant.example' }), { status: undefined, body: undefined, continued: true });
});

test('same-origin guard rejects missing and foreign origins', () => {
  assert.equal(invoke({ host: 'savant.example' }).status, 403);
  assert.equal(invoke({ origin: 'https://attacker.example', host: 'savant.example' }).status, 403);
});
