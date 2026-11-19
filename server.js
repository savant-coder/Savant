require('dotenv').config();
console.log("Environment:", process.env.NODE_ENV);
console.log("Port:", process.env.PORT);
console.log("Database configured:", !!process.env.DATABASE_URL);
console.log("Supabase configured:", !!process.env.SUPABASE_URL);
console.log("CAPTCHA configured:", !!process.env.RECAPTCHA_SECRET_KEY);

const path = require('node:path');
const bcrypt = require('bcryptjs');
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const { Pool } = require('pg');
const nodemailer = require('nodemailer');
const crypto = require('node:crypto');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const publicDir = path.join(__dirname, 'public');
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const otpIpWindows = new Map();
let emailTransporter;
function otpSecret() {
  const secret = process.env.OTP_HASH_SECRET || process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error('OTP_HASH_SECRET must be at least 32 characters.');
  return secret;
}
function hashOtp(email, otp) {
  return crypto.createHmac('sha256', otpSecret()).update(`${email.toLowerCase()}:${otp}`).digest('hex');
}
function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''), 'hex'), b = Buffer.from(String(right || ''), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function transporter() {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_APP_PASSWORD) return null;
  if (!emailTransporter) emailTransporter = nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_APP_PASSWORD }
  });
  return emailTransporter;
}
function otpRateLimit(req, res, next) {
  const now = Date.now(), key = crypto.createHash('sha256').update(String(req.ip || 'unknown')).digest('hex');
  let entry = otpIpWindows.get(key);
  if (!entry || now - entry.startedAt >= 60 * 60 * 1000) entry = { startedAt: now, count: 0 };
  entry.count += 1; otpIpWindows.set(key, entry);
  if (entry.count > 10) return res.status(429).json({ error: 'Too many verification requests. Please try again later.' });
  if (otpIpWindows.size > 10000) for (const [k, v] of otpIpWindows) if (now - v.startedAt > 60 * 60 * 1000) otpIpWindows.delete(k);
  next();
}
async function sendVerificationEmail(email, otp) {
  const transport = transporter();
  if (!transport) throw new Error('Email service is not configured.');
  const code = otp.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  try { await transport.sendMail({
    from: `Savant <${process.env.EMAIL_USER}>`, to: email,
    subject: 'Verify your Savant email',
    text: `Your Savant verification code is ${otp}. It expires in 10 minutes. If you did not request this, you can ignore this email.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#172033"><h1 style="color:#3157d5">Verify your Savant email</h1><p>Use this code to finish creating your Savant account:</p><p style="font-size:32px;font-weight:700;letter-spacing:8px;background:#f3f5fb;padding:18px;text-align:center;border-radius:10px">${code}</p><p>This code expires in 10 minutes. If you did not request it, ignore this email.</p><p style="color:#667085">Savant</p></div>`
  }); } catch { throw new Error('Verification email could not be delivered.'); }
}

// Google's published reCAPTCHA v2 test keys always pass verification. Restrict
// their fallback to localhost so a production deployment cannot silently lose bot protection.
const recaptchaTestKeys = {
  siteKey: '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI',
  secretKey: '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe'
};

function recaptchaKeys(hostname) {
  const envSiteKey = (process.env.RECAPTCHA_SITE_KEY || '').trim();
  const envSecretKey = (process.env.RECAPTCHA_SECRET_KEY || '').trim();
  if (envSiteKey && envSecretKey) {
    return { siteKey: envSiteKey, secretKey: envSecretKey };
  }
  const localHost = ['localhost', '127.0.0.1', '::1'].includes(String(hostname || '').replace(/^\[|\]$/g, ''));
  return localHost && !envSiteKey && !envSecretKey ? recaptchaTestKeys : { siteKey: '', secretKey: '' };
}

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required. Copy .env.example to .env and configure Supabase.');
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters.');
if (!process.env.OTP_HASH_SECRET || process.env.OTP_HASH_SECRET.length < 32) throw new Error('OTP_HASH_SECRET must be at least 32 characters.');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isProduction || process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 10,
  idleTimeoutMillis: 30000
});

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(session({
  store: new PgSession({ pool, tableName: 'session', createTableIfMissing: false }),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProduction, maxAge: 1000 * 60 * 60 * 24 * 7 }
}));

