/**
 * Help & Redressal: Savant's customer grievance process, built on the same
 * complaints tables and email notification as the Payments & Support form.
 *
 * A ticket moves Submitted -> Under Review -> Resolved or Rejected. The
 * student and the Savant team talk in a reply thread on the ticket. If the
 * student is not satisfied with the outcome they can escalate it (twice at
 * most), which reopens it; once closed they can rate how it was handled.
 * Internal notes written by staff are never shown to the student.
 *
 * Service levels shown to students: acknowledged within 24 hours, resolved
 * within 7 days. Staff see which tickets are past those targets.
 *
 *   POST /api/support/tickets                    file a ticket
 *   GET  /api/support/tickets                    my tickets
 *   GET  /api/support/tickets/:id                one ticket with its timeline and replies
 *   POST /api/support/tickets/:id/messages       reply (owner or staff)
 *   POST /api/support/tickets/:id/escalate       not satisfied: reopen (owner)
 *   POST /api/support/tickets/:id/feedback       rate the outcome (owner)
 *   GET  /api/support/admin/tickets              staff queue (admin)
 *   POST /api/support/admin/tickets/:id/status   staff: change status, optional reply and internal note
 */
const express = require('express');
const { pool, withTransaction } = require('../db');
const { asyncRoute, HttpError, requireAdmin, rateLimit } = require('../middleware');
const complaints = require('./payments-complaints');

const router = express.Router();
const CATEGORIES = complaints.complaintCategories;
const STATES = ['Submitted', 'Under Review', 'Resolved', 'Rejected'];
const URGENCY = ['Low', 'Normal', 'High', 'Urgent'];
const ACK_HOURS = 24, RESOLVE_DAYS = 7, MAX_ESCALATIONS = 2;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fileLimiter = rateLimit({ windowMs: 3600000, max: 5, key: req => 'ticket:' + req.user.id, message: 'You have filed several tickets in the last hour. Please wait before filing another.' });
const replyLimiter = rateLimit({ windowMs: 600000, max: 30, key: req => 'ticket-reply:' + req.user.id, message: 'Please slow down a little.' });

const clean = (v, n) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, n) : '');

/** Server-side validation; the same rules run in the browser before sending. */
function validateTicket(body) {
  const fields = {};
  const category = clean(body.category, 40);
  const subject = clean(body.subject, 200);
  const description = clean(body.description, 6000);
  const urgency = clean(body.urgency, 20) || 'Normal';
  if (!CATEGORIES.includes(category)) fields.category = 'Choose what your issue is about.';
  if (subject.length < 4) fields.subject = 'Give your issue a short title (at least 4 characters).';
  else if (subject.length > 120) fields.subject = 'Keep the title under 120 characters.';
  if (description.length < 20) fields.description = 'Describe what happened in at least 20 characters.';
  else if (description.length > 5000) fields.description = 'Keep the description under 5000 characters.';
  if (!URGENCY.includes(urgency)) fields.urgency = 'Choose how urgent this is.';
  if (body.confirm !== true) fields.confirm = 'Please confirm the details are accurate.';
  if (Object.keys(fields).length) throw new HttpError(400, Object.values(fields)[0], { fields });
  return { category, subject, description, urgency };
}

async function ownTicket(id, user, client = pool, forUpdate = false) {
  if (!UUID_RE.test(String(id))) throw new HttpError(404, 'Ticket not found.');
  const { rows } = await client.query(
    `select * from public.complaints where id=$1${forUpdate ? ' for update' : ''}`, [id]
  );
  const t = rows[0];
  if (!t || (t.user_id !== user.id && user.role !== 'admin')) throw new HttpError(404, 'Ticket not found.');
  return t;
}

/** Service-level status for a ticket. */
function sla(t, firstStaffAt) {
  const created = new Date(t.created_at).getTime();
  const ackDue = created + ACK_HOURS * 3600000, resolveDue = created + RESOLVE_DAYS * 86400000;
  const closed = ['Resolved', 'Rejected'].includes(t.status);
  return {
    acknowledgeBy: new Date(ackDue), resolveBy: new Date(resolveDue),
    acknowledged: Boolean(firstStaffAt) || t.status !== 'Submitted',
    overdue: !closed && (Date.now() > resolveDue || (t.status === 'Submitted' && !firstStaffAt && Date.now() > ackDue))
  };
}

