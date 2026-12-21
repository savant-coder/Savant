/**
 * Admin console API. Every route requires an administrator (mounted after
 * requireAuth, guarded by requireAdmin). Other admin powers live next to the
 * feature they act on and are linked from the console:
 *   moderation      /api/admin/queue, /api/admin/:kind/:id           (features.js)
 *   verification    /api/admin/users/:id/verify                      (social.js)
 *   tickets         /api/support/admin/tickets...                    (redressal.js)
 *   payments        /api/admin/gateway-payments...                   (gateway.js)
 *   any listing     edit/delete through the normal routes            (resources.js)
 *
 *   GET   /api/admin/overview                    counts for the console
 *   GET   /api/admin/users?q=&filter=&page=      search and list accounts
 *   PATCH /api/admin/users/:id/role              { role: 'admin' | 'student' }
 *   PATCH /api/admin/users/:id/suspension        { suspended: true|false, reason }
 */
const express = require('express');
const config = require('../config');
const { pool } = require('../db');
const { asyncRoute, HttpError, requireAdmin, verificationOf } = require('../middleware');

const router = express.Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 25;
const pageNumber = value => Math.floor(Math.max(0, Math.min(400, Number(value) || 0)));

const count = async (sql, params = []) => {
  try { return (await pool.query(sql, params)).rows[0].n; } catch { return null; } // a feature's tables may not exist yet
};

router.get('/admin/overview', requireAdmin, asyncRoute(async (req, res) => {
  const [users, newUsers, admins, suspended, verified, pendingModeration, openTickets, overdueTickets, heldPayments, payoutsDue, failedLogins, listings, posts] = await Promise.all([
    count('select count(*)::int as n from public.users'),
    count("select count(*)::int as n from public.users where created_at > now() - interval '7 days'"),
    count("select count(*)::int as n from public.users where role='admin'"),
    count('select count(*)::int as n from public.users where suspended_at is not null'),
    count('select count(*)::int as n from public.users where verified_at is not null'),
    count("select ((select count(*) from public.opportunities where status='Pending') + (select count(*) from public.competitions where status='Pending'))::int as n"),
    count("select count(*)::int as n from public.complaints where status in ('Submitted','Under Review')"),
    count("select count(*)::int as n from public.complaints where status in ('Submitted','Under Review') and created_at < now() - interval '7 days'"),
    count("select count(*)::int as n from public.gateway_payments where status='held'"),
    count("select count(*)::int as n from public.gateway_payments where status='release_pending'"),
    count("select count(*)::int as n from public.login_events where success=false and created_at > now() - interval '24 hours'"),
    count('select ((select count(*) from public.gigs) + (select count(*) from public.products) + (select count(*) from public.tutors) + (select count(*) from public.startups) + (select count(*) from public.opportunities) + (select count(*) from public.competitions))::int as n'),
    count('select count(*)::int as n from public.posts')
  ]);
  res.json({ users, newUsers, admins, suspended, verified, pendingModeration, openTickets, overdueTickets, heldPayments, payoutsDue, failedLogins, listings, posts });
}));

router.get('/admin/users', requireAdmin, asyncRoute(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80);
  const filter = ['admins', 'verified', 'suspended', 'unverified'].includes(req.query.filter) ? req.query.filter : '';
  const page = pageNumber(req.query.page);
  const where = [];
  const params = [];
  if (q) { params.push(`%${q.replace(/[%_\\]/g, '\\$&')}%`); where.push(`(u.name ilike $${params.length} or u.email ilike $${params.length} or u.username ilike $${params.length})`); }
  if (filter === 'admins') where.push("u.role='admin'");
  if (filter === 'verified') where.push('u.verified_at is not null');
  if (filter === 'unverified') where.push('u.verified_at is null');
  if (filter === 'suspended') where.push('u.suspended_at is not null');
  const sql = `select u.id, u.name, u.email, u.username, u.role, u.college, u.city, u.created_at, u.last_login_at, u.email_verified_at, u.verified_at, u.suspended_at, u.suspended_reason,
      (select count(*)::int from public.gigs g where g.owner_id=u.id) + (select count(*)::int from public.products p where p.owner_id=u.id) + (select count(*)::int from public.tutors t where t.owner_id=u.id) as listings,
      (select count(*)::int from public.posts p where p.owner_id=u.id) as posts
    from public.users u ${where.length ? `where ${where.join(' and ')}` : ''}
    order by (u.role='admin') desc, u.created_at desc limit ${PAGE + 1} offset ${page * PAGE}`;
  const { rows } = await pool.query(sql, params);
  res.json({
    page, hasMore: rows.length > PAGE,
    users: rows.slice(0, PAGE).map(u => ({
      id: u.id, name: u.name, email: u.email, username: u.username, role: u.role, college: u.college, city: u.city,
      createdAt: u.created_at, lastLoginAt: u.last_login_at, listings: u.listings, posts: u.posts,
      verification: verificationOf(u), blueTick: Boolean(u.verified_at), suspended: Boolean(u.suspended_at), suspendedReason: u.suspended_reason,
      fixedAdmin: config.adminEmails.includes(String(u.email).toLowerCase()), isYou: u.id === req.user.id
    }))
  });
}));

async function target(id) {
  if (!UUID_RE.test(String(id))) throw new HttpError(404, 'User not found.');
  const { rows } = await pool.query('select id, email, role, suspended_at from public.users where id=$1', [id]);
  if (!rows[0]) throw new HttpError(404, 'User not found.');
  return rows[0];
}

router.patch('/admin/users/:id/role', requireAdmin, asyncRoute(async (req, res) => {
  const role = req.body && req.body.role;
  if (!['admin', 'student'].includes(role)) throw new HttpError(400, 'Choose admin or student.');
  const u = await target(req.params.id);
  if (u.id === req.user.id) throw new HttpError(409, 'You cannot change your own role.');
  if (role === 'student' && config.adminEmails.includes(String(u.email).toLowerCase())) {
    throw new HttpError(409, 'This account is an administrator by configuration (the Savant team email or ADMIN_EMAILS) and cannot be demoted here.');
  }
  await pool.query('update public.users set role=$2, updated_at=now() where id=$1', [u.id, role]);
  console.log(`[admin] ${req.user.email} set role=${role} for user ${u.id}`);
  res.json({ ok: true, role });
}));

router.patch('/admin/users/:id/suspension', requireAdmin, asyncRoute(async (req, res) => {
  const suspended = req.body && req.body.suspended === true;
  const reason = String((req.body && req.body.reason) || '').trim().slice(0, 300);
  const u = await target(req.params.id);
  if (u.id === req.user.id) throw new HttpError(409, 'You cannot suspend your own account.');
  if (suspended && u.role === 'admin') throw new HttpError(409, 'Remove admin rights before suspending an administrator.');
  if (suspended && reason.length < 5) throw new HttpError(400, 'Give a short reason (at least 5 characters). It is kept for the record.', { fields: { reason: 'Give a short reason.' } });
  await pool.query(`update public.users set suspended_at=${suspended ? 'now()' : 'null'}, suspended_reason=$2, updated_at=now() where id=$1`, [u.id, suspended ? reason : '']);
  if (suspended) await pool.query("delete from public.session where (sess->>'userId')=$1", [u.id]).catch(() => {}); // sign them out everywhere
  console.log(`[admin] ${req.user.email} ${suspended ? 'suspended' : 'restored'} user ${u.id}`);
  res.json({ ok: true, suspended });
}));

module.exports = router;
module.exports.pageNumber = pageNumber;
