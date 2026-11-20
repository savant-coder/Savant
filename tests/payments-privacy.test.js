/**
 * Integration tests for private UPI details on real accepted requests.
 * Needs TEST_DATABASE_URL (a disposable database with supabase/schema.sql applied).
 */
require('dotenv').config();
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

if (!process.env.TEST_DATABASE_URL) {
  test('payment privacy tests require TEST_DATABASE_URL', { skip: 'Set TEST_DATABASE_URL.' }, () => {});
} else {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.NODE_ENV = 'test';
  process.env.CAPTCHA_TEST_BYPASS = 'true';
  process.env.SESSION_SECRET ||= 'savant-integration-test-secret-32-characters-min';
  delete process.env.SMTP_HOST; delete process.env.BREVO_API_KEY; delete process.env.EMAIL_USER; delete process.env.EMAIL_APP_PASSWORD;
  const { app, pool } = require('../server');
  const id = crypto.randomUUID().slice(0, 8);
  const PASSWORD = 'Str0ng!Passw0rd';
  const created = [];
  let server, base;
  before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
  after(async () => {
    if (created.length) await pool.query('delete from public.users where email=any($1)', [created]);
    server.closeAllConnections?.(); await new Promise(r => server.close(r)); await pool.end();
  });
  function client() {
    let cookie = '';
    const call = async (method, path, body) => {
      const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
      let data = {}; try { data = await res.json(); } catch { /* binary or empty */ }
      return { status: res.status, data };
    };
    call.cookie = () => cookie;
    return call;
  }
  async function signUp(call, email, name) {
    created.push(email);
    const reg = await call('POST', '/api/auth/register', { name, email, college: 'Test College', course: 'B.Tech', password: PASSWORD, confirmPassword: PASSWORD, captchaToken: 'test-captcha-pass' });
    const ver = await call('POST', '/api/auth/verify-email', { email, code: reg.data.devCode });
    assert.equal(ver.status, 201, JSON.stringify(ver.data));
    return ver.data.user;
  }
  const png = 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(32, 1)]).toString('base64');

  test('UPI ID and QR are visible only to the owner and the person paying them', async () => {
    const poster = client(), freelancer = client(), outsider = client();
    await signUp(poster, `pay-poster-${id}@example.test`, 'Neha Poster');
    await signUp(freelancer, `pay-free-${id}@example.test`, 'Ravi Freelancer');
    await signUp(outsider, `pay-out-${id}@example.test`, 'Omar Outsider');
    // The freelancer (who will be paid) saves their UPI ID and QR.
    assert.equal((await freelancer('PUT', '/api/account/payment-details', { upiId: 'ravi@okbank' })).status, 200);
    assert.equal((await freelancer('PUT', '/api/account/payment-details/qr', { imageData: png })).status, 200);
    assert.equal((await freelancer('PUT', '/api/account/payment-details', { upiId: 'not a upi' })).status, 400);

    const gig = await poster('POST', '/api/gigs', { title: 'Edit a club video', category: 'Video', budget: 1200, location: 'Remote', description: 'Cut a 2 minute recap of our hackathon with captions.' });
    const req = await freelancer('POST', '/api/requests', { kind: 'gigs', targetId: gig.data.item.id, message: 'I edit event recaps every month for my club.', detail: '1100' });
    assert.equal(req.status, 201, JSON.stringify(req.data));
    const accepted = await poster('PATCH', `/api/requests/proposals/${req.data.item.id}`, { status: 'Accepted' });
    assert.equal(accepted.status, 200, 'accepting must not fail now that the payment tables exist');

    const mine = await poster('GET', '/api/payments');
    const a = mine.data.arrangements.find(x => x.request_id === req.data.item.id);
    assert.ok(a, 'accepting a gig creates a payment arrangement');
    assert.equal(a.role, 'payer', 'the gig poster pays the person they hired');

    const seen = await poster('GET', `/api/payments/${a.id}/details`);
    assert.equal(seen.data.details.upi_id, 'ravi@okbank', 'the payer sees the payee UPI ID');
    const qr = await fetch(`${base}/api/payments/${a.id}/qr`, { headers: { cookie: poster.cookie() } });
    assert.equal(qr.status, 200);
    assert.equal(qr.headers.get('cache-control'), 'private, no-store');

    assert.equal((await freelancer('GET', `/api/payments/${a.id}/details`)).status, 403, 'payee does not get the payer view');
    assert.equal((await outsider('GET', `/api/payments/${a.id}/details`)).status, 404, 'outsiders cannot even see the arrangement');
    assert.equal((await fetch(`${base}/api/payments/${a.id}/qr`, { headers: { cookie: outsider.cookie() } })).status, 404);
    assert.equal((await outsider('GET', '/api/payments')).data.arrangements.length, 0);
    const profile = await outsider('GET', `/api/users/${(await freelancer('GET', '/api/auth/me')).data.user.id}`);
    assert.ok(!JSON.stringify(profile.data).includes('ravi@okbank'), 'public profiles never include UPI details');

    // Only the payer can report payment; only the payee can confirm receipt.
    assert.equal((await freelancer('PATCH', `/api/payments/${a.id}/status`, { status: 'Payment Received' })).status, 409);
    assert.equal((await poster('PATCH', `/api/payments/${a.id}/status`, { status: 'Payment Reported' })).status, 200);
    assert.equal((await poster('PATCH', `/api/payments/${a.id}/status`, { status: 'Payment Received' })).status, 409, 'payer cannot confirm their own payment');
    assert.equal((await freelancer('PATCH', `/api/payments/${a.id}/status`, { status: 'Payment Received' })).status, 200);
  });
}
