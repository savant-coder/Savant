const test = require('node:test');
const assert = require('node:assert/strict');
const { validateForm } = require('../shared/validation');

test('validateForm trims text and converts numeric values', () => {
  const result = validateForm([
    { name: 'title', label: 'Title', type: 'text', required: true, minLength: 2 },
    { name: 'amount', label: 'Amount', type: 'number', required: true, min: 1 }
  ], { title: '  Study notes  ', amount: '125' });
  assert.equal(result.ok, true);
  assert.equal(result.values.title, 'Study notes');
  assert.equal(result.values.amount, 125);
});

test('validateForm normalizes checkbox values and optional defaults', () => {
  const fields = [
    { name: 'enabled', label: 'Enabled', type: 'checkbox' },
    { name: 'location', label: 'Location', type: 'text', default: 'Remote' }
  ];
  assert.deepEqual(validateForm(fields, { enabled: 'on' }).values, { enabled: true, location: 'Remote' });
  assert.deepEqual(validateForm(fields, { enabled: false }).values, { enabled: false, location: 'Remote' });
});
