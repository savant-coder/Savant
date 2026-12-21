const test = require('node:test');
const assert = require('node:assert/strict');
const { passwordChecks, passwordStrength } = require('../shared/validation');

test('password policy check identifiers and labels are unique', () => {
  const ids = passwordChecks.map(check => check.id);
  const labels = passwordChecks.map(check => check.label);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(labels).size, labels.length);
});

test('every password policy check exposes a boolean predicate', () => {
  for (const check of passwordChecks) {
    assert.equal(typeof check.test, 'function', check.id);
    assert.equal(typeof check.test('Example123'), 'boolean', check.id);
  }
});

test('strength result includes one status for every configured check', () => {
  const result = passwordStrength('Example123');
  assert.deepEqual(result.checks.map(check => check.id), passwordChecks.map(check => check.id));
  assert.ok(result.checks.every(check => typeof check.ok === 'boolean'));
});

test('strength score and label remain within their documented ranges', () => {
  for (const value of ['', 'short', 'Example123', 'VeryStrongPassword123!']) {
    const result = passwordStrength(value);
    assert.ok(Number.isInteger(result.score) && result.score >= 0 && result.score <= 4);
    assert.ok(['Very weak', 'Weak', 'Fair', 'Good', 'Strong'].includes(result.label));
  }
});
