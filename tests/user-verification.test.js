const test = require('node:test');
const assert = require('node:assert/strict');
const { verificationOf, COLLEGE_DOMAIN } = require('../shared/user-verification');

test('recognizes common academic email domain suffixes', () => {
  for (const email of ['student@university.edu', 'student@college.ac.in', 'student@school.edu.in', 'student@dept.example.ac.uk']) {
    assert.equal(verificationOf({ email }), 'verified', email);
  }
});

test('does not infer verification from ordinary commercial domains', () => {
  for (const email of ['student@gmail.com', 'student@example.org', 'student@college.in']) {
    assert.equal(verificationOf({ email }), null, email);
  }
});

test('an explicit student verification timestamp takes precedence', () => {
  assert.equal(verificationOf({ email: 'student@gmail.com', verified_at: '2026-01-01' }), 'verified');
});

test('email verification remains distinct from student verification', () => {
  assert.equal(verificationOf({ email: 'student@gmail.com', email_verified_at: '2026-01-01' }), 'email');
});

test('missing user email is handled safely', () => {
  assert.equal(verificationOf({}), null);
  assert.equal(verificationOf({ email: null }), null);
});

test('exports the college-domain matcher for direct boundary checks', () => {
  assert.equal(COLLEGE_DOMAIN.test('student@university.edu'), true);
  assert.equal(COLLEGE_DOMAIN.test('student@gmail.com'), false);
});
