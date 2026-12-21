const test = require('node:test');
const assert = require('node:assert/strict');
const { validateForm } = require('../shared/validation');

const fields = [{ name: 'enabled', label: 'Enabled', type: 'checkbox' }];

test('normalizes boolean true and false checkbox values', () => {
  assert.equal(validateForm(fields, { enabled: true }).values.enabled, true);
  assert.equal(validateForm(fields, { enabled: false }).values.enabled, false);
});

test('normalizes supported HTML checkbox string values', () => {
  assert.equal(validateForm(fields, { enabled: 'true' }).values.enabled, true);
  assert.equal(validateForm(fields, { enabled: 'on' }).values.enabled, true);
});

test('treats other checkbox values as unchecked', () => {
  for (const value of ['false', 'off', '1', 1, null, undefined, 'yes']) {
    assert.equal(validateForm(fields, { enabled: value }).values.enabled, false);
  }
});

test('checkbox fields do not produce text validation errors', () => {
  const result = validateForm([{ name: 'accepted', label: 'Accepted', type: 'checkbox', required: true }], { accepted: false });
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, {});
});
