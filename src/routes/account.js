/**
 * Signed-in account management: profile, monthly budget, password change,
 * login history, profile versions and permanent account deletion.
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const { OAuth2Client } = require('google-auth-library');
const { forms, validateForm } = require('../../shared/validation');
const { pool } = require('../db');
const mailer = require('../mailer');
const config = require('../config');
const { HttpError, asyncRoute, assertValid, requireSameOrigin, publicUser, USER_COLUMNS, rateLimit } = require('../middleware');

const router = express.Router();
const { parseMonthlyBudget } = require('../../shared/budget');
const googleLinkLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 });


router.get('/account/google', asyncRoute(async (req, res) => {
  const { rows } = await pool.query('select google_sub from public.users where id=$1', [req.user.id]);
  res.json({ linked: Boolean(rows[0]?.google_sub) });
}));

router.post('/account/google/start', googleLinkLimiter, requireSameOrigin, asyncRoute(async (req, res) => {
  const password = String(req.body.password || '');
  if (!password || password.length > 200) throw new HttpError(400, 'Enter your Savant password to continue.');
  const { rows } = await pool.query('select password_hash,google_sub from public.users where id=$1', [req.user.id]);
  if (!rows[0] || !await bcrypt.compare(password, rows[0].password_hash)) {
    throw new HttpError(401, 'Your Savant password is incorrect.');
  }
  if (rows[0].google_sub) throw new HttpError(409, 'A Google account is already linked.');
  if (!config.google.clientId || !config.google.clientSecret || !config.google.redirectUri) throw new HttpError(503, 'Google sign-in is not configured on this server.');
  const client = new OAuth2Client(config.google.clientId, config.google.clientSecret, config.google.redirectUri);
  const state = crypto.randomBytes(32).toString('base64url');
  const nonce = crypto.randomBytes(32).toString('base64url');
  const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
  req.session.googleOAuth = { state, nonce, codeVerifier, intent: 'link', mode: 'link', userId: req.user.id, createdAt: Date.now() };
  await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
  res.json({ url: client.generateAuthUrl({
    access_type: 'online', response_type: 'code', scope: ['openid', 'email', 'profile'],
    state, nonce, code_challenge: codeChallenge, code_challenge_method: 'S256', prompt: 'select_account'
  }) });
}));

router.get('/profile', asyncRoute(async (req, res) => res.json({ user: publicUser(req.user) })));

router.put('/profile', asyncRoute(async (req, res) => {
  const v = assertValid(validateForm(forms.profile, req.body));
  const { rows } = await pool.query(
    `update public.users set name=$1,college=$2,course=$3,city=$4,bio=$5,skills=$6,headline=$7,links=$8,updated_at=now() where id=$9 returning ${USER_COLUMNS}`,
    [v.name, v.college, v.course, v.city, v.bio, v.skills, v.headline || '', v.links || '', req.user.id]
  );
  res.json({ user: publicUser(rows[0]) });
}));

router.put('/profile/budget', asyncRoute(async (req, res) => {
  const budget = parseMonthlyBudget(req.body && req.body.monthlyBudget);
  if (budget === null) throw new HttpError(400, 'Budget must be between ₹0 and ₹1,00,00,000.');
  const { rows } = await pool.query(`update public.users set monthly_budget=$1,updated_at=now() where id=$2 returning ${USER_COLUMNS}`, [budget, req.user.id]);
  res.json({ user: publicUser(rows[0]) });
}));

router.put('/account/password', asyncRoute(async (req, res) => {
  const v = assertValid(validateForm(forms.changePassword, req.body));
  const { rows } = await pool.query('select password_hash from public.users where id=$1', [req.user.id]);
  if (!await bcrypt.compare(v.currentPassword, rows[0].password_hash)) {
    throw new HttpError(401, 'Your current password is incorrect.', { fields: { currentPassword: 'Incorrect password.' } });
  }
  if (v.currentPassword === v.password) throw new HttpError(400, 'Choose a password different from your current one.', { fields: { password: 'Must differ from the current password.' } });
  await pool.query('update public.users set password_hash=$1,updated_at=now() where id=$2', [await bcrypt.hash(v.password, 12), req.user.id]);
  // Sign out every *other* device; keep this session.
  await pool.query("delete from public.session where sess->>'userId'=$1 and sid<>$2", [req.user.id, req.sessionID]);
  mailer.sendSecurityAlert(req.user, 'Your password was changed').catch(() => {});
  res.json({ ok: true });
}));

router.get('/account/security', asyncRoute(async (req, res) => {
  const { rows: events } = await pool.query(
    'select success,ip,user_agent,created_at from public.login_events where user_id=$1 order by created_at desc limit 15', [req.user.id]
  );
  const { rows: sessions } = await pool.query("select count(*)::int as count from public.session where sess->>'userId'=$1 and expire>now()", [req.user.id]);
  res.json({ events, activeSessions: sessions[0].count, mailMode: mailer.mailMode() });
}));

router.post('/account/logout-others', asyncRoute(async (req, res) => {
  const { rowCount } = await pool.query("delete from public.session where sess->>'userId'=$1 and sid<>$2", [req.user.id, req.sessionID]);
  res.json({ ok: true, signedOut: rowCount });
}));

router.get('/profile-versions', asyncRoute(async (req, res) => {
  const { rows } = await pool.query('select id,title,content,created_at as "createdAt" from public.profile_versions where user_id=$1 order by created_at desc', [req.user.id]);
  res.json({ items: rows });
}));

router.post('/profile-versions', asyncRoute(async (req, res) => {
  const fields = [
    { name: 'title', label: 'Version title', type: 'text', required: true, minLength: 3, maxLength: 120 },
    { name: 'content', label: 'Profile content', type: 'textarea', required: true, minLength: 10, maxLength: 4000 }
  ];
  const v = assertValid(validateForm(fields, req.body));
  const { rows } = await pool.query('insert into public.profile_versions(user_id,title,content) values($1,$2,$3) returning id,title,content,created_at as "createdAt"', [req.user.id, v.title, v.content]);
  res.status(201).json({ item: rows[0] });
}));

router.delete('/profile-versions/:id', asyncRoute(async (req, res) => {
  const { rowCount } = await pool.query('delete from public.profile_versions where id=$1 and user_id=$2', [req.params.id, req.user.id]);
  if (!rowCount) throw new HttpError(404, 'Version not found.');
  res.json({ ok: true });
}));

/**
 * Permanent account deletion. Requires the current password and the word
 * DELETE, runs in a single transaction and removes every session.
 */
