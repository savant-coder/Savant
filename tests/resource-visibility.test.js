const test = require('node:test');
const assert = require('node:assert/strict');
const { visibility } = require('../shared/resource-visibility');

test('private resources are restricted to their owner for every role', () => {
  assert.equal(visibility('transactions', { private: true }, { role: 'admin' }), 't.owner_id=$1');
  assert.equal(visibility('transactions', { private: true }, { role: 'student' }), 't.owner_id=$1');
});

test('moderated resources show approved items and the viewer own items to students', () => {
  assert.equal(
    visibility('opportunities', { moderated: true }, { role: 'student' }),
    "(t.status='Approved' or t.owner_id=$1)"
  );
});

test('admins can see all moderated resources', () => {
  assert.equal(visibility('competitions', { moderated: true }, { role: 'admin' }), 'true');
});

test('ordinary public resources remain visible to all viewers', () => {
  assert.equal(visibility('gigs', {}, { role: 'student' }), 'true');
  assert.equal(visibility('gigs', {}, { role: 'admin' }), 'true');
});

test('private visibility takes precedence over moderation settings', () => {
  assert.equal(
    visibility('records', { private: true, moderated: true }, { role: 'admin' }),
    't.owner_id=$1'
  );
});
