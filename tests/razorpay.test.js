/**
 * Razorpay payments + escrow. Razorpay is simulated by stubbing fetch for
 * api.razorpay.com, with test-only keys; no real gateway or money is involved.
 * Needs TEST_DATABASE_URL (a disposable database with supabase/schema.sql applied).
 */
require('dotenv').config();
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

if (!process.env.TEST_DATABASE_URL) {
  test('razorpay tests require TEST_DATABASE_URL', { skip: 'Set TEST_DATABASE_URL.' }, () => {});
} else {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.NODE_ENV = 'test';
  process.env.CAPTCHA_TEST_BYPASS = 'true';
  process.env.SESSION_SECRET ||= 'savant-integration-test-secret-32-characters-min';
  delete process.env.SMTP_HOST; delete process.env.BREVO_API_KEY; delete process.env.EMAIL_USER; delete process.env.EMAIL_APP_PASSWORD;
  const KEY_ID = 'rzp_test_FakeKeyForTests', SECRET = 'fake_secret_for_tests_only', WEBHOOK = 'fake_webhook_secret';
  process.env.RAZORPAY_KEY_ID = KEY_ID; process.env.RAZORPAY_KEY_SECRET = SECRET; process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK;
  process.env.ADMIN_EMAILS = `rzp-admin-${process.pid}@example.test`;

  /* ---------------- Simulated Razorpay API ---------------- */
  const fake = { orders: new Map(), payments: new Map(), transfers: new Map(), calls: [], refunds: [] };
  const rid = p => `${p}_${crypto.randomBytes(7).toString('hex')}`;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (!u.startsWith('https://api.razorpay.com/v1')) return realFetch(url, init);
    const auth = Buffer.from(String(init.headers.Authorization || '').replace('Basic ', ''), 'base64').toString();
    if (auth !== `${KEY_ID}:${SECRET}`) return new Response(JSON.stringify({ error: { description: 'auth' } }), { status: 401 });
    const path = u.slice('https://api.razorpay.com/v1'.length);
    const body = init.body ? JSON.parse(init.body) : {};
    fake.calls.push(`${init.method} ${path.replace(/[A-Za-z]+_[0-9a-f]{14}/g, ':id')}`);
    const ok = data => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    let m;
    if (init.method === 'POST' && path === '/orders') {
      if (fake.orderDelayMs) await new Promise(resolve => setTimeout(resolve, fake.orderDelayMs));
      const o = { id: rid('order'), amount: body.amount, currency: body.currency, status: 'created' };
      fake.orders.set(o.id, o); return ok(o);
    }
    if ((m = /^\/payments\/([^/]+)$/.exec(path)) && init.method === 'GET') return ok(fake.payments.get(m[1]));
    if ((m = /^\/payments\/([^/]+)\/capture$/.exec(path))) { const p = fake.payments.get(m[1]); p.status = 'captured'; return ok(p); }
    if ((m = /^\/payments\/([^/]+)\/transfers$/.exec(path))) { const t = { id: rid('trf'), on_hold: body.transfers[0].on_hold, account: body.transfers[0].account, amount: body.transfers[0].amount }; fake.transfers.set(t.id, t); return ok({ items: [t] }); }
    if ((m = /^\/transfers\/([^/]+)$/.exec(path)) && init.method === 'PATCH') { const t = fake.transfers.get(m[1]); t.on_hold = body.on_hold; return ok(t); }
    if ((m = /^\/transfers\/([^/]+)\/reversals$/.exec(path))) { fake.transfers.get(m[1]).reversed = true; return ok({ id: rid('rvrsl') }); }
    if ((m = /^\/payments\/([^/]+)\/refund$/.exec(path))) { fake.refunds.push(m[1]); return ok({ id: rid('rfnd') }); }
    return new Response('{}', { status: 404 });
  };
  /** What Razorpay Checkout would return to the browser after a successful payment. */
  function payInCheckout(orderId, { status = 'captured', amount } = {}) {
    const o = fake.orders.get(orderId);
    const p = { id: rid('pay'), order_id: orderId, amount: amount ?? o.amount, currency: 'INR', status };
    fake.payments.set(p.id, p);
    const sig = crypto.createHmac('sha256', SECRET).update(`${orderId}|${p.id}`).digest('hex');
    return { razorpay_order_id: orderId, razorpay_payment_id: p.id, razorpay_signature: sig, payment: p };
  }

  const { app, pool } = require('../server');
  const id = crypto.randomUUID().slice(0, 8);
  const PASSWORD = 'Str0ng!Passw0rd';
  const created = [];
  let server, base;
  before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
  after(async () => {
    if (created.length) await pool.query('delete from public.users where email=any($1)', [created]);
    server.closeAllConnections?.(); await new Promise(r => server.close(r)); await pool.end();
    globalThis.fetch = realFetch;
  });
  function client() {
    let cookie = '';
    return async (method, p, body, headers = {}) => {
      const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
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
  /** Poster hires a freelancer on a gig with a bid; returns the arrangement id. */
  async function acceptedGig(poster, freelancer, bid = '1100') {
    const gig = await poster('POST', '/api/gigs', { title: 'Edit a club video', category: 'Video', budget: 1200, location: 'Remote', description: 'Cut a 2 minute recap of our hackathon with captions.' });
    assert.equal(gig.status, 201, JSON.stringify(gig.data));
    const req = await freelancer('POST', '/api/requests', { kind: 'gigs', targetId: gig.data.item.id, message: 'I edit event recaps every month for my club.', detail: bid });
    assert.equal(req.status, 201, JSON.stringify(req.data));
    assert.equal((await poster('PATCH', `/api/requests/proposals/${req.data.item.id}`, { status: 'Accepted' })).status, 200);
    const list = await poster('GET', '/api/payments');
    return { arrangementId: list.data.arrangements.find(a => a.request_id === req.data.item.id).id, requestId: req.data.item.id };
  }

  let poster, freelancer, verifiedFreelancer, outsider, admin, freelancerUser, verifiedUser;
  before(async () => {
    while (!base) await new Promise(r => setTimeout(r, 10));
    poster = client(); freelancer = client(); verifiedFreelancer = client(); outsider = client(); admin = client();
    await signUp(poster, `rzp-poster-${id}@example.test`, 'Neha Poster');
    freelancerUser = await signUp(freelancer, `rzp-free-${id}@example.test`, 'Ravi Freelancer');
    verifiedUser = await signUp(verifiedFreelancer, `rzp-vfree-${id}@iitb.ac.in`, 'Vik Verified');
    await signUp(outsider, `rzp-out-${id}@example.test`, 'Omar Outsider');
    await signUp(admin, process.env.ADMIN_EMAILS, 'Ada Admin');
    await freelancer('PUT', '/api/account/payment-details', { upiId: 'ravi.secret@okbank' });
    await verifiedFreelancer('PUT', '/api/account/payment-details', { upiId: 'vik@okbank' });
  });

  test('the key secret never reaches the browser', async () => {
    const r = await poster('GET', '/api/payments/gateway/config');
    assert.deepEqual(r.data, { enabled: true, keyId: KEY_ID, live: false });
    const cfg = await poster('GET', '/api/config');
    assert.ok(!JSON.stringify([r.data, cfg.data]).includes(SECRET));
  });

  test('unverified payee: paid into escrow, UPI hidden, released only by the payer', async () => {
    const { arrangementId, requestId } = await acceptedGig(poster, freelancer, '1100');
    const list = (await poster('GET', '/api/payments')).data.arrangements.find(a => a.id === arrangementId);
    assert.equal(list.amount, 1100);
    assert.equal(list.canPayOnline, true);
    assert.equal(list.directUpiAllowed, false);
    // Direct UPI is not available for an unverified payee, so escrow cannot be bypassed.
    assert.equal((await poster('GET', `/api/payments/${arrangementId}/details`)).status, 403);
    assert.equal((await poster('PATCH', `/api/payments/${arrangementId}/status`, { status: 'Payment Reported' })).status, 409);

    // Only the payer can start a checkout.
    assert.equal((await freelancer('POST', `/api/payments/${arrangementId}/checkout`)).status, 403);
    assert.equal((await outsider('POST', `/api/payments/${arrangementId}/checkout`)).status, 404);
    const co = await poster('POST', `/api/payments/${arrangementId}/checkout`);
    assert.equal(co.status, 200, JSON.stringify(co.data));
    assert.equal(co.data.checkout.amount, 110000, 'the accepted bid in paise');
    assert.equal(co.data.escrow, true);
    assert.ok(!JSON.stringify(co.data).includes(SECRET));
    // Retrying checkout reuses the same order.
    assert.equal((await poster('POST', `/api/payments/${arrangementId}/checkout`)).data.checkout.orderId, co.data.checkout.orderId);

    const paid = payInCheckout(co.data.checkout.orderId);
    // A forged signature is rejected and nothing is marked paid.
    assert.equal((await poster('POST', '/api/payments/razorpay/verify', { ...paid, razorpay_signature: 'a'.repeat(64) })).status, 400);
    // Someone else cannot confirm the payer's order.
    assert.equal((await outsider('POST', '/api/payments/razorpay/verify', paid)).status, 404);
    const v = await poster('POST', '/api/payments/razorpay/verify', paid);
    assert.equal(v.status, 200, JSON.stringify(v.data));
    assert.equal(v.data.payment.status, 'held');
    assert.equal((await poster('POST', '/api/payments/razorpay/verify', paid)).data.payment.status, 'held', 'idempotent');
    assert.ok(!fake.calls.some(c => c.includes('/transfers')), 'no payout without a linked account');
    assert.equal((await poster('POST', `/api/payments/${arrangementId}/checkout`)).status, 409, 'cannot pay twice');

    // The payee cannot release their own escrow.
    assert.equal((await freelancer('POST', `/api/payments/${arrangementId}/release`)).status, 403);
    const rel = await poster('POST', `/api/payments/${arrangementId}/release`);
    assert.equal(rel.status, 200, JSON.stringify(rel.data));
    assert.equal(rel.data.payment.status, 'release_pending', 'no linked account: admin pays out manually');
    const { rows } = await pool.query('select completed_at from public.proposals where id=$1', [requestId]);
    assert.ok(rows[0].completed_at, 'releasing marks the task complete');
    assert.equal((await poster('POST', `/api/payments/${arrangementId}/release`)).status, 409);
  });

  test('simultaneous checkout attempts reuse one Razorpay order', async () => {
    const { arrangementId } = await acceptedGig(poster, freelancer, '1050');
    fake.orderDelayMs = 40;
    const [first, second] = await Promise.all([
      poster('POST', `/api/payments/${arrangementId}/checkout`),
      poster('POST', `/api/payments/${arrangementId}/checkout`)
    ]);
    fake.orderDelayMs = 0;
    assert.equal(first.status, 200, JSON.stringify(first.data));
    assert.equal(second.status, 200, JSON.stringify(second.data));
    assert.equal(first.data.checkout.orderId, second.data.checkout.orderId, 'both callers receive the same order');
    const stored = await pool.query('select count(*)::int as n from public.gateway_payments where arrangement_id=$1 and status=\'created\'', [arrangementId]);
    assert.equal(stored.rows[0].n, 1, 'only one active order is stored');
  });

  test('escrow with a Route linked account: transfer on hold, released on confirmation', async () => {
    const adminList = await admin('GET', '/api/admin/gateway-payments');
    assert.equal(adminList.status, 200);
    assert.equal((await poster('GET', '/api/admin/gateway-payments')).status, 403);
    assert.equal((await admin('PUT', `/api/admin/users/${freelancerUser.id}/payout-account`, { accountId: 'not-an-account' })).status, 400);
    assert.equal((await admin('PUT', `/api/admin/users/${freelancerUser.id}/payout-account`, { accountId: 'acc_TestAccount001' })).status, 200);

    const { arrangementId } = await acceptedGig(poster, freelancer, '₹900');
    const co = await poster('POST', `/api/payments/${arrangementId}/checkout`);
    assert.equal(co.data.checkout.amount, 90000);
    fake.calls.length = 0;
    const v = await poster('POST', '/api/payments/razorpay/verify', payInCheckout(co.data.checkout.orderId));
    assert.equal(v.data.payment.status, 'held');
    const held = [...fake.transfers.values()].at(-1);
    assert.equal(held.on_hold, true, 'money is reserved for the payee but on hold');
    assert.equal(held.account, 'acc_TestAccount001');
    assert.equal((await poster('POST', `/api/payments/${arrangementId}/release`)).data.payment.status, 'released');
    assert.equal(held.on_hold, false, 'released to the payee');
  });

  test('verified payee is paid straight away and may receive direct UPI', async () => {
    await admin('PUT', `/api/admin/users/${verifiedUser.id}/payout-account`, { accountId: 'acc_TestAccount002' });
    const { arrangementId } = await acceptedGig(poster, verifiedFreelancer, '700');
    const row = (await poster('GET', '/api/payments')).data.arrangements.find(a => a.id === arrangementId);
    assert.equal(row.directUpiAllowed, true);
    assert.equal((await poster('GET', `/api/payments/${arrangementId}/details`)).data.details.upi_id, 'vik@okbank');
    const co = await poster('POST', `/api/payments/${arrangementId}/checkout`);
    assert.equal(co.data.escrow, false);
    const v = await poster('POST', '/api/payments/razorpay/verify', payInCheckout(co.data.checkout.orderId));
    assert.equal(v.data.payment.status, 'released');
    assert.equal([...fake.transfers.values()].at(-1).on_hold, false);
  });

  test('a payment with the wrong amount is never accepted', async () => {
    const { arrangementId } = await acceptedGig(poster, freelancer, '500');
    const co = await poster('POST', `/api/payments/${arrangementId}/checkout`);
    const r = await poster('POST', '/api/payments/razorpay/verify', payInCheckout(co.data.checkout.orderId, { amount: 100 }));
    assert.equal(r.status, 409);
    const { rows } = await pool.query('select status from public.gateway_payments where razorpay_order_id=$1', [co.data.checkout.orderId]);
    assert.equal(rows[0].status, 'created');
  });

  test('webhook: signature required, idempotent, captures payments', async () => {
    const { arrangementId } = await acceptedGig(poster, freelancer, '650');
    const co = await poster('POST', `/api/payments/${arrangementId}/checkout`);
    const { payment } = payInCheckout(co.data.checkout.orderId);
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: payment } } });
    const anon = client();
    // Webhooks come from Razorpay, not this site, so no Origin header.
    const send = (sig, eventId = 'evt_' + id) => fetch(base + '/api/payments/razorpay/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig, 'x-razorpay-event-id': eventId }, body }).then(r => r.status);
    assert.equal(await send('bad'), 400);
    const sig = crypto.createHmac('sha256', WEBHOOK).update(body).digest('hex');
    assert.equal(await send(sig), 200);
    assert.equal(await send(sig), 200, 'duplicate delivery is accepted and ignored');
    const { rows } = await pool.query('select status from public.gateway_payments where razorpay_order_id=$1', [co.data.checkout.orderId]);
    assert.equal(rows[0].status, 'held');
    assert.ok(anon);
  });

  test('admin can refund held money after a dispute; reversal happens first', async () => {
    const { arrangementId } = await acceptedGig(poster, freelancer, '800');
    const co = await poster('POST', `/api/payments/${arrangementId}/checkout`);
    const paid = payInCheckout(co.data.checkout.orderId);
    await poster('POST', '/api/payments/razorpay/verify', paid);
    assert.equal((await poster('PATCH', `/api/payments/${arrangementId}/status`, { status: 'Payment Disputed' })).status, 200);
    const list = await admin('GET', '/api/admin/gateway-payments');
    const g = list.data.payments.find(p => p.razorpayPaymentId === paid.razorpay_payment_id);
    assert.equal((await poster('POST', `/api/admin/gateway-payments/${g.id}/refund`)).status, 403);
    fake.calls.length = 0;
    const r = await admin('POST', `/api/admin/gateway-payments/${g.id}/refund`);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.payment.status, 'refunded');
    assert.deepEqual(fake.calls, ['POST /transfers/:id/reversals', 'POST /payments/:id/refund']);
    assert.equal((await admin('POST', `/api/admin/gateway-payments/${g.id}/release`)).status, 409, 'refunded money cannot be released');
  });

  test('payee privacy: the payee never sees the payer\'s order or UPI details of others', async () => {
    const list = await freelancer('GET', '/api/payments');
    for (const a of list.data.arrangements) assert.equal(a.canPayOnline, false);
    assert.ok(!JSON.stringify(list.data).includes('order_'));
    const out = await outsider('GET', '/api/payments');
    assert.equal(out.data.arrangements.length, 0);
  });
}
