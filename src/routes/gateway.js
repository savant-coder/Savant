/**
 * Razorpay payments with escrow, on top of the existing payment arrangements
 * (created when a gig, bazaar or tutoring request is accepted).
 *
 * Rules:
 *  - Only the payer of an arrangement can pay it. The amount is set by the
 *    server from the accepted request (bid / offer) or the listing price.
 *  - A payment counts only after its Razorpay signature is verified AND
 *    Razorpay confirms the payment is captured for the right order and amount.
 *  - Verified payees (blue tick or college email) are paid as soon as the
 *    payment is captured. Unverified payees' money is held in escrow by Savant
 *    until the payer confirms the work is done (or an admin decides a dispute).
 *  - Payouts use Razorpay Route linked accounts. Without one, a released
 *    payment waits for an admin to pay it out manually.
 *
 *   POST  /api/payments/:id/checkout                 payer: create or reuse an order
 *   POST  /api/payments/razorpay/verify              payer: confirm Checkout success
 *   POST  /api/payments/:id/release                  payer: work done, release escrow
 *   POST  /api/payments/razorpay/webhook             Razorpay (signed, mounted before JSON parsing)
 *   GET   /api/admin/gateway-payments                admin list
 *   POST  /api/admin/gateway-payments/:id/release    admin: release (e.g. after a dispute)
 *   POST  /api/admin/gateway-payments/:id/refund     admin: refund the payer
 *   POST  /api/admin/gateway-payments/:id/paid-out   admin: record a manual payout
 *   PUT   /api/admin/users/:id/payout-account        admin: set a payee's Route account id
 */
const express = require('express');
const { pool, withTransaction } = require('../db');
const { asyncRoute, HttpError, requireAdmin, rateLimit, verificationOf } = require('../middleware');
const rzp = require('../services/razorpay');

const router = express.Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDER_REUSE_MINUTES = 25;
const MAX_RUPEES = 500000;
const checkoutLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, key: req => `pay:${req.user.id}`, message: 'Too many payment attempts. Please wait a few minutes.' });

const assertId = id => { if (!UUID_RE.test(String(id))) throw new HttpError(404, 'Payment not found.'); };

async function userVerified(userId, client = pool) {
  const { rows } = await client.query('select email, email_verified_at, verified_at from public.users where id=$1', [userId]);
  return Boolean(rows[0] && verificationOf(rows[0]) === 'verified');
}

/** Payee is allowed to be paid directly over UPI (no escrow) when verified, or when the gateway is off. */
async function directUpiAllowed(arrangement) {
  if (!rzp.enabled()) return true;
  return userVerified(arrangement.payee_id);
}

/** Agreed amount in paise: the accepted bid/offer when it is a number, else the listing price. */
async function amountFor(a, client = pool) {
  const sql = {
    gigs: 'select r.detail, t.budget as price from public.proposals r join public.gigs t on t.id=r.target_id where r.id=$1',
    products: 'select r.detail, t.price as price from public.enquiries r join public.products t on t.id=r.target_id where r.id=$1',
    tutors: 'select null::text as detail, t.rate as price from public.tutoring_requests r join public.tutors t on t.id=r.target_id where r.id=$1'
  }[a.kind];
  if (!sql) throw new HttpError(400, 'This arrangement cannot be paid online.');
  const { rows } = await client.query(sql, [a.request_id]);
  if (!rows[0]) throw new HttpError(404, 'The request for this payment no longer exists.');
  const offered = rows[0].detail && /^\s*(?:₹|rs\.?|inr)?\s*[\d,]+(?:\.\d{1,2})?\s*$/i.test(rows[0].detail) ? Number(rows[0].detail.replace(/[^\d.]/g, '')) : NaN;
  const rupees = Number.isFinite(offered) && offered > 0 ? offered : Number(rows[0].price);
  if (!Number.isFinite(rupees) || rupees < 1 || rupees > MAX_RUPEES) throw new HttpError(400, 'This amount cannot be paid online.');
  return Math.round(rupees * 100);
}

const payoutFor = amount => Math.max(0, Math.round(amount * (1 - rzp.platformFeePercent() / 100)));

async function arrangementFor(id, userId, client = pool) {
  assertId(id);
  const { rows } = await client.query('select * from public.payment_arrangements where id=$1 and (payer_id=$2 or payee_id=$2)', [id, userId]);
  if (!rows[0]) throw new HttpError(404, 'Payment arrangement not found.');
  return rows[0];
}

