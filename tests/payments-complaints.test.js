const test = require('node:test');
const assert = require('node:assert/strict');
const routes = require('../src/routes/payments-complaints');

const arrangement = { payer_id: 'payer', payee_id: 'payee', status: 'Awaiting Payment' };

test('payment transitions are limited to the correct participant and sequence', () => {
  assert.equal(routes.canTransition('payer', arrangement, 'Payment Reported'), true);
  assert.equal(routes.canTransition('payee', arrangement, 'Payment Reported'), false);
  assert.equal(routes.canTransition('payee', { ...arrangement, status: 'Payment Reported' }, 'Payment Received'), true);
  assert.equal(routes.canTransition('payer', { ...arrangement, status: 'Payment Reported' }, 'Payment Received'), false);
  assert.equal(routes.canTransition('outsider', arrangement, 'Payment Disputed'), false);
  assert.equal(routes.canTransition('payee', arrangement, 'Payment Disputed'), true);
});

test('only the payer may read recipient payment details', () => {
  assert.equal(routes.canViewPrivatePaymentDetails('payer', arrangement), true);
  assert.equal(routes.canViewPrivatePaymentDetails('payee', arrangement), false);
  assert.equal(routes.canViewPrivatePaymentDetails('outsider', arrangement), false);
});

test('private image parser accepts supported image signatures and rejects mismatches', () => {
  const png = Buffer.from([137,80,78,71,13,10,26,10]).toString('base64');
  assert.equal(routes.parsePrivateImage('data:image/png;base64,' + png).mime, 'image/png');
  assert.throws(() => routes.parsePrivateImage('data:image/png;base64,' + Buffer.from('not png').toString('base64')), /contents do not match/);
  assert.throws(() => routes.parsePrivateImage('https://example.com/qr.png'), /Upload a PNG/);
});
