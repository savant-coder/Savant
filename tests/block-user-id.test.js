const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ||= 'postgres://localhost/savant_test';
process.env.SESSION_SECRET ||= 'savant-block-route-test-secret-at-least-32';

const { validUserId } = require('../src/routes/social');

test('block route accepts only UUID-shaped user identifiers', () => {
  assert.equal(validUserId('123e4567-e89b-12d3-a456-426614174000'), true);
  assert.equal(validUserId('not-a-uuid'), false);
  assert.equal(validUserId(''), false);
  assert.equal(validUserId(null), false);
});
