const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateField } = require('../shared/validation');

const linkField = { name: 'url', label: 'Link', type: 'text', url: true };

test('profile links accept HTTP and HTTPS URLs with a dotted host', () => {
  assert.equal(validateField(linkField, 'https://example.com/portfolio'), '');
  assert.equal(validateField(linkField, 'http://example.org'), '');
});

test('profile links reject unsupported schemes and malformed hosts', () => {
  for (const value of [
    'ftp://example.com/file',
    'javascript://example.com',
    'https://localhost/path',
    'https://example',
    'https://example.com/my portfolio'
  ]) {
    assert.match(validateField(linkField, value), /full link starting with https/);
  }
});

test('optional blank profile links remain valid', () => {
  assert.equal(validateField(linkField, ''), '');
  assert.equal(validateField(linkField, '   '), '');
});