async function payoutAccount(userId, client = pool) {
  const { rows } = await client.query('select razorpay_account_id from public.payment_profiles where user_id=$1', [userId]);
  return rows[0] ? rows[0].razorpay_account_id : null;
}

/** Shape sent to the browser. Never includes Razorpay ids beyond what the payer already has. */
const present = g => g && ({
  id: g.id, status: g.status, escrow: g.escrow, amount: g.amount_paise / 100,
  capturedAt: g.captured_at, releasedAt: g.released_at, refundedAt: g.refunded_at
});

/* ------------------------------ State changes ------------------------------ */
/**
 * Mark an order as paid. Idempotent: only the first call (from Checkout or the
 * webhook, whichever comes first) changes anything. Afterwards, try the payout.
 */
async function markCaptured(order, payment) {
  const changed = await withTransaction(async c => {
    const { rows } = await c.query("select * from public.gateway_payments where razorpay_order_id=$1 for update", [order]);
    const g = rows[0];
    if (!g || g.status !== 'created') return null;
    if (Number(payment.amount) !== g.amount_paise || payment.currency !== 'INR') {
      await c.query("update public.gateway_payments set last_error='amount_mismatch', updated_at=now() where id=$1", [g.id]);
      console.error(`[razorpay] amount mismatch on gateway payment ${g.id}`);
      return null;
    }
    const verified = await userVerified(g.payee_id, c);
    const { rows: up } = await c.query(
      "update public.gateway_payments set status='held', escrow=$2, razorpay_payment_id=$3, captured_at=now(), updated_at=now() where id=$1 returning *",
      [g.id, !verified, payment.id]);
    if (g.arrangement_id) {
      await c.query("update public.payment_arrangements set status='Payment Received', updated_at=now() where id=$1", [g.arrangement_id]);
      await c.query('insert into public.payment_status_events(arrangement_id,actor_id,to_status) values($1,$2,$3)', [g.arrangement_id, g.payer_id, 'Payment Received']);
    }
    return up[0];
  });
  if (!changed) return null;
  // Verified payee: pay out now. Otherwise reserve the payout on hold (escrow).
  return startPayout(changed, { hold: changed.escrow });
}

/** Create (or release) the Route transfer for a held payment. Errors are recorded, never thrown to the payer. */
async function startPayout(g, { hold }) {
  const account = await payoutAccount(g.payee_id);
  try {
    if (!account) {
      // No linked account: money stays in Savant's Razorpay balance.
      if (!hold) {
        const { rows } = await pool.query("update public.gateway_payments set status='release_pending', released_at=now(), updated_at=now() where id=$1 and status='held' returning *", [g.id]);
        return rows[0] || g;
      }
      return g;
    }
    if (!g.transfer_id) {
      const t = await rzp.createTransfer(g.razorpay_payment_id, { account, amount: g.payout_paise, onHold: hold, notes: { savant_payment: g.id } });
      const tr = t && t.items && t.items[0];
      const { rows } = await pool.query(
        `update public.gateway_payments set transfer_id=$2, transfer_on_hold=$3, last_error=null, updated_at=now()
         ${hold ? '' : ", status='released', released_at=now()"} where id=$1 returning *`, [g.id, tr ? tr.id : null, hold]);
      return rows[0];
    }
    if (!hold && g.transfer_on_hold) {
      await rzp.releaseTransfer(g.transfer_id);
      const { rows } = await pool.query("update public.gateway_payments set transfer_on_hold=false, status='released', released_at=now(), last_error=null, updated_at=now() where id=$1 returning *", [g.id]);
      return rows[0];
    }
    return g;
  } catch (error) {
    await pool.query('update public.gateway_payments set last_error=$2, updated_at=now() where id=$1', [g.id, String(error.code || 'payout_error').slice(0, 60)]);
    if (!hold) {
      // The payer released the money; an admin must finish the payout.
      const { rows } = await pool.query("update public.gateway_payments set status='release_pending', released_at=now(), updated_at=now() where id=$1 and status='held' returning *", [g.id]);
      return rows[0] || g;
    }
    return g;
  }
}

