/**
 * Feature routes that sit on top of the basic CRUD modules:
 *   - Commons: real upvotes and threaded comments
 *   - Bookmarks: save any listing and view it on the "Saved" page
 *   - Requests & inbox: proposals, enquiries and tutoring requests, with accept / decline
 *   - Global search (command palette), dashboard summary, finance analytics
 *   - Admin moderation queue for opportunities and competitions
 */
const express = require('express');
const { resources, forms, validateForm } = require('../../shared/validation');
const { pool, withTransaction } = require('../db');
const { HttpError, asyncRoute, assertValid, requireAdmin, rateLimit } = require('../middleware');
const { ensureThread, isBlocked } = require('./social');

// At most 20 requests an hour per person, so nobody can spam every listing.
const requestLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, key: req => `req:${req.user.id}`, message: 'You have sent a lot of requests. Try again in an hour.' });
const { present, selectSql, visibility, definitionFor } = require('./resources');
const mailer = require('../mailer');

const router = express.Router();

/* ------------------------------ Commons: votes ----------------------------- */
router.post('/posts/:id/vote', asyncRoute(async (req, res) => {
  const { rowCount } = await pool.query('select 1 from public.posts where id=$1', [req.params.id]);
  if (!rowCount) throw new HttpError(404, 'Post not found.');
  // Toggle: remove the vote if it exists, otherwise add it.
  const removed = await pool.query('delete from public.post_votes where post_id=$1 and user_id=$2', [req.params.id, req.user.id]);
  if (!removed.rowCount) await pool.query('insert into public.post_votes(post_id,user_id) values($1,$2) on conflict do nothing', [req.params.id, req.user.id]);
  const { rows } = await pool.query('select count(*)::int as votes from public.post_votes where post_id=$1', [req.params.id]);
  res.json({ voted: !removed.rowCount, votes: rows[0].votes });
}));

/* ---------------------------- Commons: comments ---------------------------- */
router.get('/posts/:id/comments', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    `select c.id,c.body,c.created_at,u.name as author,case when u.avatar_id is null then null else '/api/media/' || u.avatar_id end as author_avatar,(c.user_id=$2) as is_mine
     from public.post_comments c join public.users u on u.id=c.user_id where c.post_id=$1 order by c.created_at asc`,
    [req.params.id, req.user.id]
  );
  res.json({ items: rows });
}));

router.post('/posts/:id/comments', asyncRoute(async (req, res) => {
  const values = assertValid(validateForm(forms.comment, req.body));
  const { rowCount } = await pool.query('select 1 from public.posts where id=$1', [req.params.id]);
  if (!rowCount) throw new HttpError(404, 'Post not found.');
  const { rows } = await pool.query(
    'insert into public.post_comments(post_id,user_id,body) values($1,$2,$3) returning id,body,created_at',
    [req.params.id, req.user.id, values.body]
  );
  res.status(201).json({ item: { ...rows[0], author: req.user.name, author_avatar: req.user.avatar_id ? `/api/media/${req.user.avatar_id}` : null, is_mine: true } });
}));

