const test = require('node:test');
const assert = require('node:assert/strict');
const { validateField } = require('../shared/validation');

const passwordField = { name: 'password', label: 'Password', type: 'password', strong: true };

test('strong passwords accept the 128-character maximum', () => {
  const password = 'Aa1!'.repeat(32);
  assert.equal(password.length, 128);
  assert.equal(validateField(passwordField, password), '');
});

test('strong passwords reject values longer than 128 characters', () => {
  const password = 'Aa1!'.repeat(32) + 'x';
  assert.equal(password.length, 129);
  assert.equal(validateField(passwordField, password), 'Password must be at most 128 characters.');
});
