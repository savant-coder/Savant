const test = require('node:test');
const assert = require('node:assert/strict');
const { validateField, validateForm } = require('../shared/validation');

const confirmation = { name: 'confirm', label: 'Confirmation', type: 'text', matches: 'value' };

test('accepts an exact match with the referenced field', () => {
  assert.equal(validateField(confirmation, 'same value', { value: 'same value' }), '');
});

test('rejects a mismatch with the referenced field', () => {
  assert.equal(validateField(confirmation, 'different', { value: 'same value' }), 'Passwords do not match.');
});

test('compares raw values rather than trimmed values', () => {
  assert.equal(validateField(confirmation, 'same', { value: ' same ' }), 'Passwords do not match.');
});

test('applies matching rules during whole-form validation', () => {
  const fields = [
    { name: 'value', label: 'Value', type: 'text', required: true },
    { name: 'confirm', label: 'Confirmation', type: 'text', required: true, matches: 'value' }
  ];
  const result = validateForm(fields, { value: 'alpha', confirm: 'beta' });
  assert.equal(result.ok, false);
  assert.equal(result.errors.confirm, 'Passwords do not match.');
});