const present = t => ({
  id: t.id, reference: t.reference, category: t.category, subject: t.subject, description: t.description, urgency: t.urgency,
  status: t.status, escalations: t.escalations, satisfaction: t.satisfaction, feedback: t.feedback,
  createdAt: t.created_at, updatedAt: t.updated_at
});

/* --------------------------------- Student --------------------------------- */
/**
 * File a ticket for `userId`. Shared by the form below and by Savant AI, which
 * calls it only after the student presses Confirm on a draft.
 * Returns { t, duplicate }; the Savant team is emailed for new tickets.
 */
async function createTicket(userId, body = {}) {
  const v = validateTicket(body);
  const key = clean(body.idempotencyKey, 80);
  if (!/^[\w-]{16,80}$/.test(key)) throw new HttpError(400, 'Please refresh the page and try again.');
  const image = complaints.parsePrivateImage(body.attachmentData, 100 * 1024);
  const pid = body.paymentArrangementId || null;
  if (pid && !UUID_RE.test(String(pid))) throw new HttpError(400, 'Choose a valid payment.');
  const out = await withTransaction(async c => {
    if (pid) {
      const p = await c.query('select id from public.payment_arrangements where id=$1 and (payer_id=$2 or payee_id=$2)', [pid, userId]);
      if (!p.rowCount) throw new HttpError(403, 'You can only link a payment you are part of.');
    }
    let q = await c.query(
      `insert into public.complaints(user_id,category,subject,description,payment_arrangement_id,idempotency_key,urgency)
       values($1,$2,$3,$4,$5,$6,$7) on conflict(user_id,idempotency_key) do nothing returning *`,
      [userId, v.category, v.subject, v.description, pid, key, v.urgency]);
    if (!q.rowCount) {
      q = await c.query('select * from public.complaints where user_id=$1 and idempotency_key=$2', [userId, key]);
      return { t: q.rows[0], duplicate: true };
    }
    const t = q.rows[0];
    if (image) await c.query('insert into public.complaint_attachments(complaint_id,mime,bytes) values($1,$2,$3)', [t.id, image.mime, image.bytes]);
    await c.query('insert into public.complaint_history(complaint_id,actor_id,from_status,to_status) values($1,$2,null,$3)', [t.id, userId, 'Submitted']);
    await c.query('insert into public.complaint_notifications(complaint_id) values($1) on conflict do nothing', [t.id]);
    return { t, duplicate: false };
  });
  // Same email alert to the Savant team as the Payments & Support form (best effort, retryable by admins).
  if (!out.duplicate) complaints.deliverComplaint(out.t.id).catch(() => {});
  return out;
}

router.post('/support/tickets', fileLimiter, asyncRoute(async (req, res) => {
  const out = await createTicket(req.user.id, req.body || {});
  res.status(out.duplicate ? 200 : 201).json({ ticket: present(out.t), duplicate: out.duplicate });
}));

router.get('/support/tickets', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    `select c.*, (select max(created_at) from public.complaint_messages m where m.complaint_id=c.id) as last_message_at,
       (select count(*)::int from public.complaint_messages m where m.complaint_id=c.id and m.is_staff) as staff_replies
     from public.complaints c where c.user_id=$1 order by c.updated_at desc limit 100`, [req.user.id]);
  res.json({ tickets: rows.map(t => ({ ...present(t), staffReplies: t.staff_replies, lastMessageAt: t.last_message_at, sla: sla(t, t.staff_replies ? t.last_message_at : null) })) });
}));

