/**
 * Trust and conversations:
 *   CVs (PDF)               POST /files, GET /files/:id, PUT /profile/resume
 *   Profile entries         GET/POST /profile/entries, PUT/DELETE /profile/entries/:id
 *   Public profiles         GET /users/:id   (badges, verification, ratings, entries, listings)
 *   Reviews                 POST /reviews     (both sides, after a completed request)
 *   Direct messages         GET/POST /threads, GET/POST /threads/:id/messages, GET /threads/unread
 *   Blocking                POST/DELETE /blocks/:userId
 *   Admin verification      PATCH /admin/users/:id/verify
 */
const express = require('express');
const { forms, validateForm, resources } = require('../../shared/validation');
const { pool } = require('../db');
const { HttpError, asyncRoute, assertValid, rateLimit, requireAdmin, publicUser, USER_COLUMNS } = require('../middleware');

const router = express.Router();
const REQUEST_TABLES = ['proposals', 'enquiries', 'tutoring_requests'];

/* ---------------------------------- CVs ---------------------------------- */
const fileLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 40, key: req => `file:${req.user.id}`, message: 'Upload limit reached. Try again in an hour.' });

router.post('/files', fileLimiter, express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: 2100000 }), asyncRoute(async (req, res) => {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) throw new HttpError(400, 'Choose a PDF to upload.');
  if (buf.toString('ascii', 0, 5) !== '%PDF-') throw new HttpError(415, 'CVs must be PDF files.');
  const name = String(req.get('x-file-name') || 'CV.pdf').replace(/[^\w .()-]/g, '').slice(0, 120) || 'CV.pdf';
  const { rows } = await pool.query('insert into public.files(owner_id,name,mime,bytes,size) values($1,$2,$3,$4,$5) returning id,name,size,created_at',
    [req.user.id, name.toLowerCase().endsWith('.pdf') ? name : `${name}.pdf`, 'application/pdf', buf, buf.length]);
  res.status(201).json({ file: { ...rows[0], url: `/api/files/${rows[0].id}` } });
}));

/**
 * A CV can be opened by its owner, or by someone who received a request
 * that has it attached (the poster deciding whether to hire).
 */
