const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateField } = require('../shared/validation');

const field = { name: 'title', label: 'Title', type: 'text', minLength: 3, maxLength: 8 };

test('text validation accepts values at both length boundaries', () => {
  assert.equal(validateField(field, 'abc'), '');
  assert.equal(validateField(field, '12345678'), '');
});

test('text validation rejects values below and above length boundaries', () => {
  assert.match(validateField(field, 'ab'), /at least 3 characters/);
  assert.match(validateField(field, '123456789'), /at most 8 characters/);
});

test('text validation measures the trimmed string', () => {
  assert.equal(validateField(field, '  abc  '), '');
  assert.match(validateField(field, '  ab  '), /at least 3 characters/);
});
