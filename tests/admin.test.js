/**
 * Admin console tests. Needs TEST_DATABASE_URL (a disposable database with supabase/schema.sql applied).
 */
require('dotenv').config();
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

if (!process.env.TEST_DATABASE_URL) {
  test('admin tests require TEST_DATABASE_URL', { skip: 'Set TEST_DATABASE_URL.' }, () => {});
} else {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.NODE_ENV = 'test';
  process.env.CAPTCHA_TEST_BYPASS = 'true';
  process.env.SESSION_SECRET ||= 'savant-integration-test-secret-32-characters-min';
  process.env.ADMIN_EMAILS = '';
  delete process.env.SMTP_HOST; delete process.env.BREVO_API_KEY; delete process.env.EMAIL_USER; delete process.env.EMAIL_APP_PASSWORD;
  const { app, pool } = require('../server');
  const id = crypto.randomUUID().slice(0, 8);
  const PASSWORD = 'Str0ng!Passw0rd';
  const OWNER = 'savant8wd@gmail.com';
  const created = [];
  let server, base;
  before(async () => {
    // The owner email must be free for this test (it is never a real account in the test database).
    await pool.query('delete from public.users where email=$1', [OWNER]);
    server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await pool.query('delete from public.users where email=any($1)', [[...created, OWNER]]);
    server.closeAllConnections?.(); await new Promise(r => server.close(r)); await pool.end();
  });
  function client() {
    let cookie = '';
    return async (method, p, body) => {
      const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
      let data = {}; try { data = await res.json(); } catch { /* empty */ }
      return { status: res.status, data };
    };
  }
  async function signUp(call, email, name) {
    created.push(email);
    const reg = await call('POST', '/api/auth/register', { name, email, college: 'Test College', course: 'B.Tech', password: PASSWORD, confirmPassword: PASSWORD, captchaToken: 'test-captcha-pass' });
    const ver = await call('POST', '/api/auth/verify-email', { email, code: reg.data.devCode });
    assert.equal(ver.status, 201, JSON.stringify(ver.data));
    return ver.data.user;
  }
  const login = (call, email) => call('POST', '/api/auth/login', { email, password: PASSWORD, captchaToken: 'test-captcha-pass' });

  let owner, ownerUser, student, studentUser, other, otherUser;
  before(async () => {
    while (!base) await new Promise(r => setTimeout(r, 10));
    owner = client(); student = client(); other = client();
    ownerUser = await signUp(owner, OWNER, 'Savant Team');
    studentUser = await signUp(student, `adm-student-${id}@example.test`, 'Sam Student');
    otherUser = await signUp(other, `adm-other-${id}@example.test`, 'Olu Other');
  });

  test('savant8wd@gmail.com is an administrator, and stays one', async () => {
    assert.equal(ownerUser.role, 'admin');
    await pool.query("update public.users set role='student' where email=$1", [OWNER]);
    assert.equal((await owner('GET', '/api/auth/me')).data.user.role, 'admin', 'restored on the next request');
  });

  test('students cannot use any admin route', async () => {
    for (const [m, p, b] of [['GET', '/api/admin/overview'], ['GET', '/api/admin/users'], ['PATCH', `/api/admin/users/${otherUser.id}/role`, { role: 'admin' }], ['PATCH', `/api/admin/users/${otherUser.id}/suspension`, { suspended: true, reason: 'nope nope' }], ['GET', '/api/admin/queue'], ['GET', '/api/support/admin/tickets'], ['GET', '/api/admin/complaints']]) {
      assert.equal((await student(m, p, b)).status, 403, `${m} ${p}`);
    }
  });

  test('overview and user search', async () => {
    const o = await owner('GET', '/api/admin/overview');
    assert.equal(o.status, 200);
    assert.ok(o.data.users >= 3 && o.data.admins >= 1);
    const r = await owner('GET', `/api/admin/users?q=${encodeURIComponent('adm-student-' + id)}`);
    assert.equal(r.data.users.length, 1);
    assert.equal(r.data.users[0].name, 'Sam Student');
    const admins = await owner('GET', '/api/admin/users?filter=admins');
    assert.ok(admins.data.users.some(u => u.email === OWNER && u.fixedAdmin && u.isYou));
  });

  test('granting and removing admin rights, with the owner protected', async () => {
    assert.equal((await owner('PATCH', `/api/admin/users/${studentUser.id}/role`, { role: 'admin' })).status, 200);
    assert.equal((await student('GET', '/api/admin/overview')).status, 200, 'new admin has access immediately');
    assert.equal((await student('PATCH', `/api/admin/users/${ownerUser.id}/role`, { role: 'student' })).status, 409, 'the team account cannot be demoted');
    assert.equal((await owner('PATCH', `/api/admin/users/${ownerUser.id}/role`, { role: 'student' })).status, 409, 'nobody changes their own role');
    assert.equal((await owner('PATCH', `/api/admin/users/${studentUser.id}/role`, { role: 'superuser' })).status, 400);
    assert.equal((await owner('PATCH', `/api/admin/users/${studentUser.id}/role`, { role: 'student' })).status, 200);
    assert.equal((await student('GET', '/api/admin/overview')).status, 403);
  });

  test('suspension signs the account out, blocks login, and can be undone', async () => {
    assert.equal((await owner('PATCH', `/api/admin/users/${otherUser.id}/suspension`, { suspended: true, reason: '' })).status, 400, 'a reason is required');
    assert.equal((await owner('PATCH', `/api/admin/users/${ownerUser.id}/suspension`, { suspended: true, reason: 'testing self' })).status, 409);
    assert.equal((await owner('PATCH', `/api/admin/users/${otherUser.id}/suspension`, { suspended: true, reason: 'Spam listings after a warning' })).status, 200);
    assert.equal((await other('GET', '/api/summary')).status, 401, 'existing session ends');
    const relog = await login(other, `adm-other-${id}@example.test`);
    assert.equal(relog.status, 403);
    assert.match(relog.data.error, /suspended/);
    const listed = await owner('GET', '/api/admin/users?filter=suspended');
    assert.ok(listed.data.users.some(u => u.id === otherUser.id && u.suspendedReason === 'Spam listings after a warning'));
    assert.equal((await owner('PATCH', `/api/admin/users/${otherUser.id}/suspension`, { suspended: false })).status, 200);
    assert.equal((await login(other, `adm-other-${id}@example.test`)).status, 200);
  });

  test('an administrator cannot be suspended without removing admin rights first', async () => {
    await owner('PATCH', `/api/admin/users/${studentUser.id}/role`, { role: 'admin' });
    assert.equal((await owner('PATCH', `/api/admin/users/${studentUser.id}/suspension`, { suspended: true, reason: 'should fail' })).status, 409);
    await owner('PATCH', `/api/admin/users/${studentUser.id}/role`, { role: 'student' });
  });
}