router.get('/files/:id', asyncRoute(async (req, res) => {
  const { rows } = await pool.query('select id,owner_id,name,mime,bytes from public.files where id=$1', [req.params.id]);
  const file = rows[0];
  if (!file) throw new HttpError(404, 'File not found.');
  let allowed = file.owner_id === req.user.id || req.user.role === 'admin';
  if (!allowed) {
    for (const [kind, def] of Object.entries(resources)) {
      if (!def.requestTable) continue;
      const { rowCount } = await pool.query(
        `select 1 from public.${def.requestTable} r join public.${def.table} t on t.id=r.target_id where r.resume_id=$1 and t.owner_id=$2 limit 1`,
        [file.id, req.user.id]
      );
      if (rowCount) { allowed = true; break; }
    }
  }
  if (!allowed) throw new HttpError(404, 'File not found.');
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${file.name.replace(/"/g, '')}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  res.send(file.bytes);
}));

router.put('/profile/resume', asyncRoute(async (req, res) => {
  const fileId = req.body && req.body.fileId ? String(req.body.fileId) : null;
  if (fileId) {
    const { rowCount } = await pool.query('select 1 from public.files where id=$1 and owner_id=$2', [fileId, req.user.id]);
    if (!rowCount) throw new HttpError(400, 'Upload the CV first.');
  }
  const { rows } = await pool.query(`update public.users set resume_id=$1,updated_at=now() where id=$2 returning ${USER_COLUMNS}`, [fileId, req.user.id]);
  res.json({ user: await withResume(publicUser(rows[0])) });
}));

/** Add the CV's file name to a user object (for the profile page). */
async function withResume(user) {
  if (!user.resumeId) return user;
  const { rows } = await pool.query('select name,size from public.files where id=$1', [user.resumeId]);
  return { ...user, resume: rows[0] ? { id: user.resumeId, name: rows[0].name, size: rows[0].size, url: `/api/files/${user.resumeId}` } : null };
}
router.get('/profile/resume', asyncRoute(async (req, res) => res.json({ user: await withResume(publicUser(req.user)) })));

/* ---------------------------- Profile entries ---------------------------- */
const ENTRY_TYPES = ['education', 'certification', 'experience'];
const entryOut = e => ({ id: e.id, type: e.type, title: e.title, org: e.org, field: e.field, startDate: e.start_date, endDate: e.end_date, grade: e.grade, url: e.url, description: e.description });

router.get('/profile/entries', asyncRoute(async (req, res) => {
  const { rows } = await pool.query("select * from public.profile_entries where user_id=$1 order by type, coalesce(nullif(end_date,''),'9999') desc, start_date desc", [req.user.id]);
  res.json({ items: rows.map(entryOut) });
}));

async function saveEntry(req, id) {
  const type = req.body && req.body.type;
  if (!ENTRY_TYPES.includes(type)) throw new HttpError(400, 'Choose education, certification or experience.');
  const v = assertValid(validateForm(forms.entry, req.body));
  if (v.startDate && v.endDate && v.endDate < v.startDate) throw new HttpError(400, 'End must be after start.', { fields: { endDate: 'End must be after start.' } });
  const params = [type, v.title, v.org, v.field, v.startDate, v.endDate, v.grade, v.url, v.description];
  if (id) {
    const { rows } = await pool.query(`update public.profile_entries set type=$1,title=$2,org=$3,field=$4,start_date=$5,end_date=$6,grade=$7,url=$8,description=$9
      where id=$10 and user_id=$11 returning *`, [...params, id, req.user.id]);
    if (!rows[0]) throw new HttpError(404, 'Entry not found.');
    return rows[0];
  }
  const { rows: count } = await pool.query('select count(*)::int as n from public.profile_entries where user_id=$1', [req.user.id]);
  if (count[0].n >= 40) throw new HttpError(400, 'That is a lot of entries. Remove an old one first.');
  const { rows } = await pool.query(`insert into public.profile_entries(type,title,org,field,start_date,end_date,grade,url,description,user_id)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`, [...params, req.user.id]);
  return rows[0];
}
router.post('/profile/entries', asyncRoute(async (req, res) => res.status(201).json({ item: entryOut(await saveEntry(req)) })));
router.put('/profile/entries/:id', asyncRoute(async (req, res) => res.json({ item: entryOut(await saveEntry(req, req.params.id)) })));
router.delete('/profile/entries/:id', asyncRoute(async (req, res) => {
  const { rowCount } = await pool.query('delete from public.profile_entries where id=$1 and user_id=$2', [req.params.id, req.user.id]);
  if (!rowCount) throw new HttpError(404, 'Entry not found.');
  res.json({ ok: true });
}));

/* --------------------------- Badges and ratings --------------------------- */
/** Completed requests per role, used for badges and profile stats. */
async function activityStats(userId) {
  const { rows } = await pool.query(`select
      (select count(*) from public.proposals r join public.gigs g on g.id=r.target_id where r.user_id=$1 and r.completed_at is not null)::int as gigs_done,
      (select count(*) from public.proposals r join public.gigs g on g.id=r.target_id where g.owner_id=$1 and r.completed_at is not null)::int as gigs_hired,
      (select count(*) from public.enquiries r join public.products p on p.id=r.target_id where p.owner_id=$1 and r.completed_at is not null)::int as sales,
      (select count(*) from public.enquiries r join public.products p on p.id=r.target_id where r.user_id=$1 and r.completed_at is not null)::int as purchases,
      (select count(*) from public.tutoring_requests r join public.tutors t on t.id=r.target_id where t.owner_id=$1 and r.completed_at is not null)::int as sessions_taught,
      (select count(*) from public.startups where owner_id=$1)::int as startups,
      (select count(*) from public.post_comments where user_id=$1)::int as comments,
      (select count(*) from public.posts where owner_id=$1)::int as posts,
      (select coalesce(avg(rating),0)::float from public.reviews where reviewee_id=$1) as rating,
      (select count(*) from public.reviews where reviewee_id=$1)::int as review_count`, [userId]);
  return rows[0];
}

/** Badges are earned from real activity; tiers go bronze -> silver -> gold. */
function badgesFor(user, s) {
  const out = [];
  const add = (id, label, description, tier = 'bronze') => out.push({ id, label, description, tier });
  if (user.verification === 'verified') add('verified', 'Verified student', 'Checked college email or student ID', 'gold');
  if (s.gigs_done >= 10) add('gigs', 'Gig veteran', `${s.gigs_done} gigs completed`, 'gold');
  else if (s.gigs_done >= 3) add('gigs', 'Gig regular', `${s.gigs_done} gigs completed`, 'silver');
  else if (s.gigs_done >= 1) add('gigs', 'First gig', 'Completed a first paid gig', 'bronze');
  if (s.sales >= 5) add('seller', 'Trusted seller', `${s.sales} sales completed`, 'silver');
  else if (s.sales >= 1) add('seller', 'Seller', 'Sold something on the Bazaar');
  if (s.sessions_taught >= 5) add('tutor', 'Experienced tutor', `${s.sessions_taught} sessions taught`, 'silver');
  else if (s.sessions_taught >= 1) add('tutor', 'Tutor', 'Taught a first session');
  if (s.gigs_hired >= 3) add('client', 'Repeat client', `Hired for ${s.gigs_hired} gigs`, 'silver');
  if (s.review_count >= 3 && s.rating >= 4.5) add('rated', 'Top rated', `${s.rating.toFixed(1)} from ${s.review_count} reviews`, 'gold');
  if (s.startups >= 1) add('founder', 'Founder', 'Runs a student startup');
  if (s.comments >= 10) add('helpful', 'Helpful', `${s.comments} replies in The Commons`);
  const filled = [user.bio, user.skills, user.city, user.headline].filter(Boolean).length;
  if (filled >= 4 && user.avatarUrl) add('profile', 'Complete profile', 'Photo, headline, bio and skills');
  return out;
}

router.get('/users/:id', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(`select ${USER_COLUMNS} from public.users where id=$1`, [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'This account no longer exists.');
  const u = publicUser(rows[0]);
  const isSelf = u.id === req.user.id;
  // Email is private: only shown to the person themselves.
  const profile = { ...u, email: isSelf ? u.email : undefined, monthlyBudget: undefined, lastLoginAt: undefined };
  const stats = await activityStats(u.id);
  const { rows: entries } = await pool.query("select * from public.profile_entries where user_id=$1 order by type, coalesce(nullif(end_date,''),'9999') desc, start_date desc", [u.id]);
  const { rows: reviews } = await pool.query(`select r.rating,r.comment,r.created_at,r.role,r.listing_kind,u.id as reviewer_id,u.name as reviewer_name,
      case when u.avatar_id is null then null else '/api/media/' || u.avatar_id end as reviewer_avatar
    from public.reviews r join public.users u on u.id=r.reviewer_id where r.reviewee_id=$1 order by r.created_at desc limit 20`, [u.id]);
  const listings = [];
  for (const [kind, def] of Object.entries(resources)) {
    if (def.private) continue;
    const vis = def.moderated ? " and status='Approved'" : '';
    const { rows: l } = await pool.query(`select id, ${def.titleField}::text as title, created_at, '${kind}' as kind from public.${def.table} where owner_id=$1${vis} order by created_at desc limit 6`, [u.id]);
    listings.push(...l);
  }
  listings.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const { rowCount: blocked } = await pool.query('select 1 from public.blocks where blocker_id=$1 and blocked_id=$2', [req.user.id, u.id]);
  res.json({ user: profile, isSelf, blocked: Boolean(blocked), stats, badges: badgesFor(u, stats), entries: entries.map(entryOut), reviews, listings: listings.slice(0, 12) });
}));

router.get('/profile/badges', asyncRoute(async (req, res) => {
  const u = publicUser(req.user);
  const stats = await activityStats(u.id);
  res.json({ stats, badges: badgesFor(u, stats) });
}));

/* -------------------------------- Reviews -------------------------------- */
router.post('/reviews', asyncRoute(async (req, res) => {
  const { source, requestId } = req.body || {};
  if (!REQUEST_TABLES.includes(source)) throw new HttpError(400, 'Unknown request.');
  const v = assertValid(validateForm(forms.review, req.body));
  if (!Number.isInteger(v.rating)) throw new HttpError(400, 'Pick 1 to 5 stars.', { fields: { rating: 'Pick 1 to 5 stars.' } });
  // Find the request together with its listing owner.
  let found = null;
  for (const [kind, def] of Object.entries(resources)) {
    if (def.requestTable !== source) continue;
    const { rows } = await pool.query(`select r.id,r.user_id,r.status,r.completed_at,t.owner_id,'${kind}' as kind from public.${source} r join public.${def.table} t on t.id=r.target_id
      where r.id=$1 and (r.target_kind is null or r.target_kind='${kind}')`, [requestId]);
    if (rows[0]) { found = rows[0]; break; }
  }
  if (!found) throw new HttpError(404, 'Request not found.');
  const isOwner = found.owner_id === req.user.id;
  const isSender = found.user_id === req.user.id;
  if (!isOwner && !isSender) throw new HttpError(403, 'Only the two people involved can leave a review.');
  if (!found.completed_at) throw new HttpError(409, 'Mark it as completed before leaving a review.');
  try {
    const { rows } = await pool.query(`insert into public.reviews(request_id,request_source,listing_kind,reviewer_id,reviewee_id,role,rating,comment)
      values($1,$2,$3,$4,$5,$6,$7,$8) returning id,rating,comment,created_at`,
      [found.id, source, found.kind, req.user.id, isOwner ? found.user_id : found.owner_id, isOwner ? 'as_applicant' : 'as_poster', v.rating, v.comment || '']);
    res.status(201).json({ review: rows[0] });
  } catch (error) {
    if (error.code === '23505') throw new HttpError(409, 'You already reviewed this.');
    throw error;
  }
}));

/* ------------------------------ Verification ------------------------------ */
router.patch('/admin/users/:id/verify', requireAdmin, asyncRoute(async (req, res) => {
  const on = req.body && req.body.verified === true;
  const { rows } = await pool.query(`update public.users set verified_at=${on ? 'now()' : 'null'},updated_at=now() where id=$1 returning ${USER_COLUMNS}`, [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'User not found.');
  res.json({ user: publicUser(rows[0]) });
}));

/* ---------------------------- Direct messages ---------------------------- */
const msgLimiter = rateLimit({ windowMs: 60 * 1000, max: 40, key: req => `msg:${req.user.id}`, message: 'Slow down a little. Try again in a minute.' });

async function isBlocked(a, b) {
  const { rowCount } = await pool.query('select 1 from public.blocks where (blocker_id=$1 and blocked_id=$2) or (blocker_id=$2 and blocked_id=$1)', [a, b]);
  return rowCount > 0;
}

/** Find or create the thread between two people (optionally about one listing). */
async function ensureThread(userId, otherId, { kind = null, listingId = null, requestId = null } = {}, client = pool) {
  const [a, b] = userId < otherId ? [userId, otherId] : [otherId, userId];
  const { rows } = await client.query(
    `insert into public.threads(a_id,b_id,listing_kind,listing_id,request_id) values($1,$2,$3,$4,$5)
     on conflict (a_id, b_id, coalesce(listing_id, '00000000-0000-0000-0000-000000000000'::uuid)) do update set request_id=coalesce(public.threads.request_id, excluded.request_id)
     returning id`, [a, b, kind, listingId, requestId]);
  return rows[0].id;
}

async function threadFor(id, userId) {
  const { rows } = await pool.query('select * from public.threads where id=$1 and (a_id=$2 or b_id=$2)', [id, userId]);
  if (!rows[0]) throw new HttpError(404, 'Conversation not found.');
  return rows[0];
}

router.post('/threads', asyncRoute(async (req, res) => {
  const { userId, kind, listingId } = req.body || {};
  if (!userId || userId === req.user.id) throw new HttpError(400, 'Choose someone to message.');
  const { rowCount } = await pool.query('select 1 from public.users where id=$1', [userId]);
  if (!rowCount) throw new HttpError(404, 'This account no longer exists.');
  if (await isBlocked(req.user.id, userId)) throw new HttpError(403, 'You cannot message this person.');
  let context = {};
  if (listingId) {
    const def = resources[kind];
    if (!def || def.private) throw new HttpError(400, 'Unknown listing.');
    const { rows } = await pool.query(`select owner_id from public.${def.table} where id=$1`, [listingId]);
    if (!rows[0]) throw new HttpError(404, 'This listing no longer exists.');
    if (rows[0].owner_id !== userId && rows[0].owner_id !== req.user.id) throw new HttpError(400, 'Listing chats are with the person who posted it.');
    context = { kind, listingId };
  }
  res.status(201).json({ id: await ensureThread(req.user.id, userId, context) });
}));

/** Thread list with the other person, the listing it is about, last message and unread count. */
function listingTitleSql() {
  return Object.entries(resources).filter(([, d]) => !d.private)
    .map(([kind, d]) => `when '${kind}' then (select ${d.titleField}::text from public.${d.table} where id=t.listing_id)`).join(' ');
}

router.get('/threads', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(`select t.id,t.listing_kind,t.listing_id,t.last_message_at,
      case t.listing_kind ${listingTitleSql()} end as listing_title,
      o.id as other_id,o.name as other_name,o.email_verified_at,o.verified_at,o.email as other_email,
      case when o.avatar_id is null then null else '/api/media/' || o.avatar_id end as other_avatar,
      (select body from public.messages m where m.thread_id=t.id order by created_at desc limit 1) as last_body,
      (select sender_id from public.messages m where m.thread_id=t.id order by created_at desc limit 1) as last_sender,
      (select count(*) from public.messages m where m.thread_id=t.id and m.sender_id<>$1 and m.read_at is null)::int as unread
    from public.threads t join public.users o on o.id = case when t.a_id=$1 then t.b_id else t.a_id end
    where t.a_id=$1 or t.b_id=$1 order by t.last_message_at desc limit 100`, [req.user.id]);
  res.json({ items: rows.map(r => ({
    id: r.id, listingKind: r.listing_kind, listingId: r.listing_id, listingTitle: r.listing_title, lastMessageAt: r.last_message_at,
    lastBody: r.last_body, lastFromMe: r.last_sender === req.user.id, unread: r.unread,
    other: { id: r.other_id, name: r.other_name, avatarUrl: r.other_avatar, verification: publicUser({ email: r.other_email, email_verified_at: r.email_verified_at, verified_at: r.verified_at }).verification }
  })) });
}));