const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const clean = value => typeof value === 'string' ? value.trim() : value;
const emailOk = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value || '');
const positive = value => Number.isFinite(Number(value)) && Number(value) > 0;
const required = (body, fields) => fields.filter(field => !clean(body[field]));
const publicUser = user => ({ id: user.id, name: user.name, email: user.email, role: user.role, college: user.college, course: user.course, city: user.city, bio: user.bio, skills: user.skills });

async function currentUser(req) {
  if (!req.session.userId) return null;
  const { rows } = await pool.query('select id,name,email,role,college,course,city,bio,skills,email_verified as "emailVerified" from public.users where id=$1', [req.session.userId]);
  return rows[0] || null;
}
async function requireAuth(req, res, next) {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: 'Please log in to continue.' });
  if (!user.emailVerified) {
    req.session.destroy(() => {});
    return res.status(403).json({ error: 'Please verify your email before continuing.' });
  }
  req.user = user;
  next();
}
function validate(body, fields) {
  const missing = required(body, fields);
  return missing.length ? `Please fill: ${missing.join(', ')}.` : '';
}
function requireSameOrigin(req, res, next) {
  const source = req.get('origin') || req.get('referer');
  if (!source) return res.status(403).json({ error: 'Account deletion must be requested from this website.' });
  try {
    const sourceOrigin = new URL(source).origin;
    const requestOrigin = new URL(`${req.protocol}://${req.get('host')}`).origin;
    if (sourceOrigin !== requestOrigin || (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin')) {
      return res.status(403).json({ error: 'Account deletion must be requested from this website.' });
    }
  } catch {
    return res.status(403).json({ error: 'Account deletion must be requested from this website.' });
  }
  next();
}
async function verifyRecaptcha(token, remoteip, hostname) {
  if (!token) return false;
  const { secretKey } = recaptchaKeys(hostname);
  if (!secretKey) return false;
  try {
    const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: secretKey, response: token, ...(remoteip ? { remoteip } : {}) }),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) return false;
    const result = await response.json();
    return result.success === true;
  } catch (error) {
    console.error('reCAPTCHA verification request failed:', error.message);
    return false;
  }
}