router.delete('/account', requireSameOrigin, asyncRoute(async (req, res) => {
  const body = req.body || {};
  if (typeof body.password !== 'string' || !body.password) throw new HttpError(400, 'Enter your current password to confirm account deletion.');
  if (body.confirmation !== 'DELETE') throw new HttpError(400, 'Type DELETE exactly to confirm account deletion.');

  const client = await pool.connect();
  let open = false;
  try {
    await client.query('BEGIN');
    open = true;
    const { rows } = await client.query('select password_hash from public.users where id=$1 for update', [req.user.id]);
    if (!rows[0] || !await bcrypt.compare(body.password, rows[0].password_hash)) {
      await client.query('ROLLBACK');
      open = false;
      throw new HttpError(401, 'The password you entered is incorrect.');
    }
    const { rows: owned } = await client.query(
      `select id from public.gigs where owner_id=$1 union select id from public.products where owner_id=$1
       union select id from public.tutors where owner_id=$1 union select id from public.opportunities where owner_id=$1
       union select id from public.competitions where owner_id=$1 union select id from public.posts where owner_id=$1
       union select id from public.startups where owner_id=$1`, [req.user.id]
    );
    const ids = owned.map(r => r.id);
    if (ids.length) {
      // Keep other users' requests, but sever links to listings that are about to disappear.
      for (const table of ['proposals', 'enquiries', 'tutoring_requests']) {
        await client.query(`update public.${table} set target_id=gen_random_uuid() where user_id<>$2 and target_id=any($1::uuid[])`, [ids, req.user.id]);
      }
      await client.query('delete from public.bookmarks where target_id=any($1::uuid[])', [ids]);
    }
    await client.query("delete from public.session where sess->>'userId'=$1", [req.user.id]);
    const { rowCount } = await client.query('delete from public.users where id=$1', [req.user.id]);
    if (rowCount !== 1) throw new Error('The authenticated account could not be found.');
    await client.query('COMMIT');
    open = false;
  } catch (error) {
    if (open) {
      try { await client.query('ROLLBACK'); } catch (e) { console.error('Account deletion rollback failed:', e.message); }
    }
    if (error.code === '23503') throw new HttpError(409, 'Account deletion could not be completed because a linked database record blocks it. No changes were made.');
    throw error;
  } finally {
    client.release();
  }
  req.session = null; // sessions were already deleted inside the transaction
  res.clearCookie('connect.sid', { httpOnly: true, sameSite: 'lax', secure: config.isProduction });
  res.json({ ok: true, message: 'Your account has been permanently deleted.' });
}));

module.exports = router;
