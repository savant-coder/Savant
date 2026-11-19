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
app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/auth/google', require('./src/routes/google'));

// Everything below requires a signed-in user.
app.use('/api', requireAuth);
app.use('/api', require('./src/routes/account'));
app.use('/api', require('./src/routes/features'));
app.use('/api', require('./src/routes/resources').router);
app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));

/* ------------------------------ Static files ------------------------------ */
app.use('/shared', express.static(path.join(__dirname, 'shared'), { maxAge: config.isProduction ? '1h' : 0 }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: config.isProduction ? '1h' : 0 }));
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
  app.listen(config.port, () => {
    console.log(`Savant running at http://localhost:${config.port}`);
    console.log(`Email delivery mode: ${mailer.mailMode()}`);
    if (config.mail.smtpHost) {
      mailer.verifySmtp()
        .then(() => console.log('SMTP connection verified.'))
        .catch(error => { const info = mailer.explain(error); console.error(`SMTP connection check failed (${info.code}): ${info.hint}`); });
    }
  });
}

if (require.main === module) start();

module.exports = { app, pool };
