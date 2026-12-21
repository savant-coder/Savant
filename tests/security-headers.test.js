const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ||= 'postgres://localhost/savant_test';
process.env.SESSION_SECRET ||= 'savant-middleware-unit-test-secret-32';

const { securityHeaders } = require('../src/middleware');

test('content security policy blocks embedded object content', () => {
  let headers;
  let continued = false;
  const response = { set(value) { headers = value; } };
  securityHeaders({}, response, () => { continued = true; });
  assert.match(headers['Content-Security-Policy'], /(?:^|;\\s*)object-src 'none'(?:;|$)/);
  assert.equal(continued, true);
});
