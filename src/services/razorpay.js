/**
 * Minimal Razorpay client (Orders, Payments, Route transfers, Refunds) over
 * HTTPS with Basic auth. Credentials are read from the server environment on
 * each call and never leave the server:
 *
 *   RAZORPAY_KEY_ID         public key id (also sent to Checkout in the browser)
 *   RAZORPAY_KEY_SECRET     secret, server only
 *   RAZORPAY_WEBHOOK_SECRET secret set on the Razorpay webhook, server only
 *
 * The gateway is "enabled" only when the key id and secret are both present.
 */
const crypto = require('node:crypto');

const API = 'https://api.razorpay.com/v1';
const TIMEOUT_MS = 15000;

class GatewayError extends Error {
  constructor(message, status = 502, code = 'gateway_error') { super(message); this.status = status; this.code = code; }
}

function credentials() {
  return {
    keyId: (process.env.RAZORPAY_KEY_ID || '').trim(),
    keySecret: (process.env.RAZORPAY_KEY_SECRET || '').trim(),
    webhookSecret: (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim()
  };
}

const enabled = () => { const c = credentials(); return Boolean(c.keyId && c.keySecret); };
const publicKeyId = () => credentials().keyId;
const isLive = () => credentials().keyId.startsWith('rzp_live_');

/** Platform fee kept by Savant on each payout, in percent (default 0). */
function platformFeePercent() {
  const n = Number(process.env.RAZORPAY_PLATFORM_FEE_PERCENT || 0);
  return Number.isFinite(n) && n >= 0 && n < 50 ? n : 0;
}

async function call(method, path, body) {
  const { keyId, keySecret } = credentials();
  if (!keyId || !keySecret) throw new GatewayError('Online payments are not set up yet.', 503, 'not_configured');
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { Authorization: 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64'), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (error) {
    console.error(`[razorpay] ${method} ${path.split('/').slice(0, 2).join('/')} network error: ${error.name}`);
    throw new GatewayError('The payment gateway could not be reached. Please try again.', 503, 'unavailable');
  }
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const desc = data && data.error && data.error.description ? String(data.error.description).slice(0, 160) : '';
    // Log status and Razorpay's own description only: never credentials.
    console.error(`[razorpay] ${method} ${path.split('/').slice(0, 2).join('/')} failed: status=${res.status} ${desc}`);
    if (res.status === 401) throw new GatewayError('Online payments are temporarily unavailable.', 503, 'auth');
    throw new GatewayError(res.status >= 500 ? 'The payment gateway had a problem. Please try again.' : 'The payment gateway rejected this request.', res.status >= 500 ? 503 : 502, 'rejected');
  }
  return data;
}

const createOrder = ({ amount, receipt, notes }) => call('POST', '/orders', { amount, currency: 'INR', receipt, notes, payment_capture: 1 });
const fetchPayment = id => call('GET', `/payments/${encodeURIComponent(id)}`);
const capturePayment = (id, amount) => call('POST', `/payments/${encodeURIComponent(id)}/capture`, { amount, currency: 'INR' });
const createTransfer = (paymentId, { account, amount, onHold, notes }) =>
  call('POST', `/payments/${encodeURIComponent(paymentId)}/transfers`, { transfers: [{ account, amount, currency: 'INR', on_hold: Boolean(onHold), notes }] });
const releaseTransfer = id => call('PATCH', `/transfers/${encodeURIComponent(id)}`, { on_hold: false });
const reverseTransfer = (id, amount) => call('POST', `/transfers/${encodeURIComponent(id)}/reversals`, amount ? { amount } : {});
const refundPayment = (id, amount) => call('POST', `/payments/${encodeURIComponent(id)}/refund`, amount ? { amount } : {});

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

/** Checkout success signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
function verifyCheckoutSignature(orderId, paymentId, signature) {
  const { keySecret } = credentials();
  if (!keySecret) return false;
  const expected = crypto.createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqualHex(expected, signature);
}

/** Webhook signature: HMAC_SHA256(raw body, webhook secret). */
function verifyWebhookSignature(rawBody, signature) {
  const { webhookSecret } = credentials();
  if (!webhookSecret) return false;
  const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  return safeEqualHex(expected, signature);
}

module.exports = {
  GatewayError, enabled, publicKeyId, isLive, platformFeePercent,
  createOrder, fetchPayment, capturePayment, createTransfer, releaseTransfer, reverseTransfer, refundPayment,
  verifyCheckoutSignature, verifyWebhookSignature
};