router.get('/support/tickets/:id', asyncRoute(async (req, res) => {
  const t = await ownTicket(req.params.id, req.user);
  const staff = req.user.role === 'admin';
  const [history, messages, attachment] = await Promise.all([
    pool.query(`select h.from_status, h.to_status, h.created_at, ${staff ? 'h.internal_note,' : ''} (u.role='admin' and h.actor_id<>$2) as by_staff, u.name as actor
      from public.complaint_history h left join public.users u on u.id=h.actor_id where h.complaint_id=$1 order by h.created_at`, [t.id, t.user_id]),
    pool.query(`select m.id, m.body, m.is_staff, m.created_at, case when m.is_staff then 'Savant Support' else u.name end as author
      from public.complaint_messages m left join public.users u on u.id=m.author_id where m.complaint_id=$1 order by m.created_at, m.id`, [t.id]),
    pool.query('select 1 from public.complaint_attachments where complaint_id=$1', [t.id])
  ]);
  const firstStaff = messages.rows.find(m => m.is_staff);
  res.json({
    ticket: { ...present(t), hasAttachment: attachment.rowCount > 0, sla: sla(t, firstStaff && firstStaff.created_at), canEscalate: !staff && ['Resolved', 'Rejected'].includes(t.status) && t.escalations < MAX_ESCALATIONS },
    timeline: history.rows.map(h => ({ from: h.from_status, to: h.to_status, at: h.created_at, byStaff: h.by_staff, ...(staff ? { actor: h.actor, internalNote: h.internal_note } : {}) })),
    messages: messages.rows.map(m => ({ id: m.id, body: m.body, staff: m.is_staff, author: m.author, at: m.created_at }))
  });
}));

router.post('/support/tickets/:id/messages', replyLimiter, asyncRoute(async (req, res) => {
  const text = clean(req.body && req.body.body, 2001);
  if (text.length < 1) throw new HttpError(400, 'Write a message first.', { fields: { body: 'Write a message first.' } });
  if (text.length > 2000) throw new HttpError(400, 'Keep messages under 2000 characters.', { fields: { body: 'Keep it under 2000 characters.' } });
  const staff = req.user.role === 'admin';
  await withTransaction(async c => {
    const t = await ownTicket(req.params.id, req.user, c, true);
    const asStaff = staff && t.user_id !== req.user.id;
    if (!asStaff && ['Resolved', 'Rejected'].includes(t.status)) throw new HttpError(409, 'This ticket is closed. Escalate it if you are not satisfied with the outcome.');
    await c.query('insert into public.complaint_messages(complaint_id,author_id,is_staff,body) values($1,$2,$3,$4)', [t.id, req.user.id, asStaff, text]);
    // A first staff reply acknowledges the ticket.
    if (asStaff && t.status === 'Submitted') {
      await c.query("update public.complaints set status='Under Review' where id=$1", [t.id]);
      await c.query("insert into public.complaint_history(complaint_id,actor_id,from_status,to_status) values($1,$2,'Submitted','Under Review')", [t.id, req.user.id]);
    }
    await c.query('update public.complaints set updated_at=now() where id=$1', [t.id]);
  });
  res.status(201).json({ ok: true });
}));

router.post('/support/tickets/:id/escalate', asyncRoute(async (req, res) => {
  const reason = clean(req.body && req.body.reason, 2001);
  if (reason.length < 10) throw new HttpError(400, 'Tell us why you are not satisfied (at least 10 characters).', { fields: { reason: 'At least 10 characters.' } });
  if (reason.length > 2000) throw new HttpError(400, 'Keep it under 2000 characters.', { fields: { reason: 'Keep it under 2000 characters.' } });
  await withTransaction(async c => {
    const { rows } = await c.query('select * from public.complaints where id=$1 and user_id=$2 for update', [UUID_RE.test(req.params.id) ? req.params.id : null, req.user.id]);
    const t = rows[0];
    if (!t) throw new HttpError(404, 'Ticket not found.');
    if (!['Resolved', 'Rejected'].includes(t.status)) throw new HttpError(409, 'You can escalate once the team has closed the ticket.');
    if (t.escalations >= MAX_ESCALATIONS) throw new HttpError(409, 'This ticket has already been escalated twice. Please file a new ticket if the issue continues.');
    await c.query("update public.complaints set status='Under Review', escalations=escalations+1, satisfaction=null, feedback='', updated_at=now() where id=$1", [t.id]);
    await c.query("insert into public.complaint_history(complaint_id,actor_id,from_status,to_status,internal_note) values($1,$2,$3,'Under Review','Escalated by the student')", [t.id, req.user.id, t.status]);
    await c.query('insert into public.complaint_messages(complaint_id,author_id,is_staff,body) values($1,$2,false,$3)', [t.id, req.user.id, `Escalation: ${reason}`]);
    await c.query("update public.complaint_notifications set sent_at=null, last_error=null, attempts=0, updated_at=now() where complaint_id=$1", [t.id]);
  });
  complaints.deliverComplaint(req.params.id).catch(() => {});
  res.json({ ok: true, status: 'Under Review' });
}));

