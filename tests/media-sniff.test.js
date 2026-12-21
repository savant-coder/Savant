const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ||= 'postgres://localhost/savant_test';
process.env.SESSION_SECRET ||= 'savant-media-sniff-unit-test-secret-32';

const { sniff } = require('../src/routes/media');

test('recognises a PNG only when the complete eight-byte signature matches', () => {
  assert.equal(sniff(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png');
  assert.equal(sniff(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])), null);
  assert.equal(sniff(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a])), null);
});

test('continues to recognise JPEG and WebP signatures', () => {
  assert.equal(sniff(Buffer.from([0xff, 0xd8, 0xff, 0x00])), 'image/jpeg');
  assert.equal(sniff(Buffer.concat([Buffer.from('RIFF0000WEBP', 'ascii'), Buffer.from([0x00])])), 'image/webp');
});
