const test = require('node:test');
const assert = require('node:assert/strict');
const { ticketSla, ACK_HOURS, RESOLVE_DAYS } = require('../shared/ticket-sla');

const createdAt = new Date('2026-01-01T00:00:00.000Z');
const ticket = status => ({ created_at: createdAt, status });

test('ticketSla calculates acknowledgement and resolution deadlines', () => {
  const result = ticketSla(ticket('Submitted'), null, createdAt.getTime());
  assert.equal(result.acknowledgeBy.getTime(), createdAt.getTime() + ACK_HOURS * 3600000);
  assert.equal(result.resolveBy.getTime(), createdAt.getTime() + RESOLVE_DAYS * 86400000);
  assert.equal(result.acknowledged, false);
  assert.equal(result.overdue, false);
});

test('ticketSla marks unacknowledged tickets overdue after 24 hours', () => {
  const now = createdAt.getTime() + ACK_HOURS * 3600000 + 1;
  assert.equal(ticketSla(ticket('Submitted'), null, now).overdue, true);
});

test('ticketSla marks acknowledged tickets overdue after seven days', () => {
  const now = createdAt.getTime() + RESOLVE_DAYS * 86400000 + 1;
  const result = ticketSla(ticket('Under Review'), createdAt, now);
  assert.equal(result.acknowledged, true);
  assert.equal(result.overdue, true);
});

test('ticketSla never marks closed tickets overdue', () => {
  const now = createdAt.getTime() + 30 * 86400000;
  assert.equal(ticketSla(ticket('Resolved'), createdAt, now).overdue, false);
  assert.equal(ticketSla(ticket('Rejected'), createdAt, now).overdue, false);
});
