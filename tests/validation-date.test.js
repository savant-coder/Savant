const test = require('node:test');
const assert = require('node:assert/strict');
const { isValidISODate, validateField } = require('../shared/validation');

test('isValidISODate accepts real calendar dates', () => {
  for (const value of ['2024-02-29', '2025-01-31', '2000-02-29']) assert.equal(isValidISODate(value), true, value);
});

test('isValidISODate rejects impossible and malformed dates', () => {
  for (const value of ['2025-02-29', '2025-02-31', '2025-13-01', '2025-00-10', '2025-2-01', '', null]) assert.equal(isValidISODate(value), false, String(value));
});

test('date fields reject impossible calendar dates', () => {
  assert.equal(validateField({ name: 'deadline', label: 'Deadline', type: 'date', required: true }, '2025-02-31'), 'Choose a valid date.');
});
