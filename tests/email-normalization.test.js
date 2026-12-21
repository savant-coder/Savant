const test = require('node:test');
const assert = require('node:assert/strict');
const { normaliseEmail } = require('../shared/email');

test('trims surrounding whitespace', () => {
  assert.equal(normaliseEmail('  student@example.com  '), 'student@example.com');
});

test('normalizes mixed-case addresses to lowercase', () => {
  assert.equal(normaliseEmail('Student.Name@Example.COM'), 'student.name@example.com');
});

test('handles missing and non-string values consistently', () => {
  assert.equal(normaliseEmail(undefined), '');
  assert.equal(normaliseEmail(null), '');
  assert.equal(normaliseEmail(123), '123');
});

test('does not remove internal characters or rewrite plus addressing', () => {
  assert.equal(normaliseEmail(' First.Last+tag@Example.com '), 'first.last+tag@example.com');
});