async function release(g) {
  if (g.status !== 'held') throw new HttpError(409, g.status === 'created' ? 'This payment has not been completed yet.' : 'This payment was already released or refunded.');
  return startPayout(g, { hold: false });
}

/* --------------------------------- Payer ---------------------------------- */
router.get('/payments/gateway/config', (req, res) => {
  res.json({ enabled: rzp.enabled(), keyId: rzp.enabled() ? rzp.publicKeyId() : null, live: rzp.isLive() });
});

router.post('/payments/:id/checkout', checkoutLimiter, asyncRoute(async (req, res) => {
  if (!rzp.enabled()) throw new HttpError(503, 'Online payments are not set up yet.');
  // Serialize checkout creation per arrangement. Without this lock, two
  // simultaneous requests can both see no open order and create two payable
  // Razorpay orders for the same accepted request.
  const checkout = await withTransaction(async client => {
    assertId(req.params.id);
    const { rows: arrangements } = await client.query(
      'select * from public.payment_arrangements where id=$1 and (payer_id=$2 or payee_id=$2) for update',
      [req.params.id, req.user.id]
    );
    const a = arrangements[0];
    if (!a) throw new HttpError(404, 'Payment arrangement not found.');
    if (a.payer_id !== req.user.id) throw new HttpError(403, 'Only the payer can pay for this.');
    if (a.status !== 'Awaiting Payment') throw new HttpError(409, 'This arrangement is not waiting for payment.');
    const { rows: paid } = await client.query("select 1 from public.gateway_payments where arrangement_id=$1 and status in ('held','released','release_pending','paid_out')", [a.id]);
    if (paid.length) throw new HttpError(409, 'This has already been paid.');
    const amount = await amountFor(a, client);
    // Reuse a recent unpaid order so retries never create duplicate orders.
    const { rows: open } = await client.query(
      `select * from public.gateway_payments where arrangement_id=$1 and payer_id=$2 and status='created' and amount_paise=$3
       and created_at > now() - interval '${ORDER_REUSE_MINUTES} minutes' order by created_at desc limit 1`, [a.id, req.user.id, amount]);
    let g = open[0];
    if (!g) {
      const order = await rzp.createOrder({ amount, receipt: `sv_${a.id.slice(0, 8)}_${Date.now().toString(36)}`, notes: { savant_arrangement: a.id, kind: a.kind } });
      if (!order || !order.id || Number(order.amount) !== amount) throw new HttpError(502, 'The payment gateway returned an unexpected order.');
      const { rows } = await client.query(
        'insert into public.gateway_payments(arrangement_id,payer_id,payee_id,amount_paise,payout_paise,razorpay_order_id) values($1,$2,$3,$4,$5,$6) returning *',
        [a.id, a.payer_id, a.payee_id, amount, payoutFor(amount), order.id]);
      g = rows[0];
    }
    return { a, g };
  });
  const { a, g } = checkout;
  const { rows: names } = await pool.query('select (select name from public.users where id=$1) as payee', [a.payee_id]);
  const escrow = !(await userVerified(a.payee_id));
  res.json({
    checkout: {
      keyId: rzp.publicKeyId(), orderId: g.razorpay_order_id, amount: g.amount_paise, currency: 'INR',
      name: 'Savant', description: `${{ gigs: 'Gig', products: 'Campus Bazaar item', tutors: 'Tutoring' }[a.kind]} · paid to ${names[0].payee}`,
      prefill: { name: req.user.name, email: req.user.email }
    },
    escrow
  });
}));