router.post('/support/tickets/:id/feedback', asyncRoute(async (req, res) => {
  const rating = Number(req.body && req.body.rating);
  const comment = clean(req.body && req.body.comment, 600);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, 'Choose between 1 and 5 stars.', { fields: { rating: 'Choose between 1 and 5 stars.' } });
  const { rowCount } = await pool.query(
    "update public.complaints set satisfaction=$3, feedback=$4 where id=$1 and user_id=$2 and status in ('Resolved','Rejected')",
    [UUID_RE.test(req.params.id) ? req.params.id : null, req.user.id, rating, comment]);
  if (!rowCount) throw new HttpError(409, 'You can rate a ticket once it is closed.');
  res.json({ ok: true });
}));

/* ---------------------------------- Staff ---------------------------------- */
router.get('/support/admin/tickets', requireAdmin, asyncRoute(async (req, res) => {
  const status = STATES.includes(req.query.status) ? req.query.status : null;
  const { rows } = await pool.query(
    `select c.*, u.name as student, u.email as student_email,
       (select min(created_at) from public.complaint_messages m where m.complaint_id=c.id and m.is_staff) as first_staff_at,
       (select count(*)::int from public.complaint_messages m where m.complaint_id=c.id) as message_count
     from public.complaints c join public.users u on u.id=c.user_id
     where ($1::text is null or c.status=$1)
     order by case c.status when 'Submitted' then 0 when 'Under Review' then 1 else 2 end,
              case c.urgency when 'Urgent' then 0 when 'High' then 1 when 'Normal' then 2 else 3 end, c.created_at asc
     limit 200`, [status]);
  const { rows: counts } = await pool.query("select status, count(*)::int as n from public.complaints group by status");
  const { rows: score } = await pool.query("select round(avg(satisfaction)::numeric, 1)::float as avg, count(satisfaction)::int as n from public.complaints");
  res.json({
    counts: Object.fromEntries(counts.map(r => [r.status, r.n])), satisfaction: score[0],
    tickets: rows.map(t => ({ ...present(t), student: t.student, studentEmail: t.student_email, messages: t.message_count, sla: sla(t, t.first_staff_at) }))
  });
}));

router.post('/support/admin/tickets/:id/status', requireAdmin, asyncRoute(async (req, res) => {
  const status = clean(req.body && req.body.status, 40);
  const note = clean(req.body && req.body.internalNote, 3000);
  const reply = clean(req.body && req.body.reply, 2000);
  if (!STATES.includes(status)) throw new HttpError(400, 'Choose a valid status.', { fields: { status: 'Choose a valid status.' } });
  if (['Resolved', 'Rejected'].includes(status) && reply.length < 5) {
    throw new HttpError(400, 'Tell the student what was done (a short reply) when closing a ticket.', { fields: { reply: 'Write a short reply to the student.' } });
  }
  await withTransaction(async c => {
    if (!UUID_RE.test(req.params.id)) throw new HttpError(404, 'Ticket not found.');
    const { rows } = await c.query('select status from public.complaints where id=$1 for update', [req.params.id]);
    if (!rows[0]) throw new HttpError(404, 'Ticket not found.');
    if (reply) await c.query('insert into public.complaint_messages(complaint_id,author_id,is_staff,body) values($1,$2,true,$3)', [req.params.id, req.user.id, reply]);
    if (rows[0].status !== status || note) {
      await c.query('update public.complaints set status=$1, updated_at=now() where id=$2', [status, req.params.id]);
      await c.query('insert into public.complaint_history(complaint_id,actor_id,from_status,to_status,internal_note) values($1,$2,$3,$4,$5)', [req.params.id, req.user.id, rows[0].status, status, note || null]);
    } else {
      await c.query('update public.complaints set updated_at=now() where id=$1', [req.params.id]);
    }
  });
  res.json({ ok: true, status });
}));

router.createTicket = createTicket;
router.ticketUrgencies = URGENCY;
module.exports = router;
