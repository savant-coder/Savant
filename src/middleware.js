/**
 * Express middleware and small helpers shared by every route file:
 * security headers, CSRF origin checks, rate limiting, reCAPTCHA
 * verification, authentication and consistent error responses.
 */
const config = require('./config');
const { pool } = require('./db');

/** Error type whose status code and message are safe to show the user. */
class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/** Wrap an async handler so rejected promises reach the error middleware. */
const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

/** Throw a 400 with per-field messages if validation failed. */
function assertValid(result) {
  if (!result.ok) {
    const first = Object.values(result.errors)[0];
    throw new HttpError(400, first, { fields: result.errors });
  }
  return result.values;
}

/* ----------------------------- Security headers ----------------------------- */
function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/ https://checkout.razorpay.com",
      "frame-src https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/ https://api.razorpay.com https://checkout.razorpay.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https://*.razorpay.com",
      "connect-src 'self' https://*.razorpay.com",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'"
    ].join('; ')
  });
  if (config.isProduction) res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
}

/** Prevent browsers and intermediary caches from retaining private account data. */
function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

/* ------------------------------ CSRF protection ----------------------------- */
function sameOrigin(req) {
  const source = req.get('origin') || req.get('referer');
  if (!source) return null; // unknown
  try {
    const sourceOrigin = new URL(source).origin;
    const requestOrigin = new URL(`${req.protocol}://${req.get('host')}`).origin;
    const fetchSite = req.get('sec-fetch-site');
    return sourceOrigin === requestOrigin && (!fetchSite || fetchSite === 'same-origin');
  } catch {
    return false;
  }
}

/**
 * Applied to every state-changing API request. Requests must be JSON (an HTML
 * form on another site cannot send JSON without a CORS preflight) and, when the
 * browser tells us the origin, it must be this site.
 */
function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (sameOrigin(req) === false) return res.status(403).json({ error: 'Cross-site requests are not allowed.' });
  const type = req.get('content-type') || '';
  if (req.headers['content-length'] !== '0' && req.body && Object.keys(req.body).length && !type.includes('application/json')) {
    return res.status(415).json({ error: 'Requests must be sent as JSON.' });
  }
  next();
}

/** Stricter check for the most dangerous action: the origin must be present AND match. */
function requireSameOrigin(req, res, next) {
  if (sameOrigin(req) !== true) return res.status(403).json({ error: 'Account deletion must be requested from this website.' });
  next();
}

/* -------------------------------- Rate limit -------------------------------- */
/**
 * Tiny in-memory fixed-window limiter (no extra dependency). Good enough for a
 * single server process; use Redis or similar if you scale horizontally.
 */
function rateLimit({ windowMs, max, key = req => req.ip, message = 'Too many attempts. Please wait a few minutes and try again.' }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    if (config.isTest) return next();
    const k = key(req);
    const now = Date.now();
    const entry = hits.get(k) || { count: 0, reset: now + windowMs };
    if (entry.reset < now) { entry.count = 0; entry.reset = now + windowMs; }
    entry.count += 1;
    hits.set(k, entry);
    if (entry.count > max) {
      res.set('Retry-After', Math.ceil((entry.reset - now) / 1000));
      return res.status(429).json({ error: message });
    }
    next();
  };
}

/* --------------------------------- reCAPTCHA -------------------------------- */
async function verifyRecaptcha(token, req) {
  if (!token || typeof token !== 'string') return false;
  // Automated tests cannot reach Google, so NODE_ENV=test accepts one fixed token. Never active otherwise.
  if (config.isTest && process.env.CAPTCHA_TEST_BYPASS === 'true') return token === 'test-captcha-pass';
  const { secretKey } = config.recaptchaKeys(req.hostname);
  if (!secretKey) return false;
  try {
    const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: secretKey, response: token, ...(req.ip ? { remoteip: req.ip } : {}) }),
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

/** Route-level guard: rejects the request unless body.captchaToken verifies with Google. */
async function requireCaptcha(req, res, next) {
  try {
    if (await verifyRecaptcha(req.body && req.body.captchaToken, req)) return next();
    res.status(400).json({ error: 'Please complete the CAPTCHA check again.', captcha: true });
  } catch (error) {
    next(error);
  }
}

/* ------------------------------ Authentication ------------------------------ */
const USER_COLUMNS = 'id,name,email,role,college,course,city,bio,skills,monthly_budget,email_verified_at,created_at,last_login_at,avatar_id,headline,links,resume_id,verified_at,username,allow_dms,suspended_at';

/** College-looking email domains count as verified students (e.g. .edu, .ac.in, .edu.in). */
const COLLEGE_DOMAIN = /@([\w-]+\.)*(edu|ac\.[a-z]{2}|edu\.[a-z]{2})$/i;
function verificationOf(u) {
  if (u.verified_at || COLLEGE_DOMAIN.test(String(u.email || ''))) return 'verified';
  return u.email_verified_at ? 'email' : null;
}

/** Shape of the user object sent to the browser (never includes the password hash). */
function publicUser(u) {
  return {
    id: u.id, name: u.name, email: u.email, role: u.role, college: u.college, course: u.course,
    city: u.city, bio: u.bio, skills: u.skills, monthlyBudget: Number(u.monthly_budget || 0),
    emailVerified: Boolean(u.email_verified_at), createdAt: u.created_at, lastLoginAt: u.last_login_at,
    avatarUrl: u.avatar_id ? `/api/media/${u.avatar_id}` : null,
    headline: u.headline || '', links: u.links || '', resumeId: u.resume_id || null, verification: verificationOf(u),
    username: u.username || null, allowDms: u.allow_dms !== false
  };
}

async function loadUser(id) {
  const { rows } = await pool.query(`select ${USER_COLUMNS} from public.users where id=$1`, [id]);
  return rows[0] || null;
}

async function requireAuth(req, res, next) {
  try {
    const user = req.session && req.session.userId ? await loadUser(req.session.userId) : null;
    if (!user) return res.status(401).json({ error: 'Please log in to continue.' });
    // A suspended account is signed out on its next request.
    if (user.suspended_at) {
      req.session.destroy(() => {});
      return res.status(401).json({ error: 'This account has been suspended. Contact savant8wd@gmail.com if you think this is a mistake.' });
    }
    // Administrator emails (the Savant team account and ADMIN_EMAILS) always carry the admin role.
    if (user.role !== 'admin' && config.adminEmails.includes(String(user.email).toLowerCase())) {
      await pool.query("update public.users set role='admin' where id=$1", [user.id]);
      user.role = 'admin';
    }
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Administrator access required.' });
  next();
}

/* ------------------------------- Error handler ------------------------------ */
function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message, ...error.extra });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.' });
  if (error.code === '22P02') return res.status(404).json({ error: 'Record not found.' }); // invalid uuid
  console.error(error);
  res.status(500).json({ error: 'Unexpected server error. Please try again.' });
}

module.exports = {
  HttpError, asyncRoute, assertValid, securityHeaders, noStore, csrfGuard, requireSameOrigin, rateLimit,
  verifyRecaptcha, requireCaptcha, requireAuth, requireAdmin, publicUser, loadUser, USER_COLUMNS, errorHandler, verificationOf
};
