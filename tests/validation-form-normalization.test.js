const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateForm } = require('../shared/validation');

test('validateForm trims text and converts numeric strings', () => {
  const fields = [
    { name: 'title', label: 'Title', type: 'text', required: true },
    { name: 'amount', label: 'Amount', type: 'number', required: true, min: 1, max: 100 }
  ];

  const result = validateForm(fields, { title: '  A listing  ', amount: '42' });

  assert.equal(result.ok, true);
  assert.deepEqual(result.values, { title: 'A listing', amount: 42 });
});

test('validateForm normalizes checkbox values consistently', () => {
  const field = [{ name: 'enabled', label: 'Enabled', type: 'checkbox' }];

  for (const value of [true, 'true', 'on']) {
    assert.equal(validateForm(field, { enabled: value }).values.enabled, true);
  }
  for (const value of [false, 'false', undefined, null, 'yes']) {
    assert.equal(validateForm(field, { enabled: value }).values.enabled, false);
  }
});

test('validateForm applies optional defaults to empty values', () => {
  const fields = [
    { name: 'location', label: 'Location', type: 'text', default: 'Remote' },
    { name: 'note', label: 'Note', type: 'text' }
  ];

  const result = validateForm(fields, { location: '', note: '' });

  assert.equal(result.ok, true);
  assert.deepEqual(result.values, { location: 'Remote', note: '' });
});
