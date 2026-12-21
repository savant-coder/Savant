const test = require('node:test');
const assert = require('node:assert/strict');
const { safePdfFilename } = require('../shared/file-names');

test('uses a default filename for missing or empty input', () => {
  assert.equal(safePdfFilename(undefined), 'CV.pdf');
  assert.equal(safePdfFilename(''), 'CV.pdf');
});

test('removes characters outside the allowed filename set', () => {
  assert.equal(safePdfFilename('../../my résumé<script>.pdf'), '....my rsumscript.pdf');
});

test('limits the sanitized filename to 120 characters', () => {
  assert.equal(safePdfFilename('a'.repeat(130) + '.pdf').length, 120);
});

test('preserves ordinary spaces, dots, parentheses, underscores and hyphens', () => {
  assert.equal(safePdfFilename('Final_CV (2026)-v2.pdf'), 'Final_CV (2026)-v2.pdf');
});
