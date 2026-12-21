const test = require('node:test');
const assert = require('node:assert/strict');
const { validateForm } = require('../shared/validation');

const fields = [
  { name: 'password', label: 'Password', type: 'password', required: true, strong: true },
  { name: 'confirmPassword', label: 'Confirm password', type: 'password', required: true, matches: 'password' }
];

test('preserves leading and trailing whitespace in password values', () => {
  const password = ' Abcdef1! ';
  const result = validateForm(fields, { password, confirmPassword: password });
  assert.equal(result.ok, true);
  assert.equal(result.values.password, password);
  assert.equal(result.values.confirmPassword, password);
});

test('does not treat whitespace-trimmed confirmation as an exact match', () => {
  const result = validateForm(fields, {
    password: ' Abcdef1! ',
    confirmPassword: 'Abcdef1!'
  });
  assert.equal(result.ok, false);
  assert.equal(result.errors.confirmPassword, 'Passwords do not match.');
});

test('does not trim password values while normalizing ordinary text fields', () => {
  const result = validateForm([
    ...fields,
    { name: 'displayName', label: 'Display name', type: 'text', required: true }
  ], {
    password: ' Abcdef1! ',
    confirmPassword: ' Abcdef1! ',
    displayName: '  A Student  '
  });
  assert.equal(result.values.password, ' Abcdef1! ');
  assert.equal(result.values.displayName, 'A Student');
});