router.post('/payments/razorpay/verify', asyncRoute(async (req, res) => {
  const b = req.body || {};
  const orderId = String(b.razorpay_order_id || ''), paymentId = String(b.razorpay_payment_id || ''), signature = String(b.razorpay_signature || '');
  if (!/^order_[A-Za-z0-9]{6,40}$/.test(orderId) || !/^pay_[A-Za-z0-9]{6,40}$/.test(paymentId) || !/^[a-f0-9]{64}$/.test(signature)) throw new HttpError(400, 'Invalid payment confirmation.');
  const { rows } = await pool.query('select * from public.gateway_payments where razorpay_order_id=$1 and payer_id=$2', [orderId, req.user.id]);
  if (!rows[0]) throw new HttpError(404, 'Payment not found.');
  if (!rzp.verifyCheckoutSignature(orderId, paymentId, signature)) throw new HttpError(400, 'The payment could not be verified. If money was taken, it will be refunded automatically by Razorpay or you can contact support.');
  if (rows[0].status !== 'created') return res.json({ payment: present(rows[0]) });
  // Double-check with Razorpay itself before trusting the payment.
  let p = await rzp.fetchPayment(paymentId);
  if (p.order_id !== orderId) throw new HttpError(400, 'The payment does not match this order.');
  if (p.status === 'authorized') p = await rzp.capturePayment(paymentId, rows[0].amount_paise);
  if (p.status !== 'captured') throw new HttpError(409, 'Razorpay has not confirmed this payment yet. It will update automatically once it does.');
  const after = (await markCaptured(orderId, p)) || (await pool.query('select * from public.gateway_payments where id=$1', [rows[0].id])).rows[0];
  if (after.status === 'created') throw new HttpError(409, 'This payment could not be matched. Please contact support.');
  res.json({ payment: present(after) });
}));

router.post('/payments/:id/release', asyncRoute(async (req, res) => {
  const a = await arrangementFor(req.params.id, req.user.id);
  if (a.payer_id !== req.user.id) throw new HttpError(403, 'Only the payer can release this payment.');
  const { rows } = await pool.query("select * from public.gateway_payments where arrangement_id=$1 and status='held' order by created_at desc limit 1", [a.id]);
  if (!rows[0]) throw new HttpError(409, 'There is no payment held in escrow for this.');
  const g = await release(rows[0]);
  // Releasing means the work is done: mark the request complete if it is not already.
  await pool.query(`update public.${a.request_source} set completed_at=now() where id=$1 and completed_at is null`, [a.request_id]);
  res.json({ payment: present(g) });
}));

/** Extra fields for GET /api/payments rows (merged by the payments page). */
async function gatewayInfo(arrangements, userId) {
  const ids = arrangements.map(a => a.id);
  if (!ids.length) return {};
  const { rows } = await pool.query(
    `select distinct on (arrangement_id) * from public.gateway_payments where arrangement_id=any($1) and status<>'failed'
     order by arrangement_id, (status='created'), created_at desc`, [ids]);
  const byId = Object.fromEntries(rows.map(g => [g.arrangement_id, g]));
  const out = {};
  for (const a of arrangements) {
    const g = byId[a.id];
    const direct = await directUpiAllowed(a);
    let amount = null;
    try { amount = (await amountFor(a)) / 100; } catch { amount = null; }
    out[a.id] = {
      amount, gateway: g && g.status !== 'created' ? present(g) : null,
      canPayOnline: rzp.enabled() && a.payer_id === userId && a.status === 'Awaiting Payment' && amount !== null && !(g && g.status !== 'created'),
      directUpiAllowed: direct
    };
  }
  return out;
}

/* --------------------------------- Webhook --------------------------------- */
/** Mounted in server.js with express.raw() before JSON parsing and CSRF checks. */
async function webhook(req, res) {
  try {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    if (!rzp.verifyWebhookSignature(raw, req.get('x-razorpay-signature'))) return res.status(400).json({ error: 'Invalid signature.' });
    let event;
    try { event = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).json({ error: 'Malformed body.' }); }
    const eventId = String(req.get('x-razorpay-event-id') || '').slice(0, 80);
    if (eventId) {
      const { rowCount } = await pool.query('insert into public.razorpay_events(event_id,event) values($1,$2) on conflict do nothing', [eventId, String(event.event || '').slice(0, 60)]);
      if (!rowCount) return res.json({ ok: true, duplicate: true });
    }
    const p = event && event.payload && event.payload.payment && event.payload.payment.entity;
    if (event.event === 'payment.captured' && p && p.order_id) await markCaptured(p.order_id, p);
    else if (event.event === 'order.paid' && p && p.order_id && p.status === 'captured') await markCaptured(p.order_id, p);
    else if (event.event === 'payment.failed' && p && p.order_id) {
      // Only mark failed if nothing else succeeded on that order.
      await pool.query("update public.gateway_payments set last_error='payment_failed', updated_at=now() where razorpay_order_id=$1 and status='created'", [p.order_id]);
    }
    res.json({ ok: true });
  } catch (error) {
    console.error(`[razorpay] webhook handling failed: ${error.code || error.name}`);
    res.status(500).json({ error: 'Webhook failed.' }); // Razorpay retries
  }
}

