/**
 * Google OAuth integration tests. Requires TEST_DATABASE_URL pointing to a
 * disposable database with the base Savant schema and Google migration applied.
 * Google token exchange/verification is mocked; database/session behavior is real.
 */
require('dotenv').config();
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

if (!process.env.TEST_DATABASE_URL) {
  test('Google OAuth tests require TEST_DATABASE_URL', { skip: 'Set TEST_DATABASE_URL to a disposable PostgreSQL database.' }, () => {});
} else {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.NODE_ENV = 'test';
  process.env.CAPTCHA_TEST_BYPASS = 'true';
  process.env.SESSION_SECRET ||= 'savant-google-oauth-test-secret-32-characters';
  process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'test-only-secret';
  process.env.GOOGLE_REDIRECT_URI = 'http://localhost:3000/api/auth/google/callback';
  process.env.ADMIN_EMAILS = '';
  delete process.env.EMAIL_USER;
  delete process.env.EMAIL_APP_PASSWORD;
  delete process.env.BREVO_API_KEY;

  const { OAuth2Client } = require('google-auth-library');
  const originalGetToken = OAuth2Client.prototype.getToken;
  const originalVerifyIdToken = OAuth2Client.prototype.verifyIdToken;
  let claims;
  const nonceByCode = new Map();
  OAuth2Client.prototype.getToken = async ({ code }) => ({ tokens: { id_token: code === 'bad-token' ? 'bad-token' : `mock:${code}` } });
  let explicitNonce = false;
  OAuth2Client.prototype.verifyIdToken = async ({ idToken }) => {
    if (idToken === 'bad-token') throw new Error('invalid signature');
    const code = String(idToken).slice(5);
    // Use the nonce Google would echo for this sign-in, unless a test deliberately set a wrong one.
    // Each code's nonce is used once, so a later flow never picks up a stale value.
    const fromFlow = nonceByCode.get(code);
    nonceByCode.delete(code);
    return { getPayload: () => ({ ...claims, ...(!explicitNonce && fromFlow ? { nonce: fromFlow } : {}) }) };
  };

  const { app, pool } = require('../server');
  const CAPTCHA = 'test-captcha-pass';
  const PASSWORD = 'Str0ng!Passw0rd';
  const runId = crypto.randomUUID().slice(0, 8);
  const created = [];
  let server;
  let base;

  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    if (created.length) await pool.query('delete from public.users where email=any($1)', [created]);
    await pool.query("delete from public.email_codes where email like $1", [`%oauth-${runId}%`]);
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
    OAuth2Client.prototype.getToken = originalGetToken;
    OAuth2Client.prototype.verifyIdToken = originalVerifyIdToken;
    await pool.end();
  });

  function client() {
    let cookie = '';
    return async (method, path, body) => {
      const response = await fetch(base + path, {
        method, redirect: 'manual',
        headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      let data = {};
      try { data = await response.json(); } catch { /* redirect response */ }
      return { status: response.status, data, location: response.headers.get('location') };
    };
  }

  function setClaims(email, sub, extras = {}) {
    claims = { iss: 'https://accounts.google.com', aud: process.env.GOOGLE_CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 300,
      nonce: activeNonce, email, email_verified: true, sub, name: 'Google Test User', ...extras };
    explicitNonce = Object.prototype.hasOwnProperty.call(extras, 'nonce');
  }
  let activeNonce = '';
  async function beginGoogle(call, intent = 'login') {
    const start = await call('POST', '/api/auth/google/start', { intent, captchaToken: CAPTCHA });
    assert.equal(start.status, 200, JSON.stringify(start.data));
    const u = new URL(start.data.url);
    const nonce = u.searchParams.get('nonce');
    activeNonce = nonce;
    return { callback: (code = 'good-code', state = u.searchParams.get('state')) => {
      nonceByCode.set(code, nonce);
      return call('GET', `/api/auth/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state || '')}`);
    } };
  }
  async function signUp(call, email) {
    created.push(email);
    const r = await call('POST', '/api/auth/register', { name: 'Existing Student', email, college: 'College', course: 'B.Tech', city: 'Pune', password: PASSWORD, confirmPassword: PASSWORD, captchaToken: CAPTCHA });
    assert.equal(r.status, 202, JSON.stringify(r.data));
    const v = await call('POST', '/api/auth/verify-email', { email, code: r.data.devCode });
    assert.equal(v.status, 201, JSON.stringify(v.data));
    return v.data.user;
  }

  test('concurrent email verification consumes a one-time code only once', async () => {
    const email = `oauth-${runId}-otp-race@example.test`;
    created.push(email);
    const issuer = client();
    const issued = await issuer('POST', '/api/auth/register', {
      name: 'OTP Race User', email, college: 'College', course: 'B.Tech', city: 'Pune',
      password: PASSWORD, confirmPassword: PASSWORD, captchaToken: CAPTCHA
    });
    assert.equal(issued.status, 202, JSON.stringify(issued.data));
    const [first, second] = await Promise.all([
      client()('POST', '/api/auth/verify-email', { email, code: issued.data.devCode }),
      client()('POST', '/api/auth/verify-email', { email, code: issued.data.devCode })
    ]);
    assert.deepEqual([first.status, second.status].sort(), [201, 400]);
    assert.match((first.status === 400 ? first : second).data.error, /No active code/);
    const count = await pool.query('select count(*)::int as n from public.users where email=$1', [email]);
    assert.equal(count.rows[0].n, 1);
  });

  test('Google login creates a verified Gmail account once and signs it in again', async () => {
    const email = `oauth-${runId}@gmail.com`; created.push(email);
    const call = client();
    setClaims(email, `sub-${runId}`);
    const first = await beginGoogle(call, 'register');
    const createdResponse = await first.callback();
    assert.equal(createdResponse.status, 302);
    assert.equal((await call('GET', '/api/auth/me')).data.user.email, email);
    const count = await pool.query('select count(*)::int as n from public.users where email=$1 and google_sub=$2 and email_verified_at is not null', [email, `sub-${runId}`]);
    assert.equal(count.rows[0].n, 1);

    const second = await beginGoogle(client());
    const repeat = await second.callback();
    assert.equal(repeat.status, 302);
    const countAfter = await pool.query('select count(*)::int as n from public.users where google_sub=$1', [`sub-${runId}`]);
    assert.equal(countAfter.rows[0].n, 1);
  });

  test('external Google email requires Savant OTP before account creation', async () => {
    const email = `oauth-${runId}-external@example.test`; created.push(email);
    const call = client();
    setClaims(email, `external-sub-${runId}`, { email_verified: false });
    const flow = await beginGoogle(call);
    const response = await flow.callback();
    assert.equal(response.status, 302);
    const location = new URL(response.location, base);
    assert.equal(location.searchParams.get('googleVerify'), '1');
    assert.equal(location.searchParams.has('email'), false);
    const pending = await call('GET', '/api/auth/google/verification');
    assert.equal(pending.data.email, email);
    assert.equal((await pool.query('select 1 from public.users where email=$1', [email])).rowCount, 0);
    const code = pending.data.devCode;
    assert.match(code, /^\d{6}$/);
    const verified = await call('POST', '/api/auth/verify-email', { email, code });
    assert.equal(verified.status, 201, JSON.stringify(verified.data));
    assert.equal(verified.data.user.email, email);
    assert.equal((await pool.query('select google_sub from public.users where email=$1', [email])).rows[0].google_sub, `external-sub-${runId}`);
  });

  test('matching email never auto-links; explicit authenticated linking succeeds', async () => {
    const email = `oauth-${runId}-link@example.test`; created.push(email);
    const account = client();
    const original = await signUp(account, email);
    const mismatch = client();
    setClaims(email, `unrequested-sub-${runId}`);
    const google = await beginGoogle(mismatch);
    const denied = await google.callback();
    assert.match(denied.location, /authError=google_existing/);
    assert.equal((await pool.query('select google_sub from public.users where id=$1', [original.id])).rows[0].google_sub, null);

    const link = await account('POST', '/api/account/google/start', { password: PASSWORD });
    assert.equal(link.status, 200, JSON.stringify(link.data));
    const u = new URL(link.data.url);
    activeNonce = u.searchParams.get('nonce');
    setClaims('different-google-address@gmail.com', `explicit-sub-${runId}`);
    const callback = await account('GET', `/api/auth/google/callback?code=good-code&state=${encodeURIComponent(u.searchParams.get('state'))}`);
    assert.equal(callback.status, 302);
    assert.match(callback.location, /google=linked/);
    assert.equal((await pool.query('select google_sub from public.users where id=$1', [original.id])).rows[0].google_sub, `explicit-sub-${runId}`);
  });

  test('invalid OAuth state and invalid ID token are rejected', async () => {
    const call = client();
    const stateFlow = await beginGoogle(call);
    const wrong = await stateFlow.callback('good-code', 'wrong-state');
    assert.match(wrong.location, /authError=google_state/);

    const tokenFlow = await beginGoogle(client());
    setClaims(`oauth-${runId}-invalid@gmail.com`, `invalid-sub-${runId}`);
    const invalid = await tokenFlow.callback('bad-token');
    assert.match(invalid.location, /authError=google_invalid/);

    const nonceFlow = await beginGoogle(client());
    setClaims(`oauth-${runId}-nonce@gmail.com`, `nonce-sub-${runId}`, { nonce: 'wrong-nonce' });
    const badNonce = await nonceFlow.callback();
    assert.match(badNonce.location, /authError=google_invalid/);
    assert.equal((await pool.query('select 1 from public.users where email=$1', [`oauth-${runId}-invalid@gmail.com`])).rowCount, 0);
  });

  test('Google OAuth initiation rejects cross-origin requests', async () => {
    const response = await fetch(base + '/api/auth/google/start', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://attacker.example' },
      body: JSON.stringify({ intent: 'login', captchaToken: CAPTCHA })
    });
    assert.equal(response.status, 403);
  });

  test('concurrent Google account creation keeps one row for the identity', async () => {
    const email = `oauth-${runId}-race@gmail.com`; created.push(email);
    const first = await beginGoogle(client());
    const second = await beginGoogle(client());
    setClaims(email, `race-sub-${runId}`);
    const [a, b] = await Promise.all([first.callback('race-first'), second.callback('race-second')]);
    assert.equal(a.status, 302);
    assert.equal(b.status, 302);
    const count = await pool.query('select count(*)::int as n from public.users where email=$1 and google_sub=$2', [email, `race-sub-${runId}`]);
    assert.equal(count.rows[0].n, 1);
  });

  test('unique Google identity cannot be linked to a second Savant account; password login remains available', async () => {
    const emailA = `oauth-${runId}-a@example.test`;
    const emailB = `oauth-${runId}-b@example.test`;
    created.push(emailA, emailB);
    const first = client(); const userA = await signUp(first, emailA);
    const sharedSub = `duplicate-sub-${runId}`;
    const firstLink = await first('POST', '/api/account/google/start', { password: PASSWORD });
    const u1 = new URL(firstLink.data.url); activeNonce = u1.searchParams.get('nonce');
    setClaims('provider@gmail.com', sharedSub);
    await first('GET', `/api/auth/google/callback?code=good-code&state=${encodeURIComponent(u1.searchParams.get('state'))}`);

    const second = client(); const userB = await signUp(second, emailB);
    const secondLink = await second('POST', '/api/account/google/start', { password: PASSWORD });
    const u2 = new URL(secondLink.data.url); activeNonce = u2.searchParams.get('nonce');
    setClaims('provider@gmail.com', sharedSub);
    const duplicate = await second('GET', `/api/auth/google/callback?code=good-code&state=${encodeURIComponent(u2.searchParams.get('state'))}`);
    assert.match(duplicate.location, /authError=google_link/);
    const owner = await pool.query('select id from public.users where google_sub=$1', [sharedSub]);
    assert.equal(owner.rows[0].id, userA.id);
    const login = await client()('POST', '/api/auth/login', { email: emailB, password: PASSWORD, captchaToken: CAPTCHA });
    assert.equal(login.status, 200, JSON.stringify(login.data));
    assert.equal(login.data.user.email, emailB);
    assert.equal(userB.email, emailB);
  });
}