const definitions = {
  gigs: { table: 'gigs', fields: ['title', 'category', 'budget', 'location', 'description'], numeric: ['budget'] },
  products: { table: 'products', fields: ['title', 'category', 'price', 'city', 'condition', 'description'], numeric: ['price'] },
  tutors: { table: 'tutors', fields: ['name', 'subject', 'level', 'rate', 'mode', 'availability'], numeric: ['rate'] },
  opportunities: { table: 'opportunities', fields: ['title', 'organization', 'type', 'location', 'stipend', 'deadline', 'description'], numeric: ['stipend'] },
  competitions: { table: 'competitions', fields: ['title', 'organizer', 'category', 'prize', 'deadline', 'mode', 'description'], numeric: ['prize'] },
  posts: { table: 'posts', fields: ['title', 'community', 'body'], numeric: [] },
  startups: { table: 'startups', fields: ['name', 'founder', 'category', 'stage', 'description', 'lookingFor'], numeric: [] },
  transactions: { table: 'transactions', fields: ['type', 'category', 'amount', 'date'], numeric: ['amount'] }
};
function validateCollection(kind, body) {
  const definition = definitions[kind];
  const basic = validate(body, definition.fields);
  if (basic) return basic;
  if (definition.numeric.some(key => !positive(body[key]))) return 'Amounts must be positive numbers.';
  if (kind === 'transactions' && !['income', 'expense'].includes(body.type)) return 'Transaction type is invalid.';
  if ((kind === 'opportunities' || kind === 'competitions') && Number.isNaN(Date.parse(body.deadline))) return 'Choose a valid deadline.';
  return '';
}
function mapBody(kind, body) {
  const mapped = { ...body };
  if (kind === 'startups') mapped.looking_for = mapped.lookingFor;
  if (kind === 'transactions') mapped.note = clean(mapped.note) || '';
  return mapped;
}
async function readCollection(kind, user) {
  const select = {
    gigs: `select g.*,u.name as owner from public.gigs g join public.users u on u.id=g.owner_id order by g.created_at desc`,
    products: `select p.*,u.name as owner from public.products p join public.users u on u.id=p.owner_id order by p.created_at desc`,
    tutors: `select * from public.tutors order by created_at desc`,
    opportunities: `select o.*,u.name as owner from public.opportunities o join public.users u on u.id=o.owner_id where o.status='Approved' or o.owner_id=$1 order by o.deadline asc`,
    competitions: `select c.*,u.name as owner from public.competitions c join public.users u on u.id=c.owner_id where c.status='Approved' or c.owner_id=$1 order by c.deadline asc`,
    posts: `select p.*,u.name as author,to_char(p.created_at,'Mon DD, YYYY') as "createdAt" from public.posts p join public.users u on u.id=p.owner_id order by p.created_at desc`,
    startups: `select * from public.startups order by created_at desc`,
    transactions: `select * from public.transactions where owner_id=$1 order by date desc,created_at desc`
  }[kind];
  const params = ['opportunities', 'competitions', 'transactions'].includes(kind) ? [user.id] : [];
  const { rows } = await pool.query(select, params);
  return rows;
}
async function insertCollection(kind, body, user) {
  const m = mapBody(kind, body), table = definitions[kind].table;
  if (kind === 'gigs') return pool.query(`insert into ${table}(owner_id,title,category,budget,location,description) values($1,$2,$3,$4,$5,$6) returning *`, [user.id, m.title, m.category, m.budget, m.location, m.description]);
  if (kind === 'products') return pool.query(`insert into ${table}(owner_id,title,category,price,city,condition,description) values($1,$2,$3,$4,$5,$6,$7) returning *`, [user.id, m.title, m.category, m.price, m.city, m.condition, m.description]);
  if (kind === 'tutors') return pool.query(`insert into ${table}(owner_id,name,subject,level,rate,mode,availability) values($1,$2,$3,$4,$5,$6,$7) returning *`, [user.id, m.name, m.subject, m.level, m.rate, m.mode, m.availability]);
  if (kind === 'opportunities') return pool.query(`insert into ${table}(owner_id,title,organization,type,location,stipend,deadline,description) values($1,$2,$3,$4,$5,$6,$7,$8) returning *`, [user.id, m.title, m.organization, m.type, m.location, m.stipend, m.deadline, m.description]);
  if (kind === 'competitions') return pool.query(`insert into ${table}(owner_id,title,organizer,category,prize,deadline,mode,description) values($1,$2,$3,$4,$5,$6,$7,$8) returning *`, [user.id, m.title, m.organizer, m.category, m.prize, m.deadline, m.mode, m.description]);
  if (kind === 'posts') return pool.query(`insert into ${table}(owner_id,title,community,body) values($1,$2,$3,$4) returning *`, [user.id, m.title, m.community, m.body]);
  if (kind === 'startups') return pool.query(`insert into ${table}(owner_id,name,founder,category,stage,description,looking_for) values($1,$2,$3,$4,$5,$6,$7) returning *`, [user.id, m.name, m.founder, m.category, m.stage, m.description, m.looking_for]);
  return pool.query(`insert into ${table}(owner_id,type,category,amount,note,date) values($1,$2,$3,$4,$5,$6) returning *`, [user.id, m.type, m.category, m.amount, m.note, m.date]);
}
async function owns(kind, id, user) {
  const table = definitions[kind].table;
  const { rows } = await pool.query(`select owner_id from public.${table} where id=$1`, [id]);
  return rows[0] && (rows[0].owner_id === user.id || (user.role === 'admin' && ['opportunities', 'competitions', 'posts'].includes(kind)));
}