router.delete('/comments/:id', asyncRoute(async (req, res) => {
  const { rows } = await pool.query('select user_id from public.post_comments where id=$1', [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'Comment not found.');
  if (rows[0].user_id !== req.user.id && req.user.role !== 'admin') throw new HttpError(403, 'You can only delete your own comments.');
  await pool.query('delete from public.post_comments where id=$1', [req.params.id]);
  res.json({ ok: true });
}));

/* -------------------------------- Bookmarks -------------------------------- */
router.post('/bookmarks', asyncRoute(async (req, res) => {
  const { kind, targetId } = req.body || {};
  const def = resources[kind];
  if (!def || def.private) throw new HttpError(400, 'This item cannot be saved.');
  const { rowCount } = await pool.query(`select 1 from public.${def.table} where id=$1`, [targetId]);
  if (!rowCount) throw new HttpError(404, 'Item not found.');
  const removed = await pool.query('delete from public.bookmarks where user_id=$1 and kind=$2 and target_id=$3', [req.user.id, kind, targetId]);
  if (!removed.rowCount) await pool.query('insert into public.bookmarks(user_id,kind,target_id) values($1,$2,$3) on conflict do nothing', [req.user.id, kind, targetId]);
  res.json({ saved: !removed.rowCount });
}));

router.get('/bookmarks', asyncRoute(async (req, res) => {
  const items = [];
  for (const [kind, def] of Object.entries(resources)) {
    if (def.private) continue;
    const where = `t.id in (select target_id from public.bookmarks where user_id=$1 and kind='${kind}') and ${visibility(kind, def, req.user)}`;
    const { rows } = await pool.query(selectSql(kind, def, where), [req.user.id]);
    items.push(...rows.map(r => present(kind, r)));
  }
  res.json({ items });
}));

/* ---------------------------- Requests & inbox ----------------------------- */
const REQUEST_TABLES = ['proposals', 'enquiries', 'tutoring_requests'];

router.post('/requests', requestLimiter, asyncRoute(async (req, res) => {
  const { kind, targetId } = req.body || {};
  const def = resources[kind];
  if (!def || !def.requestTable) throw new HttpError(400, 'Requests are not available for this item.');
  const values = assertValid(validateForm(forms.request, req.body));
  const extra = def.fields.some(f => f.name === 'requiresResume') ? ', requires_resume, required_skills' : '';
  const { rows } = await pool.query(`select owner_id, status${def.fields.some(f => f.name === 'deadline') ? ', deadline' : ''}${extra} from public.${def.table} where id=$1`, [targetId]);
  const listing = rows[0];
  if (!listing) throw new HttpError(404, 'This listing no longer exists.');
  if (listing.owner_id === req.user.id) throw new HttpError(400, 'You cannot send a request to your own listing.');
  // Moderated listings must be approved before applicants can interact with them.
  // The listing read endpoint enforces this visibility rule, so the request endpoint
  // must enforce it too rather than allowing guessed IDs to bypass moderation.
  if (def.moderated && listing.status !== 'Approved') throw new HttpError(404, 'This listing is not available.');
  if (['Completed', 'Sold', 'Archived', 'Closed', 'In progress'].includes(listing.status)) throw new HttpError(409, 'This listing is no longer taking requests.');
  if (listing.deadline && String(listing.deadline) < new Date().toISOString().slice(0, 10)) throw new HttpError(409, 'The deadline for this has passed.');
  if (await isBlocked(req.user.id, listing.owner_id)) throw new HttpError(403, 'You cannot contact this person.');
  // CV: the poster may make it compulsory. It must be the applicant's own file.
  const resumeId = req.body.resumeId ? String(req.body.resumeId) : null;
  if (resumeId) {
    const { rowCount } = await pool.query('select 1 from public.files where id=$1 and owner_id=$2', [resumeId, req.user.id]);
    if (!rowCount) throw new HttpError(400, 'Upload your CV again and retry.');
  }
  if (listing.requires_resume && !resumeId) throw new HttpError(400, 'This poster asks for a CV. Attach one to apply.', { fields: { resume: 'Attach your CV.' } });
  const applicantSkills = String(req.body.applicantSkills || '').slice(0, 300);
  const pending = await pool.query(`select 1 from public.${def.requestTable} where user_id=$1 and target_id=$2 and status in ('Pending','Accepted') and completed_at is null`, [req.user.id, targetId]);
  if (pending.rowCount) throw new HttpError(409, 'You already have an open request for this listing.');
  const { rows: created } = await pool.query(
    `insert into public.${def.requestTable}(user_id,target_id,target_kind,message,detail,resume_id,applicant_skills) values($1,$2,$3,$4,$5,$6,$7) returning id,status,created_at`,
    [req.user.id, targetId, kind, values.message, values.detail, resumeId, applicantSkills]
  );
  res.status(201).json({ item: created[0] });
}));

/**
 * One SQL statement per (request table, module) pair, joined into a UNION so the
 * inbox can show every request with its listing title and both people involved.
 */
function inboxSql() {
  const parts = [];
  for (const [kind, def] of Object.entries(resources)) {
    if (!def.requestTable) continue;
    const skills = def.fields.some(f => f.name === 'requiredSkills') ? 't.required_skills' : "''";
    parts.push(`select r.id, '${def.requestTable}' as source, '${kind}' as kind, r.message, r.detail, r.status, r.created_at, r.responded_at, r.completed_at,
        r.resume_id, r.applicant_skills, r.decline_reason, ${skills}::text as required_skills,
        t.${def.titleField}::text as listing_title, t.id as listing_id, t.owner_id, r.user_id,
        sender.name as sender_name, sender.email as sender_email, sender.skills as sender_skills, owner.name as owner_name, owner.email as owner_email,
        case when sender.avatar_id is null then null else '/api/media/' || sender.avatar_id end as sender_avatar,
        case when owner.avatar_id is null then null else '/api/media/' || owner.avatar_id end as owner_avatar,
        (select f.name from public.files f where f.id=r.resume_id) as resume_name
      from public.${def.requestTable} r
      join public.${def.table} t on t.id=r.target_id
      join public.users sender on sender.id=r.user_id
      join public.users owner on owner.id=t.owner_id
      where (r.target_kind is null or r.target_kind='${kind}')`);
  }
  return parts.join(' union all ');
}

router.get('/inbox', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(`select x.*, (select id from public.threads th where th.request_id=x.id limit 1) as thread_id,
      exists(select 1 from public.reviews rv where rv.request_id=x.id and rv.reviewer_id=$1) as reviewed
    from (${inboxSql()}) x where x.owner_id=$1 or x.user_id=$1 order by x.created_at desc`, [req.user.id]);
  // Contact details are only revealed once the owner accepts a request.
  const shape = (r, direction) => ({
    id: r.id, source: r.source, kind: r.kind, message: r.message, detail: r.detail, status: r.status,
    createdAt: r.created_at, respondedAt: r.responded_at, completedAt: r.completed_at, listingTitle: r.listing_title, listingId: r.listing_id, direction,
    person: direction === 'received' ? r.sender_name : r.owner_name,
    personId: direction === 'received' ? r.user_id : r.owner_id,
    personAvatar: direction === 'received' ? r.sender_avatar : r.owner_avatar,
    contact: r.status === 'Accepted' ? (direction === 'received' ? r.sender_email : r.owner_email) : null,
    resume: r.resume_id ? { id: r.resume_id, name: r.resume_name, url: `/api/files/${r.resume_id}` } : null,
    requiredSkills: r.required_skills || '', applicantSkills: r.applicant_skills || (direction === 'received' ? r.sender_skills || '' : ''),
    declineReason: r.decline_reason || '', threadId: r.thread_id, reviewed: r.reviewed
  });
  res.json({
    received: rows.filter(r => r.owner_id === req.user.id).map(r => shape(r, 'received')),
    sent: rows.filter(r => r.user_id === req.user.id).map(r => shape(r, 'sent'))
  });
}));