router.get('/threads/unread', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(`select count(*)::int as unread from public.messages m join public.threads t on t.id=m.thread_id
    where (t.a_id=$1 or t.b_id=$1) and m.sender_id<>$1 and m.read_at is null`, [req.user.id]);
  res.json(rows[0]);
}));

router.get('/threads/:id/messages', asyncRoute(async (req, res) => {
  const t = await threadFor(req.params.id, req.user.id);
  const after = req.query.after ? new Date(String(req.query.after)) : null;
  const { rows } = await pool.query(`select id,sender_id,body,created_at,read_at from public.messages where thread_id=$1
    ${after && !Number.isNaN(after.getTime()) ? 'and created_at > $2' : ''} order by created_at asc limit 300`, after && !Number.isNaN(after.getTime()) ? [t.id, after] : [t.id]);
  // Opening the conversation marks the other person's messages as read (read receipts).
  await pool.query('update public.messages set read_at=now() where thread_id=$1 and sender_id<>$2 and read_at is null', [t.id, req.user.id]);
  const { rows: seen } = await pool.query('select max(created_at) as at from public.messages where thread_id=$1 and sender_id=$2 and read_at is not null', [t.id, req.user.id]);
  res.json({ items: rows.map(m => ({ id: m.id, mine: m.sender_id === req.user.id, body: m.body, createdAt: m.created_at })), seenUpTo: seen[0].at });
}));

