const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateForm } = require('../shared/validation');

const fields = [
  { name: 'status', label: 'Status', type: 'select', options: ['Open', 'Completed'] }
];

test('edit mode preserves an existing select value removed from current options', () => {
  const result = validateForm(fields, {
    status: 'Archived',
    __original: { status: 'Archived' }
  }, 'edit');

  assert.equal(result.ok, true);
  assert.equal(result.errors.status, undefined);
  assert.equal(result.values.status, 'Archived');
});

test('edit mode still rejects a newly submitted unknown select value', () => {
  const result = validateForm(fields, {
    status: 'Unknown',
    __original: { status: 'Archived' }
  }, 'edit');

  assert.equal(result.ok, false);
  assert.match(result.errors.status, /Choose a valid status/);
});

test('create mode rejects values that are not in the select options', () => {
  const result = validateForm(fields, { status: 'Archived' }, 'create');

  assert.equal(result.ok, false);
  assert.match(result.errors.status, /Choose a valid status/);
});
