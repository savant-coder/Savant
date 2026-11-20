/**
 * Help & Redressal integration tests.
 * Needs TEST_DATABASE_URL (a disposable database with supabase/schema.sql applied).
 */
require('dotenv').config();
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

if (!process.env.TEST_DATABASE_URL) {
  test('redressal tests require TEST_DATABASE_URL', { skip: 'Set TEST_DATABASE_URL.' }, () => {});
} else {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.NODE_ENV = 'test';
  process.env.CAPTCHA_TEST_BYPASS = 'true';
  process.env.SESSION_SECRET ||= 'savant-integration-test-secret-32-characters-min';
  delete process.env.SMTP_HOST; delete process.env.BREVO_API_KEY; delete process.env.EMAIL_USER; delete process.env.EMAIL_APP_PASSWORD;
  const id = crypto.randomUUID().slice(0, 8);
  process.env.ADMIN_EMAILS = `rd-admin-${id}@example.test`;
  const { app, pool } = require('../server');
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
    return async (method, p, body) => {
      const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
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
  const valid = () => ({ category: 'Payment', subject: 'Buyer has not paid', description: 'I sold a calculator last week and the buyer has not paid me yet.', urgency: 'High', confirm: true, idempotencyKey: crypto.randomUUID() });

  let student, other, staff;
  before(async () => {
    while (!base) await new Promise(r => setTimeout(r, 10));
    student = client(); other = client(); staff = client();
    await signUp(student, `rd-student-${id}@example.test`, 'Riya Student');
    await signUp(other, `rd-other-${id}@example.test`, 'Omar Other');
    const admin = await signUp(staff, process.env.ADMIN_EMAILS, 'Ada Staff');
    assert.equal(admin.role, 'admin');
  });

  test('server-side validation rejects bad tickets field by field', async () => {
    const r = await student('POST', '/api/support/tickets', { category: 'Nope', subject: 'x', description: 'short', urgency: 'Meh', idempotencyKey: crypto.randomUUID() });
    assert.equal(r.status, 400);
    assert.deepEqual(Object.keys(r.data.fields).sort(), ['category', 'confirm', 'description', 'subject', 'urgency']);
    assert.equal((await student('POST', '/api/support/tickets', { ...valid(), idempotencyKey: 'short' })).status, 400);
    assert.equal((await client()('POST', '/api/support/tickets', valid())).status, 401);
  });

  test('full redressal flow: file, acknowledge, resolve, escalate, rate', async () => {
    const body = valid();
    const filed = await student('POST', '/api/support/tickets', body);
    assert.equal(filed.status, 201, JSON.stringify(filed.data));
    const t = filed.data.ticket;
    assert.match(t.reference, /^SV-[0-9A-F]{10}$/);
    assert.equal(t.status, 'Submitted');
    assert.equal(t.urgency, 'High');
    // Double submit with the same key does not create a second ticket.
    const again = await student('POST', '/api/support/tickets', body);
    assert.equal(again.status, 200); assert.equal(again.data.ticket.id, t.id);
    // The Savant team is notified through the existing pipeline.
    const n = await pool.query('select 1 from public.complaint_notifications where complaint_id=$1', [t.id]);
    assert.equal(n.rowCount, 1);

    // Privacy: other students cannot see it; staff can.
    assert.equal((await other('GET', `/api/support/tickets/${t.id}`)).status, 404);
    assert.equal((await other('POST', `/api/support/tickets/${t.id}/messages`, { body: 'hi' })).status, 404);
    assert.equal((await other('GET', '/api/support/admin/tickets')).status, 403);
    const queue = await staff('GET', '/api/support/admin/tickets');
    assert.ok(queue.data.tickets.some(x => x.id === t.id));

    // First staff reply acknowledges it.
    assert.equal((await staff('POST', `/api/support/tickets/${t.id}/messages`, { body: 'Thanks, we are looking into it.' })).status, 201);
    let view = await student('GET', `/api/support/tickets/${t.id}`);
    assert.equal(view.data.ticket.status, 'Under Review');
    assert.equal(view.data.ticket.sla.acknowledged, true);
    assert.equal(view.data.messages.at(-1).author, 'Savant Support');
    assert.equal((await student('POST', `/api/support/tickets/${t.id}/messages`, { body: 'Here is the order date: 12 Nov.' })).status, 201);

    // Closing requires a reply to the student; internal notes stay internal.
    assert.equal((await staff('POST', `/api/support/admin/tickets/${t.id}/status`, { status: 'Resolved' })).status, 400);
    assert.equal((await staff('POST', `/api/support/admin/tickets/${t.id}/status`, { status: 'Resolved', reply: 'The buyer has now paid. Closing this.', internalNote: 'Called the buyer' })).status, 200);
    view = await student('GET', `/api/support/tickets/${t.id}`);
    assert.equal(view.data.ticket.status, 'Resolved');
    assert.ok(!JSON.stringify(view.data).includes('Called the buyer'), 'internal notes must not reach the student');
    const staffView = await staff('GET', `/api/support/tickets/${t.id}`);
    assert.ok(JSON.stringify(staffView.data).includes('Called the buyer'));
    assert.equal((await student('POST', `/api/support/tickets/${t.id}/messages`, { body: 'more' })).status, 409, 'closed tickets take no replies');

    // Escalate twice at most, then rate.
    assert.equal((await student('POST', `/api/support/tickets/${t.id}/escalate`, { reason: 'short' })).status, 400);
    assert.equal((await student('POST', `/api/support/tickets/${t.id}/escalate`, { reason: 'The money still has not arrived in my account.' })).status, 200);
    assert.equal((await student('GET', `/api/support/tickets/${t.id}`)).data.ticket.status, 'Under Review');
    assert.equal((await student('POST', `/api/support/tickets/${t.id}/feedback`, { rating: 5 })).status, 409, 'cannot rate an open ticket');
    await staff('POST', `/api/support/admin/tickets/${t.id}/status`, { status: 'Rejected', reply: 'The bank shows the transfer completed.' });
    assert.equal((await student('POST', `/api/support/tickets/${t.id}/escalate`, { reason: 'I checked again, nothing arrived.' })).status, 200);
    await staff('POST', `/api/support/admin/tickets/${t.id}/status`, { status: 'Resolved', reply: 'Refund issued by the buyer.' });
    assert.equal((await student('POST', `/api/support/tickets/${t.id}/escalate`, { reason: 'Trying a third time here.' })).status, 409);
    assert.equal((await student('POST', `/api/support/tickets/${t.id}/feedback`, { rating: 9 })).status, 400);
    assert.equal((await student('POST', `/api/support/tickets/${t.id}/feedback`, { rating: 4, comment: 'Took a while but sorted.' })).status, 200);
    const mine = await student('GET', '/api/support/tickets');
    const row = mine.data.tickets.find(x => x.id === t.id);
    assert.equal(row.satisfaction, 4); assert.equal(row.escalations, 2);
    const timeline = (await student('GET', `/api/support/tickets/${t.id}`)).data.timeline.map(h => h.to);
    assert.deepEqual(timeline, ['Submitted', 'Under Review', 'Resolved', 'Under Review', 'Rejected', 'Under Review', 'Resolved']);
  });

  test('tickets filed here also appear in the existing support list', async () => {
    const r = await student('GET', '/api/complaints/mine');
    assert.ok(r.data.complaints.length >= 1);
  });
}
