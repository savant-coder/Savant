/**
 * Google OAuth 2.0 server-side authorization-code flow.
 * OAuth state, nonce and PKCE verifier are bound to the PostgreSQL-backed session.
 */
const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { OAuth2Client } = require('google-auth-library');
const config = require('../config');
const { pool, withTransaction } = require('../db');
const mailer = require('../mailer');
const { HttpError, asyncRoute, requireCaptcha, requireSameOrigin, publicUser, loadUser, USER_COLUMNS, rateLimit } = require('../middleware');

const router = express.Router();
const oauthLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });
const oauthClient = () => {
  if (!config.google.clientId || !config.google.clientSecret || !config.google.redirectUri) {
    throw new HttpError(503, 'Google sign-in is not configured on this server.');
  }
  return new OAuth2Client(config.google.clientId, config.google.clientSecret, config.google.redirectUri);
};
const rand = n => crypto.randomBytes(n).toString('base64url');
const hashCode = code => crypto.createHash('sha256').update(`${config.sessionSecret}:${code}`).digest('hex');
const same = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const localPath = '/';

function saveSession(req) {
  return new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
}
function startSession(req, userId) {
  return new Promise((resolve, reject) => req.session.regenerate(error => {
    if (error) return reject(error);
    req.session.userId = userId;
    req.session.cookie.maxAge = 12 * 60 * 60 * 1000;
    req.session.save(saveError => saveError ? reject(saveError) : resolve());
  }));
}
async function recordLogin(userId, req) {
  await pool.query('insert into public.login_events(user_id,success,ip,user_agent) values($1,true,$2,$3)', [
    userId, String(req.ip || '').slice(0, 64), String(req.get('user-agent') || '').slice(0, 300)
  ]);
}
function authoritativeGoogleEmail(email, hostedDomain) {
  const domain = String(email).split('@')[1]?.toLowerCase();
  return domain === 'gmail.com' || Boolean(hostedDomain && domain === String(hostedDomain).toLowerCase());
}
async function issueGoogleEmailCode(email, profile) {
  if (config.isProduction && mailer.mailMode() === 'console') throw new HttpError(503, 'Email delivery is not configured. Please try again later.');
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const codeHash = hashCode(code);
  await pool.query(
    `insert into public.email_codes(email,purpose,code_hash,payload,attempts,expires_at,last_sent_at)
     values($1,'register',$2,$3,0,now()+interval '10 minutes',now())
     on conflict(email,purpose) do update set code_hash=excluded.code_hash,payload=excluded.payload,attempts=0,expires_at=excluded.expires_at,last_sent_at=now()`,
    [email, codeHash, JSON.stringify({ name: profile.name, passwordHash: profile.passwordHash, college: '', course: '', city: '', googleSub: profile.googleSub })]
  );
  try {
    const delivery = await mailer.sendVerificationCode(email, profile.name, code);
    return { email, expiresInSeconds: 600, resendInSeconds: 60, delivery: delivery.mode, ...(delivery.delivered || config.isProduction ? {} : { devCode: code }) };
  } catch (error) {
    console.error('Google signup verification email failed:', error.code || 'provider error');
    throw new HttpError(502, 'We could not send a verification email right now. Please try again.');
  }
}
async function verifiedClaims(client, req, stateData, code) {
  const { tokens } = await client.getToken({ code, codeVerifier: stateData.codeVerifier });
  if (!tokens.id_token) throw new HttpError(401, 'Google did not return a valid identity token.');
  const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: config.google.clientId });
  const claims = ticket.getPayload();
  const now = Math.floor(Date.now() / 1000);
  if (!claims || claims.aud !== config.google.clientId ||
      !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) ||
      !Number.isFinite(claims.exp) || claims.exp <= now ||
      !same(claims.nonce, stateData.nonce) || typeof claims.email_verified !== 'boolean' ||
      typeof claims.sub !== 'string' || typeof claims.email !== 'string') {
    throw new HttpError(401, 'Google could not verify this sign-in. Please try again.');
  }
  return claims;
}

router.get('/verification', asyncRoute(async (req, res) => {
  const pending = req.session.googlePendingVerification;
  if (!pending) throw new HttpError(404, 'No Google verification is waiting in this session.');
  res.json(pending);
}));

