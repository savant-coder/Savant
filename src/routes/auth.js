/**
 * Authentication routes.
 *
 * Registration is a two-step flow:
 *   1. POST /register      validate + CAPTCHA, store a *pending* sign-up and email a 6-digit code
 *   2. POST /verify-email  check the code, create the real user row, start the session
 *
 * Login adds CAPTCHA, per-account lockout after repeated failures, session
 * regeneration (prevents session fixation) and a login history entry.
 */
const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { forms, validateForm, EMAIL_RE } = require('../../shared/validation');
const config = require('../config');
const { pool, withTransaction } = require('../db');
const mailer = require('../mailer');
const { HttpError, asyncRoute, assertValid, rateLimit, requireCaptcha, publicUser, loadUser, USER_COLUMNS } = require('../middleware');

const router = express.Router();
const BCRYPT_ROUNDS = 12;
// Compared against when an email is unknown, so failed logins take the same time either way.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', BCRYPT_ROUNDS);

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30 });
const codeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 15, message: 'Too many code requests. Please wait 15 minutes.' });

/* --------------------------------- helpers --------------------------------- */
const normaliseEmail = email => String(email || '').trim().toLowerCase();
const hashCode = code => crypto.createHash('sha256').update(`${config.sessionSecret}:${code}`).digest('hex');
const newCode = () => String(crypto.randomInt(0, 10 ** config.codes.length)).padStart(config.codes.length, '0');