router.post('/threads/:id/messages', msgLimiter, asyncRoute(async (req, res) => {
  const t = await threadFor(req.params.id, req.user.id);
  const other = t.a_id === req.user.id ? t.b_id : t.a_id;
  if (await isBlocked(req.user.id, other)) throw new HttpError(403, 'You cannot message this person.');
  const v = assertValid(validateForm(forms.message, req.body));
  const { rows } = await pool.query('insert into public.messages(thread_id,sender_id,body) values($1,$2,$3) returning id,body,created_at', [t.id, req.user.id, v.body]);
  await pool.query('update public.threads set last_message_at=now() where id=$1', [t.id]);
  res.status(201).json({ item: { id: rows[0].id, mine: true, body: rows[0].body, createdAt: rows[0].created_at } });
}));

/* -------------------------------- Blocking -------------------------------- */
router.post('/blocks/:userId', asyncRoute(async (req, res) => {
  if (req.params.userId === req.user.id) throw new HttpError(400, 'You cannot block yourself.');
  await pool.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2) on conflict do nothing', [req.user.id, req.params.userId]);
  res.json({ ok: true, blocked: true });
}));
router.delete('/blocks/:userId', asyncRoute(async (req, res) => {
  await pool.query('delete from public.blocks where blocker_id=$1 and blocked_id=$2', [req.user.id, req.params.userId]);
  res.json({ ok: true, blocked: false });
}));

module.exports = { router, ensureThread, isBlocked, activityStats };
