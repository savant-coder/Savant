const test = require('node:test');
const assert = require('node:assert/strict');
const { validateField } = require('../shared/validation');

const field = {
  name: 'startDate',
  label: 'Start',
  type: 'text',
  maxLength: 7,
  monthDate: true
};

test('month-date validation accepts valid months across the calendar', () => {
  for (const value of ['0001-01', '2024-02', '2026-12', '9999-12']) {
    assert.equal(validateField(field, value), '', value);
  }
});

test('month-date validation rejects malformed and out-of-range months', () => {
  for (const value of [
    '2024-00',
    '2024-13',
    '2024-1',
    '24-01',
    '2024/01',
    '2024-001',
    'abcd-ef',
    '2024- 1'
  ]) {
    assert.match(validateField(field, value), /must look like 2024-07/, value);
  }
});

test('month-date validation trims surrounding whitespace before checking', () => {
  assert.equal(validateField(field, ' 2025-09 '), '');
});

test('month-date validation enforces the configured field length', () => {
  assert.match(validateField({ ...field, maxLength: 6 }, '2025-09x'), /at most 6 characters/);
});
