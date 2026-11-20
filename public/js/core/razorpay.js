/**
 * Razorpay Checkout in the browser. The server creates the order and later
 * verifies the result; this file only opens the payment window. Only the
 * public key id ever reaches the browser.
 */
let scriptPromise = null;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  return (scriptPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { scriptPromise = null; reject(new Error('Could not load the Razorpay payment window. Check your connection and try again.')); };
    document.head.append(s);
  }));
}

/**
 * Open Checkout for an order from POST /api/payments/:id/checkout.
 * Resolves with { razorpay_order_id, razorpay_payment_id, razorpay_signature },
 * or null if the user closed the window.
 */
export async function openCheckout(order) {
  await loadCheckout();
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1a2ffb';
  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: order.name,
      description: order.description,
      prefill: order.prefill,
      theme: { color: accent },
      handler: response => resolve(response),
      modal: { ondismiss: () => resolve(null), confirm_close: true }
    });
    rzp.on('payment.failed', response => {
      const reason = response && response.error && response.error.description;
      reject(new Error(reason ? `Payment failed: ${reason}` : 'Payment failed. No money was taken, or it will be refunded automatically.'));
    });
    rzp.open();
  });
}
