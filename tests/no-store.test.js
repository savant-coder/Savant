const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ||= 'postgres://localhost/savant_test';
process.env.SESSION_SECRET ||= 'savant-no-store-test-secret-at-least-32';

const { noStore } = require('../src/middleware');

test('noStore marks private responses as non-cacheable', () => {
  const headers = {};
  let continued = false;
  noStore({}, { set(name, value) { headers[name] = value; } }, () => { continued = true; });
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.equal(continued, true);
});
