const test = require('node:test');
const assert = require('node:assert/strict');
const { validateField, validateForm } = require('../shared/validation');

const field = { name: 'amount', label: 'Amount', type: 'number', min: 1, max: 100 };

test('accepts numeric strings at inclusive minimum and maximum', () => {
  assert.equal(validateField(field, '1'), '');
  assert.equal(validateField(field, '100'), '');
});

test('accepts valid decimal numeric strings', () => {
  assert.equal(validateField(field, '1.25'), '');
  assert.equal(validateField(field, '99.99'), '');
});

test('rejects values outside numeric bounds', () => {
  assert.match(validateField(field, '0.99'), /at least 1/);
  assert.match(validateField(field, '100.01'), /at most 100/);
});

test('rejects non-finite and non-numeric values', () => {
  for (const value of ['abc', 'Infinity', '-Infinity', 'NaN']) {
    assert.match(validateField(field, value), /must be a number/);
  }
});

test('normalizes a valid numeric form value to a number', () => {
  const result = validateForm([field], { amount: '42.5' });
  assert.equal(result.ok, true);
  assert.equal(result.values.amount, 42.5);
});