router.post('/start', oauthLimiter, requireSameOrigin, requireCaptcha, asyncRoute(async (req, res) => {
  const intent = req.body.intent === 'register' ? 'register' : 'login';
  const client = oauthClient();
  const state = rand(32); const nonce = rand(32);
  const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
  req.session.googleOAuth = { state, nonce, codeVerifier, intent, mode: 'login', createdAt: Date.now() };
  await saveSession(req);
  const url = client.generateAuthUrl({
    access_type: 'online', response_type: 'code', scope: ['openid', 'email', 'profile'],
    state, nonce, code_challenge: codeChallenge, code_challenge_method: 'S256', prompt: 'select_account'
  });
  res.json({ url });
}));

router.get('/callback', oauthLimiter, asyncRoute(async (req, res) => {
  const pending = req.session.googleOAuth;
  delete req.session.googleOAuth;
  await saveSession(req); // one-use state, even if token exchange fails
  if (!pending || Date.now() - pending.createdAt > 10 * 60 * 1000 || !same(req.query.state, pending.state) || !req.query.code) {
    return res.redirect('/?authError=google_state');
  }
  let claims;
  try { claims = await verifiedClaims(oauthClient(), req, pending, String(req.query.code)); }
  catch (error) {
    console.warn('Google OAuth verification rejected:', error.status || 'verification error');
    return res.redirect('/?authError=google_invalid');
  }
  const email = claims.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.redirect('/?authError=google_invalid');

  if (pending.mode === 'link') {
    if (!req.session.userId || req.session.userId !== pending.userId) return res.redirect('/?authError=google_link');
    try {
      await withTransaction(async client => {
        const { rows } = await client.query('select id,google_sub from public.users where id=$1 for update', [pending.userId]);
        if (!rows[0]) throw new HttpError(401, 'Please sign in again.');
        if (rows[0].google_sub && rows[0].google_sub !== claims.sub) throw new HttpError(409, 'A different Google account is already linked.');
        const taken = await client.query('select id from public.users where google_sub=$1 and id<>$2', [claims.sub, pending.userId]);
        if (taken.rowCount) throw new HttpError(409, 'That Google account is already linked to another Savant account.');
        await client.query('update public.users set google_sub=$1,updated_at=now() where id=$2 and (google_sub is null or google_sub=$1)', [claims.sub, pending.userId]);
      });
      return res.redirect('/?google=linked');
    } catch (error) {
      console.warn('Google account link rejected:', error.status || error.code || 'database error');
      return res.redirect('/?authError=google_link');
    }
  }

  const existing = await pool.query(`select ${USER_COLUMNS} from public.users where email=$1 or google_sub=$2`, [email, claims.sub]);
  const byGoogle = existing.rows.find(row => row.google_sub === claims.sub);
  if (byGoogle) {
    await startSession(req, byGoogle.id); await recordLogin(byGoogle.id, req);
    return res.redirect(localPath);
  }
  // Matching an email is never enough to attach a provider to an existing account.
  if (existing.rows.some(row => row.email === email)) return res.redirect('/?authError=google_existing');

  const profile = { name: String(claims.name || email.split('@')[0]).slice(0, 120), googleSub: claims.sub };
  const passwordHash = await bcrypt.hash(rand(48), 12);
  const authoritative = claims.email_verified === true && authoritativeGoogleEmail(email, claims.hd);
  if (!authoritative) {
    const verification = await issueGoogleEmailCode(email, { ...profile, passwordHash });
    req.session.googlePendingVerification = verification;
    await saveSession(req);
    return res.redirect('/?googleVerify=1');
  }
  try {
    const user = await withTransaction(async client => {
      const { rows } = await client.query(
        `insert into public.users(name,email,password_hash,role,email_verified_at,last_login_at,google_sub)
         values($1,$2,$3,$4,now(),now(),$5) returning ${USER_COLUMNS}`,
        [profile.name, email, passwordHash, config.adminEmails.includes(email) ? 'admin' : 'student', claims.sub]
      );
      return rows[0];
    });
    await startSession(req, user.id); await recordLogin(user.id, req);
    return res.redirect(localPath);
  } catch (error) {
    if (error.code === '23505') {
      const { rows } = await pool.query(`select ${USER_COLUMNS} from public.users where google_sub=$1`, [claims.sub]);
      if (rows[0]) { await startSession(req, rows[0].id); await recordLogin(rows[0].id, req); return res.redirect(localPath); }
      return res.redirect('/?authError=google_existing');
    }
    throw error;
  }
}));

module.exports = router;
