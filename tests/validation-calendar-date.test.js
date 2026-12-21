const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateField } = require('../shared/validation');

const dateField = { name: 'deadline', label: 'Deadline', type: 'date' };

test('date validation accepts real calendar dates, including leap days', () => {
  for (const value of ['2024-02-29', '2025-02-28', '2026-12-31']) {
    assert.equal(validateField(dateField, value), '');
  }
});

test('date validation rejects dates that JavaScript would normalize', () => {
  for (const value of ['2025-02-29', '2024-02-30', '2024-04-31', '2026-13-01', '2026-00-10']) {
    assert.equal(validateField(dateField, value), 'Choose a valid date.');
  }
});

test('date validation rejects non-ISO and empty required values', () => {
  assert.equal(validateField(dateField, '01/02/2026'), 'Choose a valid date.');
  assert.equal(validateField(dateField, ''), 'Deadline is required.');
});
