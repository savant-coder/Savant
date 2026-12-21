const test = require('node:test');
const assert = require('node:assert/strict');
const { validateField } = require('../shared/validation');

const field = { name: 'status', label: 'Status', type: 'select', options: ['Open', 'Closed'] };

test('accepts a current option in create mode', () => {
  assert.equal(validateField(field, 'Open'), '');
});

test('rejects an unknown option in create mode', () => {
  assert.match(validateField(field, 'Legacy'), /Choose a valid status/);
});

test('accepts the original legacy value in edit mode', () => {
  assert.equal(validateField(field, 'Legacy', { __original: { status: 'Legacy' } }, 'edit'), '');
});

test('does not accept a different unknown value in edit mode', () => {
  assert.match(validateField(field, 'Another', { __original: { status: 'Legacy' } }, 'edit'), /Choose a valid status/);
});

test('does not accept legacy values without a matching original record value', () => {
  assert.match(validateField(field, 'Legacy', {}, 'edit'), /Choose a valid status/);
});