/** Lightweight unread count, polled by the browser for the sidebar badge. */
router.get('/inbox/count', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(`select count(*)::int as pending from (${inboxSql()}) x where x.owner_id=$1 and x.status='Pending'`, [req.user.id]);
  const { rows: msgs } = await pool.query(`select count(*)::int as unread from public.messages m join public.threads t on t.id=m.thread_id
    where (t.a_id=$1 or t.b_id=$1) and m.sender_id<>$1 and m.read_at is null`, [req.user.id]);
  const { rows: fr } = await pool.query("select count(*)::int as n from public.friendships where addressee_id=$1 and status='pending'", [req.user.id]);
  res.json({ pending: rows[0].pending, unreadMessages: msgs[0].unread, friendRequests: fr[0].n });
}));

/**
 * Respond to a request.
 *   Accepted   owner only; opens a chat thread; a gig becomes "In progress"
 *   Declined   owner only; optional reason shown to the sender
 *   Withdrawn  sender only, while pending
 *   Completed  either side, once accepted; a gig becomes Completed, an item Sold;
 *              both people can then rate each other
 */
router.patch('/requests/:source/:id', asyncRoute(async (req, res) => {
  const { source, id } = req.params;
  if (!REQUEST_TABLES.includes(source)) throw new HttpError(404, 'Request not found.');
  const status = req.body && req.body.status;
  const { rows } = await pool.query(`select * from (${inboxSql()}) x where x.id=$1 and x.source=$2`, [id, source]);
  const request = rows[0];
  if (!request) throw new HttpError(404, 'Request not found.');
  const isOwner = request.owner_id === req.user.id;
  const isSender = request.user_id === req.user.id;

  if (status === 'Completed') {
    if (!isOwner && !isSender) throw new HttpError(403, 'Only the two people involved can complete this.');
    if (request.status !== 'Accepted') throw new HttpError(409, 'Only accepted requests can be marked complete.');
    if (request.completed_at) throw new HttpError(409, 'This was already marked complete.');
    await pool.query(`update public.${source} set completed_at=now() where id=$1`, [id]);
    if (request.kind === 'gigs') await pool.query("update public.gigs set status='Completed',updated_at=now() where id=$1", [request.listing_id]);
    if (request.kind === 'products') await pool.query("update public.products set status='Sold',updated_at=now() where id=$1", [request.listing_id]);
    return res.json({ ok: true, status: 'Accepted', completed: true });
  }

  if (status === 'Withdrawn') {
    if (!isSender) throw new HttpError(403, 'Only the sender can withdraw a request.');
  } else if (['Accepted', 'Declined'].includes(status)) {
    if (!isOwner) throw new HttpError(403, 'Only the listing owner can respond to this request.');
  } else {
    throw new HttpError(400, 'Choose Accepted, Declined, Withdrawn or Completed.');
  }
  if (request.status !== 'Pending') throw new HttpError(409, `This request was already ${request.status.toLowerCase()}.`);
  const reason = status === 'Declined' ? String((req.body && req.body.reason) || '').slice(0, 300) : '';
  const threadId = await withTransaction(async client => {
    await client.query(`update public.${source} set status=$1,responded_at=now(),decline_reason=$2 where id=$3`, [status, reason, id]);
    if (status !== 'Accepted') return null;
    // Accepted commercial requests get one participant-bound payment arrangement.
    if (['gigs','products','tutors'].includes(request.kind)) {
      const payment = await client.query(
        'insert into public.payment_arrangements(request_source,request_id,kind,payer_id,payee_id) values($1,$2,$3,$4,$5) on conflict(request_source,request_id) do nothing returning id',
        // Gigs: the poster hires and pays the applicant. Bazaar and tutoring: the requester pays the owner.
        request.kind === 'gigs' ? [source, id, request.kind, request.owner_id, request.user_id] : [source, id, request.kind, request.user_id, request.owner_id]
      );
      if (payment.rowCount) await client.query('insert into public.payment_status_events(arrangement_id,actor_id,to_status) values($1,$2,$3)', [payment.rows[0].id, request.owner_id, 'Awaiting Payment']);
    }
    // Accepting starts a conversation between the two, pinned to the listing.
    if (request.kind === 'gigs') await client.query("update public.gigs set status='In progress',updated_at=now() where id=$1 and status='Open'", [request.listing_id]);
    return ensureThread(request.owner_id, request.user_id, { kind: request.kind, listingId: request.listing_id, requestId: id }, client);
  });
  res.json({ ok: true, status, threadId });
}));

