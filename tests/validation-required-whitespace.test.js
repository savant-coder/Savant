const test = require('node:test');
const assert = require('node:assert/strict');
const { validateField } = require('../shared/validation');

const requiredTextField = {
  name: 'title',
  label: 'Title',
  type: 'text',
  required: true
};

test('required text fields reject whitespace-only values', () => {
  for (const value of [' ', '   ', '\t', '\n']) {
    assert.equal(
      validateField(requiredTextField, value),
      'Title is required.',
      JSON.stringify(value)
    );
  }
});

test('required text fields accept non-empty values with surrounding whitespace', () => {
  assert.equal(validateField(requiredTextField, '  Savant  '), '');
});
