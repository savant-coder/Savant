/**
 * Generic CRUD routes for every listing module (gigs, products, tutors,
 * opportunities, competitions, startups, posts, transactions).
 *
 *   GET    /api/:kind          Read   - list records (with owner name, saved flag, counts)
 *   GET    /api/:kind/:id      Read   - one record
 *   POST   /api/:kind          Create - validated insert
 *   PUT    /api/:kind/:id      Update - validated update, owner (or admin) only
 *   DELETE /api/:kind/:id      Delete - owner (or admin) only
 *
 * Field lists and validation rules come from shared/validation.js, so adding a
 * field there updates the browser form, the validation and the SQL together.
 */
const express = require('express');
const { resources, validateForm } = require('../../shared/validation');
const { pool } = require('../db');
const { HttpError, asyncRoute, assertValid, verificationOf } = require('../middleware');
const { withTransaction } = require('../db');
const { attachImages } = require('./media');

const router = express.Router();

/** Kinds where an administrator may edit or delete other people's records. */
const ADMIN_MANAGED = ['opportunities', 'competitions', 'posts', 'gigs', 'products', 'tutors', 'startups'];

const columnOf = field => field.column || field.name;

function definitionFor(kind) {
  const def = resources[kind];
  if (!def) throw new HttpError(404, 'Unknown module.');
  return def;
}

/**
 * Build the SELECT used for lists and single records. Everything that depends
 * on the viewer (is_mine, saved, voted, my_request) is computed in SQL with
 * the viewer id as $1.
 */
function selectSql(kind, def, where) {
  const extras = [
    "u.name as owner_name",
    "u.avatar_id as owner_avatar",
    "u.email as owner_email_hidden", "u.email_verified_at as owner_email_verified", "u.verified_at as owner_verified_at",
    "(select round(avg(rv.rating)::numeric, 1)::float from public.reviews rv where rv.reviewee_id=t.owner_id) as owner_rating",
    "(select count(*)::int from public.reviews rv where rv.reviewee_id=t.owner_id) as owner_reviews",
    `array(select m.id from public.media m where m.target_kind='${kind}' and m.target_id=t.id order by m.position) as images`,
    "(t.owner_id = $1) as is_mine",
    `exists(select 1 from public.bookmarks b where b.user_id=$1 and b.kind='${kind}' and b.target_id=t.id) as saved`
  ];
  if (def.requestTable) {
    extras.push(`(select count(*)::int from public.${def.requestTable} r where r.target_id=t.id) as request_count`);
    extras.push(`(select r.status from public.${def.requestTable} r where r.target_id=t.id and r.user_id=$1 order by r.created_at desc limit 1) as my_request`);
  }
  if (kind === 'posts') {
    extras.push('(select count(*)::int from public.post_votes v where v.post_id=t.id) as vote_count');
    extras.push('(select count(*)::int from public.post_comments c where c.post_id=t.id) as comment_count');
    extras.push('exists(select 1 from public.post_votes v where v.post_id=t.id and v.user_id=$1) as voted');
  }
  return `select t.*, ${extras.join(', ')} from public.${def.table} t join public.users u on u.id=t.owner_id where ${where}`;
}

/** Visibility rules: private finance, moderation for opportunities/competitions. */
function visibility(kind, def, user) {
  if (def.private) return 't.owner_id=$1';
  if (def.moderated && user.role !== 'admin') return "(t.status='Approved' or t.owner_id=$1)";
  return 'true';
}

const ORDER = {
  opportunities: 't.deadline asc', competitions: 't.deadline asc',
  transactions: 't.date desc, t.created_at desc'
};

/** Convert a database row into the JSON shape the browser expects. */
function present(kind, row) {
  const out = { ...row, kind };
  // Map snake_case columns back to the field names used by forms (lookingFor, requiresResume...).
  for (const f of resources[kind].fields) if (f.column && row[f.column] !== undefined) { out[f.name] = row[f.column]; delete out[f.column]; }
  out.owner_verification = verificationOf({ email: row.owner_email_hidden, email_verified_at: row.owner_email_verified, verified_at: row.owner_verified_at });
  delete out.owner_email_hidden; delete out.owner_email_verified; delete out.owner_verified_at;
  out.images = (row.images || []).map(id => `/api/media/${id}`);
  out.owner_avatar = row.owner_avatar ? `/api/media/${row.owner_avatar}` : null;
  if (kind === 'startups') { out.lookingFor = row.looking_for; delete out.looking_for; }
  for (const key of ['budget', 'price', 'rate', 'stipend', 'prize', 'amount', 'rating']) {
    if (out[key] !== undefined && out[key] !== null) out[key] = Number(out[key]);
  }
  for (const key of ['deadline', 'date']) {
    if (out[key] instanceof Date) out[key] = toDateString(out[key]);
  }
  return out;
}
const toDateString = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function findOne(kind, id, user) {
  const def = definitionFor(kind);
  const { rows } = await pool.query(selectSql(kind, def, `t.id=$2 and ${visibility(kind, def, user)}`), [user.id, id]);
  if (!rows[0]) throw new HttpError(404, 'Record not found.');
  return rows[0];
}

