/** Check whether a participant may make a requested payment status transition. */
function canTransition(userId, arrangement, next) {
  return (next === 'Payment Reported' && userId === arrangement.payer_id && arrangement.status === 'Awaiting Payment')
    || (next === 'Payment Received' && userId === arrangement.payee_id && arrangement.status === 'Payment Reported')
    || (next === 'Payment Disputed' && (userId === arrangement.payer_id || userId === arrangement.payee_id)
      && ['Awaiting Payment', 'Payment Reported', 'Payment Received'].includes(arrangement.status));
}

module.exports = { canTransition };
