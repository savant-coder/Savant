const test = require('node:test');
const assert = require('node:assert/strict');
const { toDateString } = require('../shared/date-format');

test('formats single-digit month and day with leading zeroes', () => {
  const date = new Date(2026, 0, 5, 12);
  assert.equal(toDateString(date), '2026-01-05');
});

test('formats the final day of a month', () => {
  assert.equal(toDateString(new Date(2024, 1, 29, 12)), '2024-02-29');
  assert.equal(toDateString(new Date(2026, 11, 31, 12)), '2026-12-31');
});

test('uses local calendar components rather than UTC conversion', () => {
  const date = new Date(2026, 6, 1, 0, 30);
  assert.equal(toDateString(date), '2026-07-01');
});

test('does not mutate the supplied Date object', () => {
  const date = new Date(2025, 8, 9, 14);
  const before = date.getTime();
  assert.equal(toDateString(date), '2025-09-09');
  assert.equal(date.getTime(), before);
});
