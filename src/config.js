/**
 * Central configuration. Every environment variable the server reads is
 * listed here, so there is one place to look when deploying.
 */
require('dotenv').config();

const isProduction = process.env.NODE_ENV === 'production';

// Google's published reCAPTCHA v2 test keys always pass verification. They are
// only used on localhost so a real deployment can never silently lose bot protection.
const RECAPTCHA_TEST_KEYS = {
  siteKey: '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI',
  secretKey: '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe'
};

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];

function isLocalHost(hostname) {
  return LOCAL_HOSTS.includes(String(hostname || '').replace(/^\[|\]$/g, ''));
}

/** Return the reCAPTCHA key pair to use for a request's hostname. */
function recaptchaKeys(hostname) {
  const siteKey = (process.env.RECAPTCHA_SITE_KEY || '').trim();
  const secretKey = (process.env.RECAPTCHA_SECRET_KEY || '').trim();
  if (siteKey && secretKey) return { siteKey, secretKey };
  if (isLocalHost(hostname) && !siteKey && !secretKey) return RECAPTCHA_TEST_KEYS;
  return { siteKey: '', secretKey: '' };
}

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required. Copy .env.example to .env and configure your database.');
}
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  throw new Error('SESSION_SECRET must be at least 32 characters.');
}

module.exports = {
  isProduction,
  isTest: process.env.NODE_ENV === 'test',
  port: Number(process.env.PORT || 3000),
  databaseUrl: process.env.DATABASE_URL,
  databaseSsl: isProduction || process.env.DATABASE_SSL === 'true',
  sessionSecret: process.env.SESSION_SECRET,
  autoMigrate: process.env.AUTO_MIGRATE !== 'false',
  adminEmails: (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean),
  appName: 'OnlyStudents',
  appUrl: (process.env.APP_URL || '').replace(/\/$/, ''),
  mail: {
    from: process.env.MAIL_FROM || 'OnlyStudents <no-reply@onlystudents.local>',
    smtpHost: process.env.SMTP_HOST || '',
    smtpPort: Number(process.env.SMTP_PORT || 587),
    smtpUser: process.env.SMTP_USER || '',
    smtpPass: process.env.SMTP_PASS || '',
    brevoApiKey: process.env.BREVO_API_KEY || ''
  },
  codes: {
    length: 6,
    ttlMinutes: 10,
    maxAttempts: 5,
    resendCooldownSeconds: 60
  },
  login: {
    maxFailures: 5,
    lockMinutes: 15
  },
  recaptchaKeys,
  isLocalHost
};
