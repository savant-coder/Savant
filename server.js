/**
 * Savant server entry point.
 *
 * Wires together middleware and route modules:
 *   src/config.js          environment configuration
 *   src/db.js              PostgreSQL pool, transactions, migrations
 *   src/middleware.js      security headers, CSRF, rate limits, CAPTCHA, auth
 *   src/mailer.js          verification / reset / alert emails
 *   src/routes/auth.js     register + email code, login, password reset
 *   src/routes/account.js  profile, password, security log, account deletion
 *   src/routes/resources.js generic CRUD for every module
 *   src/routes/features.js votes, comments, bookmarks, inbox, search, dashboard, admin
 */
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);

const config = require('./src/config');
const { pool, migrate } = require('./src/db');
const { securityHeaders, csrfGuard, requireAuth, errorHandler } = require('./src/middleware');
const mailer = require('./src/mailer');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeaders);
// Razorpay webhooks need the raw body for signature checks, and come from Razorpay (not this site),
// so they are handled before JSON parsing and the same-origin check. The signature is the authentication.
app.post('/api/payments/razorpay/webhook', express.raw({ type: '*/*', limit: '256kb' }), (req, res) => require('./src/routes/gateway').webhook(req, res));
app.use(express.json({ limit: '200kb' }));
app.use(session({
  store: new PgSession({ pool, tableName: 'session', createTableIfMissing: false }),
  secret: config.sessionSecret,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: config.isProduction, maxAge: 12 * 3600 * 1000 }
}));

/* ---------------------------------- API ---------------------------------- */
app.use('/api', csrfGuard);
app.get('/api/config', (req, res) => {
  const { siteKey, secretKey } = config.recaptchaKeys(req.hostname);
  res.json({ recaptchaSiteKey: siteKey, recaptchaConfigured: Boolean(siteKey && secretKey), mailMode: mailer.mailMode(), production: config.isProduction });
});
app.get('/api/health', (req, res) => res.json({ ok: true }));
// Live, anonymous counts for the login page ticker (no personal data).
app.get('/api/public/stats', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`select
      (select count(*) from public.gigs where status='Open')::int as gigs,
      (select count(*) from public.products where status='Available')::int as products,
      (select count(*) from public.tutors)::int as tutors,
      (select count(*) from public.opportunities where status='Approved' and deadline >= current_date)::int as opportunities,
      (select count(*) from public.competitions where status='Approved' and deadline >= current_date)::int as competitions,
      (select count(*) from public.startups)::int as startups,
      (select count(*) from public.users)::int as students`);
    res.set('Cache-Control', 'public, max-age=60').json(rows[0]);
  } catch (error) { next(error); }
});
app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/auth/google', require('./src/routes/google'));

// Everything below requires a signed-in user.
app.use('/api', requireAuth);
app.use('/api', require('./src/routes/media').router);
app.use('/api', require('./src/routes/social').router);
app.use('/api', require('./src/routes/account'));
app.use('/api', require('./src/routes/gateway'));
app.use('/api', require('./src/routes/payments-complaints'));
app.use('/api', require('./src/routes/redressal'));
app.use('/api', require('./src/routes/admin'));
app.use('/api', require('./src/routes/assistant'));
app.use('/api', require('./src/routes/features'));
app.use('/api', require('./src/routes/resources').router);
app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));

/* ------------------------------ Static files ------------------------------ */
// three.js for the 3D scenes, served from our own origin (keeps the CSP strict).
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three'), { maxAge: config.isProduction ? '7d' : 0 }));
app.use('/shared', express.static(path.join(__dirname, 'shared'), { maxAge: config.isProduction ? '1h' : 0 }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: config.isProduction ? '1h' : 0 }));
// Friendly address for the Savant AI page; the single-page app routes by hash.
app.get(['/assistant', '/assistant/'], (req, res) => res.redirect(302, '/#/assistant'));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.use(errorHandler);

/** Apply the idempotent schema, then listen. */
async function start() {
  if (config.autoMigrate) {
    try {
      await migrate();
      console.log('Database schema is up to date.');
    } catch (error) {
      console.error('Automatic migration failed (run supabase/schema.sql manually):', error.message);
    }
  }
  // Administrator emails always carry the admin role (covers accounts created before they were listed).
  try {
    const { rowCount } = await pool.query("update public.users set role='admin' where lower(email)=any($1) and role<>'admin'", [config.adminEmails]);
    if (rowCount) console.log(`Granted admin role to ${rowCount} configured administrator account(s).`);
  } catch (error) { console.error('Could not sync administrator accounts:', error.message); }
  // Add the student community once (no-op if it is already there; SEED_COMMUNITY=false turns it off).
  try {
    const added = await require('./src/community').ensureCommunity();
    if (added) console.log(`Added the student community: ${added.people} students, ${added.gigs + added.products + added.tutors} listings, ${added.reviews} reviews.`);
  } catch (error) {
    console.error('Could not add the student community (nothing was changed):', error.message);
  }
  // One-off content update for the community (no-op once applied).
  try {
    const content = await require('./src/content').ensureContent();
    if (content) console.log(`Updated community content: ${content.posts} new posts, ${content.comments} comments, ${content.listings} new listings, ${content.rewritten} rewrites.`);
  } catch (error) {
    console.error('Could not update community content (nothing was changed):', error.message);
  }
  app.listen(config.port, () => {
    console.log(`Savant running at http://localhost:${config.port}`);
    console.log(`Email delivery mode: ${mailer.mailMode()}`);
    const rzp = require('./src/services/razorpay');
    console.log(rzp.enabled() ? `Razorpay: enabled (${rzp.isLive() ? 'LIVE' : 'test'} mode)${process.env.RAZORPAY_WEBHOOK_SECRET ? '' : ', RAZORPAY_WEBHOOK_SECRET missing (webhooks rejected)'}.` : 'Razorpay: disabled (set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET). Direct UPI remains available.');
    const aiStatus = require('./src/services/ai/provider').status();
    console.log(aiStatus.available
      ? `Savant AI: enabled (provider ${aiStatus.provider}, model ${aiStatus.model}${aiStatus.fallbackModel ? `, fallback ${aiStatus.fallbackModel}` : ', no fallback model'}).`
      : `Savant AI: disabled, missing or invalid ${aiStatus.missing.join(', ')}. The rest of the site works normally.`);
    if (config.mail.smtpHost) {
      mailer.verifySmtp()
        .then(() => console.log('SMTP connection verified.'))
        .catch(error => { const info = mailer.explain(error); console.error(`SMTP connection check failed (${info.code}): ${info.hint}`); });
    }
  });
}

if (require.main === module) start();

module.exports = { app, pool };