/* ---------------------------------- Admin ---------------------------------- */
router.get('/admin/gateway-payments', requireAdmin, asyncRoute(async (req, res) => {
  const { rows } = await pool.query(`select g.*, payer.name as payer_name, payer.email as payer_email, payee.name as payee_name, payee.email as payee_email,
      pp.razorpay_account_id as payee_account, a.status as arrangement_status, a.kind
    from public.gateway_payments g left join public.users payer on payer.id=g.payer_id left join public.users payee on payee.id=g.payee_id
    left join public.payment_profiles pp on pp.user_id=g.payee_id left join public.payment_arrangements a on a.id=g.arrangement_id
    where g.status<>'created' order by g.created_at desc limit 200`);
  res.json({ enabled: rzp.enabled(), live: rzp.isLive(), payments: rows.map(g => ({
    ...present(g), kind: g.kind, payout: g.payout_paise / 100, payerName: g.payer_name, payerEmail: g.payer_email, payeeId: g.payee_id,
    payeeName: g.payee_name, payeeEmail: g.payee_email, payeeAccount: g.payee_account, arrangementStatus: g.arrangement_status,
    transferOnHold: g.transfer_on_hold, hasTransfer: Boolean(g.transfer_id), razorpayPaymentId: g.razorpay_payment_id, lastError: g.last_error
  })) });
}));

async function adminPayment(id) {
  assertId(id);
  const { rows } = await pool.query('select * from public.gateway_payments where id=$1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Payment not found.');
  return rows[0];
}

router.post('/admin/gateway-payments/:id/release', requireAdmin, asyncRoute(async (req, res) => {
  res.json({ payment: present(await release(await adminPayment(req.params.id))) });
}));

router.post('/admin/gateway-payments/:id/refund', requireAdmin, asyncRoute(async (req, res) => {
  const g = await adminPayment(req.params.id);
  if (!['held', 'release_pending'].includes(g.status)) throw new HttpError(409, 'Only payments that have not been paid out can be refunded here.');
  if (g.transfer_id) await rzp.reverseTransfer(g.transfer_id);
  await rzp.refundPayment(g.razorpay_payment_id);
  const { rows } = await pool.query("update public.gateway_payments set status='refunded', refunded_at=now(), updated_at=now() where id=$1 returning *", [g.id]);
  if (g.arrangement_id) {
    await pool.query("update public.payment_arrangements set status='Payment Disputed', updated_at=now() where id=$1", [g.arrangement_id]);
    await pool.query('insert into public.payment_status_events(arrangement_id,actor_id,to_status) values($1,$2,$3)', [g.arrangement_id, req.user.id, 'Payment Disputed']);
  }
  res.json({ payment: present(rows[0]) });
}));

router.post('/admin/gateway-payments/:id/paid-out', requireAdmin, asyncRoute(async (req, res) => {
  const g = await adminPayment(req.params.id);
  if (g.status !== 'release_pending') throw new HttpError(409, 'Only released payments waiting for a manual payout can be marked paid.');
  const { rows } = await pool.query("update public.gateway_payments set status='paid_out', updated_at=now() where id=$1 returning *", [g.id]);
  res.json({ payment: present(rows[0]) });
}));

router.put('/admin/users/:id/payout-account', requireAdmin, asyncRoute(async (req, res) => {
  assertId(req.params.id);
  const account = String((req.body && req.body.accountId) || '').trim();
  if (account && !/^acc_[A-Za-z0-9]{8,24}$/.test(account)) throw new HttpError(400, 'Enter a Razorpay linked account id like acc_XXXXXXXXXXXXXX.');
  const { rowCount } = await pool.query('select 1 from public.users where id=$1', [req.params.id]);
  if (!rowCount) throw new HttpError(404, 'User not found.');
  await pool.query('insert into public.payment_profiles(user_id,razorpay_account_id) values($1,$2) on conflict(user_id) do update set razorpay_account_id=excluded.razorpay_account_id,updated_at=now()', [req.params.id, account || null]);
  res.json({ ok: true, accountId: account || null });
}));

router.webhook = webhook;
router.gatewayInfo = gatewayInfo;
router.directUpiAllowed = directUpiAllowed;
module.exports = router;