/** Owners may change their records; admins may also manage public content. */
async function assertCanModify(kind, id, user) {
  const def = definitionFor(kind);
  const { rows } = await pool.query(`select * from public.${def.table} where id=$1`, [id]);
  const row = rows[0];
  if (!row) throw new HttpError(404, 'Record not found.');
  const isAdmin = user.role === 'admin' && ADMIN_MANAGED.includes(kind);
  if (row.owner_id !== user.id && !isAdmin) throw new HttpError(403, 'Only the person who created this can change it.');
  return row;
}

/* --------------------------------- routes --------------------------------- */
router.get('/:kind', asyncRoute(async (req, res, next) => {
  if (!resources[req.params.kind]) return next();
  const kind = req.params.kind;
  const def = definitionFor(kind);
  const clauses = [visibility(kind, def, req.user)];
  const params = [req.user.id];
  if (req.query.mine === '1') clauses.push('t.owner_id=$1');
  // Optional server-side search (the browser also filters instantly on the client).
  if (req.query.q) {
    params.push(`%${String(req.query.q).slice(0, 80)}%`);
    const textColumns = def.fields.filter(f => ['text', 'textarea', 'select'].includes(f.type)).map(f => `t.${columnOf(f)}::text`);
    clauses.push(`concat_ws(' ', ${textColumns.join(', ')}) ilike $${params.length}`);
  }
  const sql = `${selectSql(kind, def, clauses.join(' and '))} order by ${ORDER[kind] || 't.created_at desc'} limit 500`;
  const { rows } = await pool.query(sql, params);
  res.json({ items: rows.map(r => present(kind, r)) });
}));

router.get('/:kind/:id', asyncRoute(async (req, res, next) => {
  if (!resources[req.params.kind]) return next();
  res.json({ item: present(req.params.kind, await findOne(req.params.kind, req.params.id, req.user)) });
}));

router.post('/:kind', asyncRoute(async (req, res, next) => {
  if (!resources[req.params.kind]) return next();
  const kind = req.params.kind;
  const def = definitionFor(kind);
  const values = assertValid(validateForm(def.fields, req.body, 'create'));
  const fields = def.fields.filter(f => !f.editOnly);
  const columns = ['owner_id', ...fields.map(columnOf)];
  const params = [req.user.id, ...fields.map(f => values[f.name])];
  // Content submitted by an admin is approved straight away.
  if (def.moderated && req.user.role === 'admin') { columns.push('status'); params.push('Approved'); }
  const placeholders = params.map((_, i) => `$${i + 1}`).join(',');
  const id = await withTransaction(async client => {
    const { rows } = await client.query(`insert into public.${def.table}(${columns.join(',')}) values(${placeholders}) returning id`, params);
    if (!def.private) await attachImages(client, { kind, targetId: rows[0].id, userId: req.user.id, ids: req.body.images });
    return rows[0].id;
  });
  const rows = [{ id }];
  res.status(201).json({ item: present(kind, await findOne(kind, rows[0].id, req.user)) });
}));

router.put('/:kind/:id', asyncRoute(async (req, res, next) => {
  if (!resources[req.params.kind]) return next();
  const kind = req.params.kind;
  const def = definitionFor(kind);
  const original = await assertCanModify(kind, req.params.id, req.user);
  // Pass the stored row so a legacy select value (from older data) is still accepted on edit.
  const originalByName = Object.fromEntries(def.fields.map(f => [f.name, original[columnOf(f)]]));
  const values = assertValid(validateForm(def.fields, { ...req.body, __original: originalByName }, 'edit'));
  const fields = def.fields.filter(f => !f.editOnly || values[f.name]);
  const sets = fields.map((f, i) => `${columnOf(f)}=$${i + 1}`);
  const params = fields.map(f => values[f.name]);
  // An edited submission goes back to the moderation queue unless an admin made the change.
  if (def.moderated && req.user.role !== 'admin') sets.push("status='Pending'");
  if (kind !== 'transactions') sets.push('updated_at=now()');
  params.push(req.params.id);
  await withTransaction(async client => {
    await client.query(`update public.${def.table} set ${sets.join(',')} where id=$${params.length}`, params);
    // Only the owner's own uploads can be attached; an admin editing keeps the existing photos.
    if (!def.private && original.owner_id === req.user.id) await attachImages(client, { kind, targetId: req.params.id, userId: req.user.id, ids: req.body.images });
  });
  res.json({ item: present(kind, await findOne(kind, req.params.id, req.user)) });
}));

router.delete('/:kind/:id', asyncRoute(async (req, res, next) => {
  if (!resources[req.params.kind]) return next();
  const kind = req.params.kind;
  const def = definitionFor(kind);
  await assertCanModify(kind, req.params.id, req.user);
  await pool.query(`delete from public.${def.table} where id=$1`, [req.params.id]);
  // Clean up bookmarks pointing at the deleted record.
  await pool.query('delete from public.bookmarks where kind=$1 and target_id=$2', [kind, req.params.id]);
  await pool.query('delete from public.media where target_kind=$1 and target_id=$2', [kind, req.params.id]);
  res.json({ ok: true });
}));

module.exports = { router, present, selectSql, visibility, definitionFor };
