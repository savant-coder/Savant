const test = require('node:test');
const assert = require('node:assert/strict');
const { validateField, validateForm } = require('../shared/validation');

const field = { name: 'status', label: 'Status', type: 'select', options: ['Open', 'Closed'], editOnly: true, default: 'Open' };

test('skips edit-only fields during create-mode validation', () => {
  assert.equal(validateField(field, 'Unknown', {}, 'create'), '');
  const result = validateForm([field], { status: 'Unknown' }, 'create');
  assert.equal(result.ok, true);
  assert.equal(Object.hasOwn(result.values, 'status'), false);
});

test('validates edit-only fields in edit mode', () => {
  assert.equal(validateField(field, 'Open', {}, 'edit'), '');
  assert.match(validateField(field, 'Unknown', {}, 'edit'), /Choose a valid status/);
});

test('includes edit-only values in edit-mode form output', () => {
  const result = validateForm([field], { status: 'Closed' }, 'edit');
  assert.equal(result.ok, true);
  assert.equal(result.values.status, 'Closed');
});