app.get('/api/config', (req, res) => {
  const { siteKey, secretKey } = recaptchaKeys(req.hostname);
  res.json({ recaptchaSiteKey: siteKey, recaptchaConfigured: Boolean(siteKey && secretKey) });
});
app.get('/api/auth/me', asyncRoute(async (req, res) => {
  const user = await currentUser(req);
  if (user && !user.emailVerified) {
    await new Promise(resolve => req.session.destroy(() => resolve()));
    res.clearCookie('connect.sid');
    return res.json({ user: null });
  }
  res.json({ user: user ? publicUser(user) : null });
}));
async function issueOtpForUser(userId, email, client, enforceCooldown = true) {
  const { rows } = await client.query('select id,email,email_verified,email_otp_last_sent_at from public.users where id=$1 for update', [userId]);
  const user = rows[0];
  if (!user || user.email_verified) return { send: false, throttled: false };
  if (enforceCooldown && user.email_otp_last_sent_at && Date.now() - new Date(user.email_otp_last_sent_at).getTime() < OTP_COOLDOWN_MS) return { send: false, throttled: true };
  const otp = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await client.query('update public.users set email_otp_hash=$1,email_otp_expires_at=now()+interval \'10 minutes\',email_otp_attempts=0,email_otp_last_sent_at=now() where id=$2', [hashOtp(email, otp), userId]);
  return { send: true, otp };
}
app.post('/api/auth/register', requireSameOrigin, otpRateLimit, asyncRoute(async (req, res) => {
  const body = req.body, basic = validate(body, ['name', 'email', 'password', 'college', 'course']);
  if (basic) return res.status(400).json({ error: basic });
  if (!emailOk(body.email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (String(body.password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  if (!await verifyRecaptcha(body.captchaToken, req.ip, req.hostname)) return res.status(400).json({ error: 'reCAPTCHA verification failed.' });
  if (!transporter()) return res.status(503).json({ error: 'Email verification is temporarily unavailable. Please try again later.' });
  let client, user, issuance;
  const email = clean(body.email).toLowerCase();
  const passwordHash = await bcrypt.hash(body.password, 12);
  try {
    client = await pool.connect(); await client.query('begin');
    const inserted = await client.query(
      'insert into public.users(name,email,password_hash,college,course,city,email_verified) values($1,$2,$3,$4,$5,$6,false) on conflict(email) do nothing returning id,email',
      [clean(body.name), email, passwordHash, clean(body.college), clean(body.course), clean(body.city) || '']
    );
    user = inserted.rows[0];
    if (!user) {
      const existing = await client.query('select id,email,email_verified from public.users where email=$1 for update', [email]);
      user = existing.rows[0];
      if (!user || user.email_verified) { await client.query('commit'); return res.status(202).json({ message: 'If this address can be registered, a verification email will be sent.' }); }
    }
    issuance = await issueOtpForUser(user.id, email, client);
    await client.query('commit');
    if (issuance.send) await sendVerificationEmail(email, issuance.otp);
    res.status(202).json({ message: 'If this address can be registered, a verification email will be sent.', email: issuance.send || issuance.throttled ? email : undefined, resendAfterSeconds: issuance.throttled ? 60 : undefined });
  } catch (error) {
    if (client) await client.query('rollback').catch(() => {});
    if (error.code === '23505') return res.status(202).json({ message: 'If this address can be registered, a verification email will be sent.' });
    throw error;
  } finally { client?.release(); }
}));
app.post('/api/auth/verify-email', requireSameOrigin, otpRateLimit, asyncRoute(async (req, res) => {
  const email = clean(req.body.email || '').toLowerCase(), otp = clean(req.body.otp || '');
  if (!emailOk(email) || !/^\d{6}$/.test(otp)) return res.status(400).json({ error: 'Enter the six-digit code sent to your email.' });
  let client;
  try {
    client = await pool.connect(); await client.query('begin');
    const { rows } = await client.query('select * from public.users where email=$1 for update', [email]);
    const user = rows[0];
    if (!user || user.email_verified || !user.email_otp_hash || !user.email_otp_expires_at || new Date(user.email_otp_expires_at) <= new Date() || user.email_otp_attempts >= OTP_MAX_ATTEMPTS) {
      await client.query('commit'); return res.status(400).json({ error: 'This code is invalid or expired. Request a new code and try again.' });
    }
    const matches = safeEqual(user.email_otp_hash, hashOtp(email, otp));
    if (!matches) {
      const attempts = user.email_otp_attempts + 1;
      await client.query('update public.users set email_otp_attempts=$1,email_otp_hash=case when $1 >= $2 then null else email_otp_hash end,email_otp_expires_at=case when $1 >= $2 then null else email_otp_expires_at end where id=$3', [attempts, OTP_MAX_ATTEMPTS, user.id]);
      await client.query('commit'); return res.status(400).json({ error: attempts >= OTP_MAX_ATTEMPTS ? 'Too many incorrect attempts. Request a new code.' : 'The code is incorrect. Please try again.' });
    }
    await client.query('update public.users set email_verified=true,email_otp_hash=null,email_otp_expires_at=null,email_otp_attempts=0,email_otp_last_sent_at=null where id=$1', [user.id]);
    await client.query('commit');
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.userId = user.id;
    res.json({ user: publicUser(user) });
  } catch (error) {
    if (client) await client.query('rollback').catch(() => {});
    throw error;
  } finally { client?.release(); }
}));
app.post('/api/auth/resend-otp', requireSameOrigin, otpRateLimit, asyncRoute(async (req, res) => {
  const email = clean(req.body.email || '').toLowerCase();
  if (!emailOk(email)) return res.status(202).json({ message: 'If this address has a pending verification, a new code will be sent.' });
  let client, issuance;
  try {
    client = await pool.connect(); await client.query('begin');
    const { rows } = await client.query('select id,email,email_verified from public.users where email=$1 for update', [email]);
    if (!rows[0] || rows[0].email_verified) { await client.query('commit'); return res.status(202).json({ message: 'If this address has a pending verification, a new code will be sent.' }); }
    issuance = await issueOtpForUser(rows[0].id, email, client);
    await client.query('commit');
    if (issuance.send) await sendVerificationEmail(email, issuance.otp);
    res.status(202).json({ message: 'If this address has a pending verification, a new code will be sent.', resendAfterSeconds: issuance.throttled ? 60 : 60 });
  } catch (error) {
    if (client) await client.query('rollback').catch(() => {});
    throw error;
  } finally { client?.release(); }
}));
app.post('/api/auth/login', requireSameOrigin, asyncRoute(async (req, res) => {
  const body = req.body, basic = validate(body, ['email', 'password', 'captchaToken']);
  if (basic) return res.status(400).json({ error: basic });
  if (!await verifyRecaptcha(body.captchaToken, req.ip, req.hostname)) return res.status(400).json({ error: 'reCAPTCHA verification failed.' });
  const { rows } = await pool.query('select * from public.users where email=lower($1)', [clean(body.email)]);
  const user = rows[0];
  if (!user || !await bcrypt.compare(body.password, user.password_hash)) return res.status(401).json({ error: 'Incorrect email or password.' });
  if (!user.email_verified) return res.status(403).json({ error: 'Please verify your email before logging in.' });
  req.session.userId = user.id;
  res.json({ user: publicUser(user) });
}));
app.post('/api/auth/logout', (req, res) => req.session.destroy(error => {
  if (error) return res.status(500).json({ error: 'Could not log out.' });
  res.clearCookie('connect.sid');
  res.json({ ok: true });
}));

app.use('/api', requireAuth);
app.delete('/api/account', requireSameOrigin, asyncRoute(async (req, res) => {
  const body = req.body || {};
  if (typeof body.password !== 'string' || !body.password) {
    return res.status(400).json({ error: 'Enter your current password to confirm account deletion.' });
  }
  if (body.confirmation !== 'DELETE') {
    return res.status(400).json({ error: 'Type DELETE exactly to confirm account deletion.' });
  }

  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query('BEGIN');
    transactionOpen = true;
    const { rows: userRows } = await client.query('select password_hash from public.users where id=$1 for update', [req.user.id]);
    if (!userRows[0] || !await bcrypt.compare(body.password, userRows[0].password_hash)) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return res.status(401).json({ error: 'The password you entered is incorrect.' });
    }

    const { rows: ownedContent } = await client.query(
      `select id from public.gigs where owner_id=$1
       union select id from public.products where owner_id=$1
       union select id from public.tutors where owner_id=$1
       union select id from public.opportunities where owner_id=$1
       union select id from public.competitions where owner_id=$1
       union select id from public.posts where owner_id=$1
       union select id from public.startups where owner_id=$1`,
      [req.user.id]
    );
    const contentIds = ownedContent.map(row => row.id);
    // Preserve other users' requests while severing references to this account's deleted listings.
    if (contentIds.length) {
      for (const table of ['proposals', 'enquiries', 'tutoring_requests']) {
        await client.query(
          `update public.${table} set target_id=gen_random_uuid() where user_id<>$2 and target_id=any($1::uuid[])`,
          [contentIds, req.user.id]
        );
      }
    }
    // Sessions are not foreign-keyed to users, so remove every session explicitly.
    await client.query("delete from public.session where sess->>'userId'=$1", [req.user.id]);
    const { rowCount } = await client.query('delete from public.users where id=$1', [req.user.id]);
    if (rowCount !== 1) throw new Error('The authenticated account could not be found.');
    await client.query('COMMIT');
    transactionOpen = false;
  } catch (error) {
    if (transactionOpen) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Account deletion rollback failed:', rollbackError.message);
      }
    }
    if (error.code === '23503') {
      return res.status(409).json({ error: 'Account deletion could not be completed because a linked database record blocks it. No changes were made.' });
    }
    throw error;
  } finally {
    client.release();
  }

  // Database sessions were removed in the transaction; prevent express-session from saving this one.
  req.session = null;
  res.clearCookie('connect.sid', { httpOnly: true, sameSite: 'lax', secure: isProduction });
  res.json({ ok: true, message: 'Your account has been permanently deleted.' });
}));