/* ---------------------------------- Search --------------------------------- */
router.get('/search', asyncRoute(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q.length < 2) return res.json({ results: [] });
  const results = [];
  for (const [kind, def] of Object.entries(resources)) {
    const textColumns = def.fields.filter(f => ['text', 'textarea', 'select'].includes(f.type)).map(f => `t.${f.column || f.name}::text`);
    const where = `${visibility(kind, def, req.user)} and concat_ws(' ', ${textColumns.join(', ')}) ilike $2`;
    const { rows } = await pool.query(`${selectSql(kind, def, where)} order by t.created_at desc limit 5`, [req.user.id, `%${q}%`]);
    results.push(...rows.map(r => present(kind, r)));
  }
  res.json({ results });
}));

/* -------------------------------- Dashboard -------------------------------- */
router.get('/summary', asyncRoute(async (req, res) => {
  const uid = req.user.id;
  const counts = {};
  const mine = {};
  for (const [kind, def] of Object.entries(resources)) {
    const { rows } = await pool.query(
      `select count(*)::int as total, count(*) filter (where t.owner_id=$1)::int as mine from public.${def.table} t where ${visibility(kind, def, req.user)}`, [uid]
    );
    counts[kind] = rows[0].total;
    mine[kind] = rows[0].mine;
  }
  const { rows: inbox } = await pool.query(`select count(*) filter (where owner_id=$1 and status='Pending')::int as pending_received,
      count(*) filter (where user_id=$1 and status='Accepted')::int as accepted_sent from (${inboxSql()}) x`, [uid]);
  const { rows: money } = await pool.query(`select
      coalesce(sum(amount) filter (where type='income' and date_trunc('month',date)=date_trunc('month',current_date)),0)::float as income,
      coalesce(sum(amount) filter (where type='expense' and date_trunc('month',date)=date_trunc('month',current_date)),0)::float as expense
    from public.transactions where owner_id=$1`, [uid]);
  const { rows: deadlines } = await pool.query(`select * from (
      select id,'opportunities' as kind,title,organization as org,deadline,stipend as amount from public.opportunities where status='Approved' and deadline>=current_date
      union all select id,'competitions',title,organizer,deadline,prize from public.competitions where status='Approved' and deadline>=current_date
    ) d order by deadline asc limit 5`);
  const { rows: activity } = await pool.query(`select * from (
      select 'gigs' as kind,g.title,u.name as who,g.created_at from public.gigs g join public.users u on u.id=g.owner_id
      union all select 'products',p.title,u.name,p.created_at from public.products p join public.users u on u.id=p.owner_id
      union all select 'tutors',t.name || ' · ' || t.subject,u.name,t.created_at from public.tutors t join public.users u on u.id=t.owner_id
      union all select 'posts',p.title,u.name,p.created_at from public.posts p join public.users u on u.id=p.owner_id
      union all select 'startups',s.name,u.name,s.created_at from public.startups s join public.users u on u.id=s.owner_id
    ) a order by created_at desc limit 6`);
  res.json({
    counts, mine,
    inbox: inbox[0],
    money: { ...money[0], budget: Number(req.user.monthly_budget || 0) },
    deadlines: deadlines.map(d => ({ ...d, amount: Number(d.amount) })),
    activity
  });
}));

