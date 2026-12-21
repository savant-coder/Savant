const test = require('node:test');
const assert = require('node:assert/strict');
const { parseMonthlyBudget, MAX_MONTHLY_BUDGET } = require('../shared/budget');

test('accepts numeric values and numeric strings', () => {
  assert.equal(parseMonthlyBudget(12500), 12500);
  assert.equal(parseMonthlyBudget('12500'), 12500);
  assert.equal(parseMonthlyBudget('0'), 0);
});

test('accepts both inclusive range boundaries', () => {
  assert.equal(parseMonthlyBudget(0), 0);
  assert.equal(parseMonthlyBudget(MAX_MONTHLY_BUDGET), MAX_MONTHLY_BUDGET);
});

test('rejects negative and over-limit budgets', () => {
  assert.equal(parseMonthlyBudget(-1), null);
  assert.equal(parseMonthlyBudget(MAX_MONTHLY_BUDGET + 1), null);
});

test('rejects non-numeric and non-finite values', () => {
  for (const value of ['abc', '12,500', NaN, Infinity, -Infinity, undefined]) {
    assert.equal(parseMonthlyBudget(value), null);
  }
});

test('preserves JavaScript Number coercion for empty and null values', () => {
  assert.equal(parseMonthlyBudget(''), 0);
  assert.equal(parseMonthlyBudget(null), 0);
});
