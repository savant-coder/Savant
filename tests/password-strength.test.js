const test = require('node:test');
const assert = require('node:assert/strict');
const { passwordStrength } = require('../shared/validation');

test('passwordStrength reports missing requirements for an empty value', () => {
  const result = passwordStrength('');
  assert.equal(result.score, 0);
  assert.equal(result.label, 'Very weak');
  assert.ok(result.checks.every(check => check.ok === false));
});

test('passwordStrength reaches the strongest score when all checks pass', () => {
  const result = passwordStrength('Savant!2026Secure');
  assert.equal(result.score, 4);
  assert.equal(result.label, 'Strong');
  assert.ok(result.checks.every(check => check.ok === true));
});

test('passwordStrength exposes stable check identifiers', () => {
  assert.deepEqual(passwordStrength('abc').checks.map(check => check.id), ['length', 'upper', 'lower', 'number', 'symbol']);
});