/** Constant-time comparison of two hex digests. */
function sameHash(a, b) {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * Create or replace the one-time code for (email, purpose) and email it.
 * Returns the response fragment for the browser.
 */
async function issueCode({ email, name, purpose, payload = {} }) {
  if (config.isProduction && mailer.mailMode() === 'console') {
    throw new HttpError(503, 'Email delivery is not configured. Please try again later.');
  }
  const code = newCode();
  await pool.query(
    `insert into public.email_codes(email,purpose,code_hash,payload,attempts,expires_at,last_sent_at)
     values($1,$2,$3,$4,0,now() + make_interval(mins => $5),now())
     on conflict (email,purpose) do update set code_hash=excluded.code_hash,payload=excluded.payload,attempts=0,expires_at=excluded.expires_at,last_sent_at=now()`,
    [email, purpose, hashCode(code), JSON.stringify(payload), config.codes.ttlMinutes]
  );
  const send = purpose === 'register' ? mailer.sendVerificationCode : mailer.sendPasswordResetCode;
  let delivery;
  try {
    delivery = await send(email, name, code);
  } catch (error) {
    // Details are logged by the mailer; the user gets a clear, safe message.
    console.error('Email delivery failed:', error.code || 'provider error');
    throw new HttpError(502, 'We could not send the verification email right now. Please try again in a minute. If it keeps failing, contact the site admin.');
  }
  const response = { email, expiresInSeconds: config.codes.ttlMinutes * 60, resendInSeconds: config.codes.resendCooldownSeconds, delivery: delivery.mode };
  // Demo convenience: with no mail provider configured (and never in production),
  // return the code so the full flow can be shown on localhost.
  if (!delivery.delivered && !config.isProduction) response.devCode = code;
  return response;
}

/** Check a submitted code. Returns the stored row on success, throws a friendly HttpError otherwise. */
async function consumeCode(email, purpose, code) {
  if (!/^\\d{6}$/.test(String(code || ''))) throw new HttpError(400, 'Enter the 6-digit code from your email.');
  const outcome = await withTransaction(async client => {
    const { rows } = await client.query(
      'select * from public.email_codes where email=$1 and purpose=$2 for update',
      [email, purpose]
    );
    const row = rows[0];
    if (!row) return { error: new HttpError(400, 'No active code for this email. Request a new one.') };
    if (new Date(row.expires_at) < new Date()) return { error: new HttpError(400, 'This code has expired. Request a new one.', { expired: true }) };
    if (row.attempts >= config.codes.maxAttempts) return { error: new HttpError(429, 'Too many wrong attempts. Request a new code.', { expired: true }) };
    if (!sameHash(row.code_hash, hashCode(String(code)))) {
      await client.query('update public.email_codes set attempts=attempts+1 where id=$1', [row.id]);
      const left = config.codes.maxAttempts - row.attempts - 1;
      return { error: new HttpError(400, left > 0 ? `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Too many wrong attempts. Request a new code.', { expired: left <= 0 }) };
    }
    // Consume under the same row lock as validation so a code cannot be used
    // by two concurrent verification or password-reset requests.
    await client.query('delete from public.email_codes where id=$1', [row.id]);
    return { row };
  });
  if (outcome.error) throw outcome.error;
  return outcome.row;
}

/** Log the user in: regenerate the session id (prevents fixation) and store userId. */
function startSession(req, userId, remember) {
  return new Promise((resolve, reject) => {
    req.session.regenerate(error => {
      if (error) return reject(error);
      req.session.userId = userId;
      // "Remember me" keeps the cookie for 30 days, otherwise 12 hours.
      req.session.cookie.maxAge = remember ? 30 * 24 * 3600 * 1000 : 12 * 3600 * 1000;
      req.session.save(saveError => (saveError ? reject(saveError) : resolve()));
    });
  });
}

async function recordLogin(userId, req, success) {
  await pool.query('insert into public.login_events(user_id,success,ip,user_agent) values($1,$2,$3,$4)', [
    userId, success, String(req.ip || '').slice(0, 64), String(req.get('user-agent') || '').slice(0, 300)
  ]);
}

/* ---------------------------------- routes --------------------------------- */
router.get('/me', asyncRoute(async (req, res) => {
  const user = req.session.userId ? await loadUser(req.session.userId) : null;
  if (user && user.suspended_at) { req.session.destroy(() => {}); return res.json({ user: null }); }
  if (user && user.role !== 'admin' && config.adminEmails.includes(String(user.email).toLowerCase())) {
    await pool.query("update public.users set role='admin' where id=$1", [user.id]);
    user.role = 'admin';
  }
  res.json({ user: user ? publicUser(user) : null });
}));

/** Lets the sign-up form warn about a taken email before submit. */
router.get('/email-available', authLimiter, asyncRoute(async (req, res) => {
  const email = normaliseEmail(req.query.email);
  if (!EMAIL_RE.test(email)) return res.json({ available: false, reason: 'invalid' });
  const { rowCount } = await pool.query('select 1 from public.users where email=$1', [email]);
  res.json({ available: rowCount === 0 });
}));

// Step 1 of sign-up.
router.post('/register', authLimiter, requireCaptcha, asyncRoute(async (req, res) => {
  const values = assertValid(validateForm(forms.register, req.body));
  const email = normaliseEmail(values.email);
  const { rowCount } = await pool.query('select 1 from public.users where email=$1', [email]);
  if (rowCount) throw new HttpError(409, 'An account with this email already exists. Try logging in.', { fields: { email: 'This email is already registered.' } });

  // The password is hashed now, so the plain password never sits in the database.
  const passwordHash = await bcrypt.hash(values.password, BCRYPT_ROUNDS);
  const payload = { name: values.name, passwordHash, college: values.college, course: values.course, city: values.city || '' };
  res.status(202).json(await issueCode({ email, name: values.name, purpose: 'register', payload }));
}));

// Step 2 of sign-up.
router.post('/verify-email', authLimiter, asyncRoute(async (req, res) => {
  const email = normaliseEmail(req.body.email);
  const row = await consumeCode(email, 'register', req.body.code);
  const p = row.payload;
  const role = config.adminEmails.includes(email) ? 'admin' : 'student';

  const user = await withTransaction(async client => {
    try {
      const { rows } = await client.query(
        `insert into public.users(name,email,password_hash,college,course,city,role,email_verified_at,last_login_at,google_sub)
         values($1,$2,$3,$4,$5,$6,$7,now(),now(),$8) returning ${USER_COLUMNS}`,
        [p.name, email, p.passwordHash, p.college, p.course, p.city, role, p.googleSub || null]
      );
      return rows[0];
    } catch (error) {
      if (error.code === '23505') throw new HttpError(409, 'An account with this email already exists. Try logging in.');
      throw error;
    }
  });

  await startSession(req, user.id, false);
  await recordLogin(user.id, req, true);
  mailer.sendWelcomeEmail(user).catch(error => console.error('Welcome email failed:', error.code || 'provider error'));
  res.status(201).json({ user: publicUser(user) });
}));

router.post('/resend-code', codeLimiter, asyncRoute(async (req, res) => {
  const email = normaliseEmail(req.body.email);
  const purpose = req.body.purpose === 'reset' ? 'reset' : 'register';
  const { rows } = await pool.query('select *, extract(epoch from now()-last_sent_at) as age from public.email_codes where email=$1 and purpose=$2', [email, purpose]);
  const row = rows[0];
  if (!row) throw new HttpError(400, 'Start again: there is no pending request for this email.');
  const wait = Math.ceil(config.codes.resendCooldownSeconds - Number(row.age));
  if (wait > 0) throw new HttpError(429, `Please wait ${wait}s before requesting another code.`, { retryAfter: wait });
  const name = row.payload.name || (await loadUserByEmail(email))?.name || 'there';
  res.json(await issueCode({ email, name, purpose, payload: row.payload }));
}));

async function loadUserByEmail(email) {
  const { rows } = await pool.query('select * from public.users where email=$1', [email]);
  return rows[0] || null;
}

router.post('/login', authLimiter, requireCaptcha, asyncRoute(async (req, res) => {
  const values = assertValid(validateForm(forms.login, req.body));
  const user = await loadUserByEmail(normaliseEmail(values.email));
  const fail = () => new HttpError(401, 'Incorrect email or password.');
  // Hash a dummy value when the user does not exist so response time does not reveal which emails are registered.
  if (!user) { await bcrypt.compare(values.password, DUMMY_HASH); throw fail(); }

  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    const minutes = Math.ceil((new Date(user.locked_until) - Date.now()) / 60000);
    throw new HttpError(423, `Account temporarily locked after too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'} or reset your password.`);
  }

  if (!await bcrypt.compare(values.password, user.password_hash)) {
    const { rows } = await pool.query(
      `update public.users set failed_login_count=failed_login_count+1,
         locked_until=case when failed_login_count+1 >= $2 then now() + make_interval(mins => $3) else locked_until end
       where id=$1 returning failed_login_count`,
      [user.id, config.login.maxFailures, config.login.lockMinutes]
    );
    await recordLogin(user.id, req, false);
    const left = config.login.maxFailures - rows[0].failed_login_count;
    if (left <= 0) {
      mailer.sendSecurityAlert(user, 'Your account was locked after repeated failed logins').catch(() => {});
      throw new HttpError(423, `Too many failed attempts. Your account is locked for ${config.login.lockMinutes} minutes.`);
    }
    throw new HttpError(401, `Incorrect email or password. ${left} attempt${left === 1 ? '' : 's'} left before a temporary lock.`);
  }

  if (user.suspended_at) throw new HttpError(403, 'This account has been suspended. Contact savant8wd@gmail.com if you think this is a mistake.');
  const { rows } = await pool.query(`update public.users set failed_login_count=0,locked_until=null,last_login_at=now() where id=$1 returning ${USER_COLUMNS}`, [user.id]);
  await startSession(req, user.id, req.body.remember === true);
  await recordLogin(user.id, req, true);
  res.json({ user: publicUser(rows[0]), previousLoginAt: user.last_login_at });
}));

router.post('/forgot-password', codeLimiter, requireCaptcha, asyncRoute(async (req, res) => {
  const email = normaliseEmail(req.body.email);
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address.', { fields: { email: 'Enter a valid email address.' } });
  const user = await loadUserByEmail(email);
  // Same response whether or not the account exists, so emails cannot be enumerated.
  if (!user) return res.status(202).json({ email, expiresInSeconds: config.codes.ttlMinutes * 60, resendInSeconds: config.codes.resendCooldownSeconds });
  res.status(202).json(await issueCode({ email, name: user.name, purpose: 'reset', payload: { userId: user.id } }));
}));

router.post('/reset-password', authLimiter, asyncRoute(async (req, res) => {
  const email = normaliseEmail(req.body.email);
  const values = assertValid(validateForm(forms.resetPassword, req.body));
  const row = await consumeCode(email, 'reset', req.body.code);
  const passwordHash = await bcrypt.hash(values.password, BCRYPT_ROUNDS);
  const user = await withTransaction(async client => {
    const { rows } = await client.query('update public.users set password_hash=$1,failed_login_count=0,locked_until=null,updated_at=now() where email=$2 returning *', [passwordHash, email]);
    if (!rows[0]) throw new HttpError(400, 'Account not found.');
    // Sign out every existing session for this account.
    await client.query("delete from public.session where sess->>'userId'=$1", [rows[0].id]);
    return rows[0];
  });
  mailer.sendSecurityAlert(user, 'Your password was reset').catch(() => {});
  res.json({ ok: true });
}));

router.post('/logout', (req, res) => req.session.destroy(error => {
  if (error) return res.status(500).json({ error: 'Could not log out.' });
  res.clearCookie('connect.sid');
  res.json({ ok: true });
}));

module.exports = router;
