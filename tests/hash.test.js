const test = require('node:test');
const assert = require('node:assert/strict');
const { sameHash } = require('../shared/hash');

test('returns true for identical hexadecimal digests', () => {
  assert.equal(sameHash('a1b2c3d4', 'a1b2c3d4'), true);
});

test('returns false for different digests of equal length', () => {
  assert.equal(sameHash('a1b2c3d4', 'a1b2c3d5'), false);
});

test('returns false for digests with different byte lengths', () => {
  assert.equal(sameHash('a1b2', 'a1b2c3'), false);
});

test('handles empty and missing values without throwing', () => {
  assert.equal(sameHash('', ''), true);
  assert.equal(sameHash(undefined, undefined), true);
  assert.equal(sameHash('a1', undefined), false);
});

test('uses hexadecimal decoding semantics', () => {
  assert.equal(sameHash('zz', 'yy'), true);
  assert.equal(sameHash('a1zz', 'a1yy'), true);
});
