const test = require('node:test');
const assert = require('node:assert/strict');
const { publicUser } = require('../shared/public-user');

test('serializes the documented public profile fields', () => {
  const result = publicUser({
    id: 'user-1',
    name: 'A Student',
    email: 'student@college.ac.in',
    role: 'student',
    college: 'Example College',
    course: 'BBA',
    city: 'Mumbai',
    bio: 'A short bio',
    skills: 'Research, Excel',
    monthly_budget: '12500',
    email_verified_at: '2026-01-01',
    created_at: '2025-01-01',
    last_login_at: '2026-12-01',
    avatar_id: 'avatar-1',
    headline: 'Student',
    links: 'https://example.com',
    resume_id: 'resume-1',
    username: 'astudent',
    allow_dms: true
  });

  assert.deepEqual(result, {
    id: 'user-1',
    name: 'A Student',
    email: 'student@college.ac.in',
    role: 'student',
    college: 'Example College',
    course: 'BBA',
    city: 'Mumbai',
    bio: 'A short bio',
    skills: 'Research, Excel',
    monthlyBudget: 12500,
    emailVerified: true,
    createdAt: '2025-01-01',
    lastLoginAt: '2026-12-01',
    avatarUrl: '/api/media/avatar-1',
    headline: 'Student',
    links: 'https://example.com',
    resumeId: 'resume-1',
    verification: 'verified',
    username: 'astudent',
    allowDms: true
  });
});

test('uses safe defaults for optional profile values', () => {
  const result = publicUser({ id: 'user-2', email: 'student@gmail.com' });
  assert.equal(result.monthlyBudget, 0);
  assert.equal(result.emailVerified, false);
  assert.equal(result.avatarUrl, null);
  assert.equal(result.headline, '');
  assert.equal(result.links, '');
  assert.equal(result.resumeId, null);
  assert.equal(result.username, null);
  assert.equal(result.allowDms, true);
  assert.equal(result.verification, null);
});

test('never includes password or database-only fields', () => {
  const result = publicUser({
    id: 'user-3',
    password_hash: 'secret-hash',
    monthly_budget: 500,
    suspended_at: '2026-01-01',
    allow_dms: false
  });
  assert.equal(Object.hasOwn(result, 'password_hash'), false);
  assert.equal(Object.hasOwn(result, 'suspended_at'), false);
  assert.equal(result.allowDms, false);
});