app.get('/api/summary', asyncRoute(async (req, res) => {
  const kinds = ['gigs', 'products', 'tutors', 'transactions', 'opportunities', 'competitions', 'posts', 'startups'];
  const queries = await Promise.all(kinds.map(k => pool.query(`select count(*)::int as count from public.${definitions[k].table}${k === 'transactions' ? ' where owner_id=$1' : ''}`, k === 'transactions' ? [req.user.id] : [])));
  const counts = {};
  kinds.forEach((k, i) => counts[k] = queries[i].rows[0].count);
  res.json({ counts, user: publicUser(req.user) });
}));
app.get('/api/profile', asyncRoute(async (req, res) => res.json({ user: publicUser(req.user) })));
app.put('/api/profile', asyncRoute(async (req, res) => {
  const body = req.body, basic = validate(body, ['name', 'college', 'course']);
  if (basic) return res.status(400).json({ error: basic });
  const { rows } = await pool.query('update public.users set name=$1,college=$2,course=$3,city=$4,bio=$5,skills=$6,updated_at=now() where id=$7 returning id,name,email,role,college,course,city,bio,skills', [clean(body.name), clean(body.college), clean(body.course), clean(body.city) || '', clean(body.bio) || '', clean(body.skills) || '', req.user.id]);
  res.json({ user: rows[0] });
}));
app.get('/api/profile-versions', asyncRoute(async (req, res) => {
  const { rows } = await pool.query('select id,title,content,created_at as "createdAt" from public.profile_versions where user_id=$1 order by created_at desc', [req.user.id]);
  res.json({ items: rows });
}));
app.post('/api/profile-versions', asyncRoute(async (req, res) => {
  const basic = validate(req.body, ['title', 'content']);
  if (basic) return res.status(400).json({ error: basic });
  const { rows } = await pool.query('insert into public.profile_versions(user_id,title,content) values($1,$2,$3) returning id,title,content,created_at as "createdAt"', [req.user.id, clean(req.body.title), clean(req.body.content)]);
  res.status(201).json({ item: rows[0] });
}));

