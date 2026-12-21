const test = require('node:test');
const assert = require('node:assert/strict');
const { canTransition } = require('../shared/payment-transitions');

const arrangement = (status = 'Awaiting Payment') => ({ payer_id: 'payer', payee_id: 'payee', status });

test('only the payer can report an awaiting payment', () => {
  assert.equal(canTransition('payer', arrangement(), 'Payment Reported'), true);
  assert.equal(canTransition('payee', arrangement(), 'Payment Reported'), false);
});

test('only the payee can confirm a reported payment', () => {
  assert.equal(canTransition('payee', arrangement('Payment Reported'), 'Payment Received'), true);
  assert.equal(canTransition('payer', arrangement('Payment Reported'), 'Payment Received'), false);
});

test('either participant can dispute an active payment, but outsiders cannot', () => {
  for (const status of ['Awaiting Payment', 'Payment Reported', 'Payment Received']) {
    assert.equal(canTransition('payer', arrangement(status), 'Payment Disputed'), true);
    assert.equal(canTransition('payee', arrangement(status), 'Payment Disputed'), true);
    assert.equal(canTransition('outsider', arrangement(status), 'Payment Disputed'), false);
  }
});

test('closed or unsupported transitions are rejected', () => {
  assert.equal(canTransition('payer', arrangement('Payment Disputed'), 'Payment Reported'), false);
  assert.equal(canTransition('payee', arrangement('Payment Received'), 'Payment Received'), false);
});
