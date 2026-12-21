const test = require('node:test');
const assert = require('node:assert/strict');
const { redactSecrets } = require('../shared/secret-redaction');

test('redactSecrets removes passwords and one-time codes', () => {
  const result = redactSecrets('password is hunter2 and OTP: 123456');
  assert.equal(result.redacted, true);
  assert.ok(!result.text.includes('hunter2'));
  assert.ok(!result.text.includes('123456'));
});

test('redactSecrets removes card numbers and API-key-like values', () => {
  const result = redactSecrets('Card 4111 1111 1111 1111 key AIza123456789012345678901234');
  assert.equal(result.redacted, true);
  assert.ok(!result.text.includes('4111 1111 1111 1111'));
  assert.ok(!result.text.includes('AIza123456789012345678901234'));
});

test('redactSecrets preserves ordinary text and reports unchanged input', () => {
  assert.deepEqual(redactSecrets('Can you help with my timetable?'), { text: 'Can you help with my timetable?', redacted: false });
});
