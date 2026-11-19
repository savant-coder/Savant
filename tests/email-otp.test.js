require('dotenv').config();
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

if (!process.env.TEST_DATABASE_URL) {
  test('email OTP integration tests require TEST_DATABASE_URL', { skip: 'Set TEST_DATABASE_URL to a dedicated disposable Supabase/PostgreSQL database.' }, () => {});
} else {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET ||= 'savant-email-otp-integration-secret-32chars';
  process.env.OTP_HASH_SECRET ||= 'savant-email-otp-test-hash-secret-32chars';
  process.env.EMAIL_USER ||= 'savant8wd@gmail.com';
  process.env.EMAIL_APP_PASSWORD ||= 'test-only-not-a-real-app-password';

  const sentMail = [];
  const nodemailer = require('nodemailer');
  nodemailer.createTransport = () => ({
    sendMail: async message => { sentMail.push(message); return { messageId: 'test-message' }; },
    verify: async () => true
  });
  const nativeFetch = global.fetch;
  global.fetch = async (url, options) => String(url).includes('google.com/recaptcha/api/siteverify')
    ? { ok: true, json: async () => ({ success: true }) }
    : nativeFetch(url, options);

  const { app, pool } = require('../server');
  const server = app.listen(0, '127.0.0.1');
  const baseUrl = new Promise(resolve => server.once('listening', () => resolve('http://127.0.0.1:' + server.address().port)));
  let ipCounter = 10;
  after(async () => {
    global.fetch = nativeFetch;
    server.closeAllConnections?.();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await pool.end();
  });

  async function request(path, body, options = {}) {
    const base = await baseUrl;
    return fetch(base + path, {
      method: options.method || 'POST',
      headers: { 'content-type': 'application/json', origin: await baseUrl, 'x-forwarded-for': '198.51.100.' + ipCounter++, ...(options.cookie ? { cookie: options.cookie } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  }
  function registration(email) {
    return { name: 'OTP Test User', email, password: 'Correct horse battery 42!', college: 'Test College', course: 'Computer Science', captchaToken: 'test-token' };
  }
  function latestCode() {
    const mail = sentMail.at(-1);
    assert.ok(mail, 'verification email should be sent');
    const match = mail.text.match(/code is (\d{6})/);
    assert.ok(match, 'message should contain a six digit code');
    return match[1];
  }
  async function createVerified(email) {
    const hash = await require('bcryptjs').hash('Correct horse battery 42!', 4);
    const { rows } = await pool.query(
      'insert into public.users(name,email,password_hash,college,course,email_verified) values($1,$2,$3,$4,$5,true) returning id',
      ['Existing User', email, hash, 'Test College', 'Computer Science']
    );
    return rows[0].id;
  }

  test('registration, duplicate handling, failed attempts, resend, and successful verification', async () => {
    const email = 'otp-' + crypto.randomUUID() + '@example.test';
    try {
      const base = await baseUrl;
      const crossOrigin = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://attacker.example' }, body: JSON.stringify(registration(email)) });
      assert.equal(crossOrigin.status, 403, 'cross-origin authentication posts are rejected');
      const register = await request('/api/auth/register', registration(email));
      assert.equal(register.status, 202);
      assert.equal(sentMail.length, 1, 'registration should deliver verification mail');
      assert.match(sentMail[0].from, /savant8wd@gmail.com/);
      const otp = latestCode();
      const duplicate = await request('/api/auth/register', registration(email));
      assert.equal(duplicate.status, 202, 'duplicate registration should not reveal account status');
      assert.deepEqual(await duplicate.json(), await register.json(), 'new and existing registrations must receive the same response');
      assert.equal(sentMail.length, 1, 'duplicate should not issue another OTP during cooldown');

      const beforeLogin = await request('/api/auth/login', { email, password: 'Correct horse battery 42!', captchaToken: 'test-token' });
      assert.equal(beforeLogin.status, 403, 'unverified accounts cannot log in');

      const wrongOtp = otp === '999999' ? '999998' : '999999';
      const bad = await request('/api/auth/verify-email', { email, otp: wrongOtp });
      assert.equal(bad.status, 400, 'incorrect code is rejected');
      const unknownCode = await request('/api/auth/verify-email', { email: 'missing-' + crypto.randomUUID() + '@example.test', otp: '123456' });
      assert.deepEqual(await unknownCode.json(), await bad.json(), 'OTP errors must not reveal whether an email is registered');
      const resendTooSoon = await request('/api/auth/resend-otp', { email });
      assert.equal(resendTooSoon.status, 202, 'resend response is generic');
      const unknownResend = await request('/api/auth/resend-otp', { email: 'missing-' + crypto.randomUUID() + '@example.test' });
      assert.deepEqual(await unknownResend.json(), await resendTooSoon.json(), 'resend responses must not reveal account status');
      await pool.query('update public.users set email_otp_last_sent_at=now()-interval \'61 seconds\' where email=$1', [email]);
      assert.equal((await request('/api/auth/resend-otp', { email })).status, 202);
      const newOtp = latestCode();
      assert.notEqual(newOtp, otp, 'resending invalidates the prior code');
      const verified = await request('/api/auth/verify-email', { email, otp: newOtp });
      assert.equal(verified.status, 200);
      assert.ok(verified.headers.get('set-cookie'), 'successful verification creates an authenticated session');
      const user = await pool.query('select email_verified,email_otp_hash from public.users where email=$1', [email]);
      assert.equal(user.rows[0].email_verified, true);
      assert.equal(user.rows[0].email_otp_hash, null);
    } finally {
      await pool.query('delete from public.users where email=$1', [email]);
    }
  });

  test('expired codes and five incorrect attempts cannot verify', async () => {
    const email = 'otp-expiry-' + crypto.randomUUID() + '@example.test';
    try {
      await request('/api/auth/register', registration(email));
      await pool.query('update public.users set email_otp_expires_at=now()-interval \'1 second\' where email=$1', [email]);
      assert.equal((await request('/api/auth/verify-email', { email, otp: latestCode() })).status, 400, 'expired code is rejected');

      const validOtp = latestCode();
      const wrongOtp = validOtp === '999999' ? '999998' : '999999';
      await pool.query('update public.users set email_otp_expires_at=now()+interval \'10 minutes\',email_otp_attempts=0 where email=$1', [email]);
      for (let attempt = 0; attempt < 5; attempt++) {
        const result = await request('/api/auth/verify-email', { email, otp: wrongOtp });
        assert.equal(result.status, 400);
      }
      const account = await pool.query('select email_verified,email_otp_hash,email_otp_attempts from public.users where email=$1', [email]);
      assert.equal(account.rows[0].email_verified, false);
      assert.equal(account.rows[0].email_otp_hash, null);
      assert.equal(account.rows[0].email_otp_attempts, 5);
    } finally {
      await pool.query('delete from public.users where email=$1', [email]);
    }
  });


  test('OTP request limit is enforced per IP across requests', async () => {
    const ip = '198.51.100.250', base = await baseUrl;
    const ipHash = crypto.createHmac('sha256', process.env.OTP_HASH_SECRET).update(ip).digest('hex');
    try {
      for (let attempt = 0; attempt < 10; attempt++) {
        const response = await fetch(base + '/api/auth/resend-otp', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': ip },
          body: JSON.stringify({ email: 'not-an-email' })
        });
        assert.equal(response.status, 202);
      }
      const limited = await fetch(base + '/api/auth/resend-otp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: base, 'x-forwarded-for': ip },
        body: JSON.stringify({ email: 'not-an-email' })
      });
      assert.equal(limited.status, 429);
    } finally {
      await pool.query('delete from public.email_otp_rate_limits where ip_hash=$1', [ipHash]);
    }
  });

  test('existing verified users can still log in', async () => {
    const email = 'otp-existing-' + crypto.randomUUID() + '@example.test';
    try {
      await createVerified(email);
      const login = await request('/api/auth/login', { email, password: 'Correct horse battery 42!', captchaToken: 'test-token' });
      assert.equal(login.status, 200);
      const cookie = login.headers.get('set-cookie');
      assert.ok(cookie);
      const base = await baseUrl;
      const profile = await fetch(base + '/api/profile', { headers: { cookie: cookie.split(';')[0] } });
      assert.equal(profile.status, 200, 'existing verified users keep normal authenticated access');
    } finally {
      await pool.query('delete from public.users where email=$1', [email]);
    }
  });
}
