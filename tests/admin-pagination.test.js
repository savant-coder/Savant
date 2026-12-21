const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ||= 'postgres://localhost/savant_test';
process.env.SESSION_SECRET ||= 'savant-pagination-test-secret-at-least-32';

const { pageNumber } = require('../src/routes/admin');

test('admin pagination always produces a whole page number', () => {
  assert.equal(pageNumber('2.9'), 2);
  assert.equal(pageNumber('-4'), 0);
  assert.equal(pageNumber('999'), 400);
  assert.equal(pageNumber('not-a-number'), 0);
});
