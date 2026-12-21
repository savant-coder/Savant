const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateField } = require('../shared/validation');

const nameField = { name: 'name', label: 'Name', type: 'text', pattern: 'name' };

test('name validation accepts letters from multiple writing systems', () => {
  for (const value of ['Aarav Sharma', 'Élodie Martin', '李明', 'محمد', 'Zoë O’Connor']) {
    assert.equal(validateField(nameField, value), '');
  }
});

test('name validation rejects leading punctuation and unsupported symbols', () => {
  for (const value of ['-Aarav', '.Name', 'Name_1', 'Name@Home', '123 Name']) {
    assert.match(validateField(nameField, value), /only contain letters/);
  }
});

test('name validation allows ordinary spaces, apostrophes, periods and hyphens', () => {
  for (const value of ["Anne-Marie O'Neil", 'J. R. Smith']) {
    assert.equal(validateField(nameField, value), '');
  }
});
