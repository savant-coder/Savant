const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateField } = require('../shared/validation');

const field = { name: 'email', label: 'Email', type: 'email', required: true };

test('email validation accepts ordinary addresses', () => {
  for (const value of ['student@example.com', 'first.last+tag@college.edu', 'name@sub.example.org']) {
    assert.equal(validateField(field, value), '');
  }
});

test('email validation rejects missing or malformed address parts', () => {
  for (const value of ['plain-text', '@example.com', 'name@', 'name@example', 'name example@example.com', 'name@@example.com']) {
    assert.equal(validateField(field, value), 'Enter a valid email address.');
  }
});

test('email validation treats surrounding whitespace as input padding', () => {
  assert.equal(validateField(field, '  student@example.com  '), '');
});