/* ---------------------------- Finance analytics ---------------------------- */
router.get('/finance/insights', asyncRoute(async (req, res) => {
  const uid = req.user.id;
  const { rows: months } = await pool.query(`select to_char(m,'YYYY-MM') as month, to_char(m,'Mon') as label,
      coalesce(sum(t.amount) filter (where t.type='income'),0)::float as income,
      coalesce(sum(t.amount) filter (where t.type='expense'),0)::float as expense
    from generate_series(date_trunc('month',current_date)-interval '5 months', date_trunc('month',current_date), interval '1 month') m
    left join public.transactions t on t.owner_id=$1 and date_trunc('month',t.date)=m
    group by m order by m`, [uid]);
  const { rows: categories } = await pool.query(`select category, sum(amount)::float as total from public.transactions
    where owner_id=$1 and type='expense' and date >= date_trunc('month',current_date) group by category order by total desc`, [uid]);
  res.json({ months, categories, budget: Number(req.user.monthly_budget || 0) });
}));

/* ------------------------------- Admin queue ------------------------------- */
router.get('/admin/queue', requireAdmin, asyncRoute(async (req, res) => {
  const items = [];
  for (const kind of ['opportunities', 'competitions']) {
    const def = definitionFor(kind);
    const { rows } = await pool.query(`${selectSql(kind, def, "t.status='Pending'")} order by t.created_at asc`, [req.user.id]);
    items.push(...rows.map(r => present(kind, r)));
  }
  const { rows: stats } = await pool.query(`select (select count(*) from public.users)::int as users,
      (select count(*) from public.users where created_at > now()-interval '7 days')::int as new_users,
      (select count(*) from public.login_events where success=false and created_at > now()-interval '24 hours')::int as failed_logins`);
  res.json({ items, stats: stats[0] });
}));

/** Admin diagnostic: send a test email to yourself and report exactly what failed. */
router.post('/admin/email-test', requireAdmin, asyncRoute(async (req, res) => {
  try {
    const result = await mailer.sendMail({
      to: req.user.email,
      subject: 'Savant test email',
      text: 'If you can read this, email delivery from your Savant server works.',
      html: '<p>If you can read this, email delivery from your Savant server works.</p>'
    });
    res.json({ ok: result.delivered, mode: result.mode, to: req.user.email });
  } catch (error) {
    res.json({ ok: false, failures: error.failures || [mailer.explain(error)] });
  }
}));

router.patch('/admin/:kind/:id', requireAdmin, asyncRoute(async (req, res) => {
  const { kind, id } = req.params;
  if (!['opportunities', 'competitions'].includes(kind)) throw new HttpError(404, 'Unknown module.');
  const status = req.body && req.body.status;
  if (!['Approved', 'Rejected', 'Closed', 'Pending'].includes(status)) throw new HttpError(400, 'Invalid status.');
  const { rowCount } = await pool.query(`update public.${kind} set status=$1,updated_at=now() where id=$2`, [status, id]);
  if (!rowCount) throw new HttpError(404, 'Record not found.');
  res.json({ ok: true, status });
}));

router.inboxSql = inboxSql;
module.exports = router;
