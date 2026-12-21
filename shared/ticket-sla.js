const ACK_HOURS = 24;
const RESOLVE_DAYS = 7;

/** Calculate acknowledgement and resolution deadlines for a support ticket. */
function ticketSla(ticket, firstStaffAt, now = Date.now()) {
  const created = new Date(ticket.created_at).getTime();
  const acknowledgeAt = created + ACK_HOURS * 60 * 60 * 1000;
  const resolveAt = created + RESOLVE_DAYS * 24 * 60 * 60 * 1000;
  const closed = ['Resolved', 'Rejected'].includes(ticket.status);
  return {
    acknowledgeBy: new Date(acknowledgeAt),
    resolveBy: new Date(resolveAt),
    acknowledged: Boolean(firstStaffAt) || ticket.status !== 'Submitted',
    overdue: !closed && (now > resolveAt || (ticket.status === 'Submitted' && !firstStaffAt && now > acknowledgeAt))
  };
}

module.exports = { ticketSla, ACK_HOURS, RESOLVE_DAYS };
