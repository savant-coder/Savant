const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ||= 'postgres://localhost/savant_test';
process.env.SESSION_SECRET ||= 'savant-friend-route-test-secret-at-least-32';

const { validFriendUserId } = require('../src/routes/social');

test('friend routes share strict UUID validation', () => {
  assert.equal(validFriendUserId('123e4567-e89b-12d3-a456-426614174000'), true);
  assert.equal(validUserId('123e4567-e89b-12d3-a456-42661417400z'), false);
  assert.equal(validUserId('undefined'), false);
});
