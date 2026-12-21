const test = require('node:test');
const assert = require('node:assert/strict');
const { validateForm } = require('../shared/validation');

test('uses a configured default for an omitted optional field', () => {
  const result = validateForm([
    { name: 'city', label: 'City', type: 'text', default: 'Remote' }
  ], {});
  assert.equal(result.ok, true);
  assert.equal(result.values.city, 'Remote');
});

test('uses an empty string for an omitted optional field without a default', () => {
  const result = validateForm([
    { name: 'bio', label: 'Bio', type: 'textarea' }
  ], {});
  assert.equal(result.ok, true);
  assert.equal(result.values.bio, '');
});

test('uses the default for an explicitly empty optional value', () => {
  const result = validateForm([
    { name: 'mode', label: 'Mode', type: 'text', default: 'Online' }
  ], { mode: '' });
  assert.equal(result.values.mode, 'Online');
});

test('does not replace a supplied non-empty optional value with its default', () => {
  const result = validateForm([
    { name: 'mode', label: 'Mode', type: 'text', default: 'Online' }
  ], { mode: 'Hybrid' });
  assert.equal(result.values.mode, 'Hybrid');
});
