const test = require('node:test');
const assert = require('node:assert/strict');
const { validateField, todayISO } = require('../shared/validation');

function shiftDate(iso, days) {
  const date = new Date(`${iso}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

test('notPast date fields reject yesterday during creation', () => {
  const field = { name: 'deadline', label: 'Deadline', type: 'date', notPast: true };
  assert.match(validateField(field, shiftDate(todayISO(), -1)), /cannot be in the past/);
});

test('notPast date fields accept today and future dates during creation', () => {
  const field = { name: 'deadline', label: 'Deadline', type: 'date', notPast: true };
  assert.equal(validateField(field, todayISO()), '');
  assert.equal(validateField(field, shiftDate(todayISO(), 1)), '');
});

test('notPast restrictions do not block existing past dates in edit mode', () => {
  const field = { name: 'deadline', label: 'Deadline', type: 'date', notPast: true };
  assert.equal(validateField(field, shiftDate(todayISO(), -1), {}, 'edit'), '');
});

test('notFuture date fields reject tomorrow but accept today', () => {
  const field = { name: 'date', label: 'Date', type: 'date', notFuture: true };
  assert.match(validateField(field, shiftDate(todayISO(), 1)), /cannot be in the future/);
  assert.equal(validateField(field, todayISO()), '');
});