for (const [kind, definition] of Object.entries(definitions)) {
  app.get(`/api/${kind}`, asyncRoute(async (req, res) => res.json({ items: await readCollection(kind, req.user) })));
  app.post(`/api/${kind}`, asyncRoute(async (req, res) => {
    const error = validateCollection(kind, req.body);
    if (error) return res.status(400).json({ error });
    const { rows } = await insertCollection(kind, req.body, req.user);
    res.status(201).json({ item: rows[0] });
  }));
  app.put(`/api/${kind}/:id`, asyncRoute(async (req, res) => {
    if (!await owns(kind, req.params.id, req.user)) return res.status(403).json({ error: 'You do not have permission to edit this record.' });
    const error = validateCollection(kind, req.body);
    if (error) return res.status(400).json({ error });
    const m = mapBody(kind, req.body);
    const allowed = definition.fields.map(f => f === 'lookingFor' ? 'looking_for' : f);
    const values = allowed.map(key => m[key]);
    const assignments = allowed.map((key, index) => `${key}=$${index + 1}`).join(',');
    values.push(req.params.id);
    const { rows } = await pool.query(`update public.${definition.table} set ${assignments},updated_at=now() where id=$${values.length} returning *`, values);
    res.json({ item: rows[0] });
  }));
  app.delete(`/api/${kind}/:id`, asyncRoute(async (req, res) => {
    if (!await owns(kind, req.params.id, req.user)) return res.status(403).json({ error: 'You do not have permission to delete this record.' });
    await pool.query(`delete from public.${definition.table} where id=$1`, [req.params.id]);
    res.json({ ok: true });
  }));
}
app.post('/api/actions', asyncRoute(async (req, res) => {
  const body = req.body, basic = validate(body, ['type', 'targetId', 'message', 'detail']);
  if (basic) return res.status(400).json({ error: basic });
  const table = { proposal: 'proposals', enquiry: 'enquiries', request: 'tutoring_requests' }[body.type];
  if (!table) return res.status(400).json({ error: 'Action type is invalid.' });
  const { rows } = await pool.query(`insert into public.${table}(user_id,target_id,message,detail) values($1,$2,$3,$4) returning *`, [req.user.id, body.targetId, clean(body.message), clean(body.detail)]);
  res.status(201).json({ item: rows[0] });
}));

app.use(express.static(publicDir));
app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: 'Unexpected server error.' });
});
if (require.main === module) {
  app.listen(PORT, () => console.log(`Savant server listening on port ${PORT}`));
  if (process.env.EMAIL_USER && process.env.EMAIL_APP_PASSWORD) {
    transporter().verify().then(() => console.log('Gmail SMTP connection verified.')).catch(error => console.error('Gmail SMTP connection check failed:', error.code || 'connection error'));
  } else console.warn('Gmail SMTP is not configured; email verification cannot send email.');
}

module.exports = { app, pool };
