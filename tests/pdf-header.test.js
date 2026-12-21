const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ||= 'postgres://localhost/savant_test';
process.env.SESSION_SECRET ||= 'savant-pdf-header-test-secret-at-least-32';

const { isPdfBuffer } = require('../src/routes/social');

test('accepts complete PDF version headers', () => {
  assert.equal(isPdfBuffer(Buffer.from('%PDF-1.7\n')), true);
  assert.equal(isPdfBuffer(Buffer.from('%PDF-2.0\n')), true);
});

test('rejects truncated and malformed PDF headers', () => {
  assert.equal(isPdfBuffer(Buffer.from('%PDF-')), false);
  assert.equal(isPdfBuffer(Buffer.from('%PDF-x.y\n')), false);
  assert.equal(isPdfBuffer(Buffer.from('not a pdf')), false);
  assert.equal(isPdfBuffer(null), false);
});
