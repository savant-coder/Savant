const test = require('node:test');
const assert = require('node:assert/strict');
const { validateField } = require('../shared/validation');

const field = { name: 'url', label: 'Link', type: 'text', url: true, maxLength: 300 };

test('accepts absolute HTTP and HTTPS links', () => {
  assert.equal(validateField(field, 'https://example.com/profile'), '');
  assert.equal(validateField(field, 'http://example.com/profile'), '');
});

test('rejects links without an HTTP(S) scheme', () => {
  assert.match(validateField(field, 'example.com/profile'), /full link/);
  assert.match(validateField(field, '//example.com/profile'), /full link/);
});

test('rejects non-web schemes', () => {
  assert.match(validateField(field, 'javascript:alert(1)'), /full link/);
  assert.match(validateField(field, 'data:text/html,hello'), /full link/);
  assert.match(validateField(field, 'ftp://example.com/file'), /full link/);
});

test('rejects whitespace inside a URL', () => {
  assert.match(validateField(field, 'https://example.com/my profile'), /full link/);
});
