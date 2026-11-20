/**
 * Outgoing email.
 *
 * Providers are tried in this order, falling through to the next on failure:
 *   1. Brevo HTTPS API  (BREVO_API_KEY)   works on hosts that block SMTP ports
 *   2. SMTP / Gmail     (EMAIL_USER + EMAIL_APP_PASSWORD, or SMTP_HOST)
 * With neither, development returns the code to the browser ("console mode")
 * and production refuses to send.
 *
 * Why the extra care around SMTP: many hosting platforms (for example Render's
 * free tier) block outbound SMTP. Nodemailer's default timeouts are ~2 minutes,
 * which left the sign-up button spinning. We now use short timeouts, force IPv4
 * (some hosts have no IPv6 route to Gmail), and try port 465 then 587.
 */
const dns = require('node:dns').promises;
const nodemailer = require('nodemailer');
const config = require('./config');

const SMTP_TIMEOUT_MS = 10000;

function mailMode() {
  if (config.mail.brevoApiKey) return 'brevo';
  if (config.mail.smtpHost) return 'smtp';
  return 'console';
}

/** Split "Name <address>" into its parts for the Brevo API. */
function parseFrom(from) {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  return match ? { name: match[1] || config.appName, email: match[2] } : { name: config.appName, email: from.trim() };
}

/** Turn low-level errors into a short, actionable explanation (no secrets). */
function explain(error) {
  const code = error.code || error.responseCode || error.name || 'UNKNOWN';
  const hints = {
    EAUTH: 'Gmail rejected the login. Check EMAIL_USER and use a 16-character App Password (not your normal password).',
    535: 'Gmail rejected the login. Check EMAIL_USER and use a 16-character App Password (not your normal password).',
    ETIMEDOUT: 'Could not reach the mail server in time. Your host probably blocks outgoing SMTP; use BREVO_API_KEY instead.',
    ECONNECTION: 'Could not connect to the mail server. Your host probably blocks outgoing SMTP; use BREVO_API_KEY instead.',
    ECONNREFUSED: 'The mail server refused the connection. Your host probably blocks outgoing SMTP; use BREVO_API_KEY instead.',
    ENETUNREACH: 'No network route to the mail server. Your host probably blocks outgoing SMTP; use BREVO_API_KEY instead.',
    ESOCKET: 'The connection to the mail server failed. Your host probably blocks outgoing SMTP; use BREVO_API_KEY instead.',
    EDNS: 'Could not look up the mail server address from this host. Your host may block SMTP; use BREVO_API_KEY instead.',
    TimeoutError: 'The email API did not respond in time.',
    TypeError: 'Could not reach the email API from this host (network error).',
    BREVO_401: 'Brevo rejected the API key. Create a new key in Brevo and update BREVO_API_KEY.',
    BREVO_400: 'Brevo rejected the message. Make sure MAIL_FROM is a verified sender in Brevo.'
  };
  return { code: String(code), hint: hints[code] || error.message || 'Unknown email error.' };
}

/** Resolve to an IPv4 address so hosts without IPv6 do not hang on Gmail's AAAA record. */
async function ipv4(host) {
  try { return (await dns.lookup(host, { family: 4 })).address; } catch { return host; }
}

async function sendViaSmtp(message) {
  const ports = config.mail.smtpHost === 'smtp.gmail.com'
    ? [...new Set([config.mail.smtpPort, 465, 587])]
    : [config.mail.smtpPort];
  const address = await ipv4(config.mail.smtpHost);
  let lastError;
  for (const port of ports) {
    const transport = nodemailer.createTransport({
      host: address,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      tls: { servername: config.mail.smtpHost }, // validate the certificate against the real host name
      auth: config.mail.smtpUser ? { user: config.mail.smtpUser, pass: config.mail.smtpPass } : undefined,
      connectionTimeout: SMTP_TIMEOUT_MS,
      greetingTimeout: SMTP_TIMEOUT_MS,
      socketTimeout: SMTP_TIMEOUT_MS * 2
    });
    try {
      await transport.sendMail({ from: config.mail.from, ...message });
      return;
    } catch (error) {
      lastError = error;
      // A wrong password will not be fixed by another port.
      if (error.code === 'EAUTH' || error.responseCode === 535) break;
    } finally {
      transport.close();
    }
  }
  throw lastError;
}

async function sendViaBrevo({ to, subject, text, html, attachments }) {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': config.mail.brevoApiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: parseFrom(config.mail.from), to: [{ email: to }], subject, textContent: text, htmlContent: html, ...(attachments && attachments.length ? { attachment: attachments.map(file => ({ name: file.filename, content: Buffer.from(file.content).toString('base64') })) } : {}) }),
    signal: AbortSignal.timeout(SMTP_TIMEOUT_MS)
  });
  if (!response.ok) {
    const error = new Error(`Brevo responded ${response.status}`);
    error.code = `BREVO_${response.status}`;
    throw error;
  }
}

/** Send one email, trying each configured provider in turn. */
async function sendMail({ to, subject, text, html, attachments }) {
  const providers = [];
  if (config.mail.brevoApiKey) providers.push(['brevo', sendViaBrevo]);
  if (config.mail.smtpHost) providers.push(['smtp', sendViaSmtp]);

  if (!providers.length) {
    if (config.isProduction) {
      const error = new Error('Email delivery is not configured.');
      error.code = 'NOT_CONFIGURED';
      throw error;
    }
    // Never print the recipient, subject, message body, or OTP to server logs.
    console.info('[mail:console] Email provider is not configured; development code is returned to the browser.');
    return { delivered: false, mode: 'console' };
  }

  const failures = [];
  for (const [mode, send] of providers) {
    try {
      await send({ to, subject, text, html, attachments });
      return { delivered: true, mode };
    } catch (error) {
      const info = explain(error);
      failures.push({ mode, ...info });
      console.error(`Email via ${mode} failed: ${info.code}. ${info.hint}`);
    }
  }
  const error = new Error(failures.map(f => `${f.mode}: ${f.hint}`).join(' '));
  error.code = failures[failures.length - 1].code;
  error.failures = failures;
  throw error;
}

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Shared, email-client-safe HTML layout (tables and inline styles only). */
function layout(title, bodyHtml) {
  return `<!doctype html><html><body style="margin:0;background:#f4f3fa;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#1f1d2b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;padding:32px;border:1px solid #e6e3f1">
<tr><td style="font-weight:700;font-size:18px;color:#4f3bd1;padding-bottom:20px">${config.appName}</td></tr>
<tr><td style="font-size:20px;font-weight:700;padding-bottom:8px">${escapeHtml(title)}</td></tr>
<tr><td style="font-size:15px;line-height:1.6;color:#4a4760">${bodyHtml}</td></tr>
<tr><td style="font-size:12px;color:#8a879c;padding-top:24px;border-top:1px solid #eeecf6">If you did not request this email you can safely ignore it. Never share this code with anyone, including people claiming to be from ${config.appName}.</td></tr>
</table></td></tr></table></body></html>`;
}

function codeBlock(code) {
  return `<div style="margin:22px 0;padding:18px;background:#f1eeff;border-radius:12px;text-align:center;font-size:32px;letter-spacing:10px;font-weight:700;color:#2d2370;font-family:Consolas,Menlo,monospace">${escapeHtml(code)}</div>`;
}

async function sendVerificationCode(email, name, code) {
  const minutes = config.codes.ttlMinutes;
  return sendMail({
    to: email,
    subject: `${code} is your ${config.appName} verification code`,
    text: `Hi ${name},\n\nYour ${config.appName} verification code is: ${code}\n\nIt expires in ${minutes} minutes. Enter it on the sign-up page to activate your account.\n`,
    html: layout('Verify your email', `Hi ${escapeHtml(name)},<br>Use this code to finish creating your account:${codeBlock(code)}It expires in <b>${minutes} minutes</b>.`)
  });
}

async function sendPasswordResetCode(email, name, code) {
  const minutes = config.codes.ttlMinutes;
  return sendMail({
    to: email,
    subject: `${code} is your ${config.appName} password reset code`,
    text: `Hi ${name},\n\nUse this code to reset your ${config.appName} password: ${code}\n\nIt expires in ${minutes} minutes.\n`,
    html: layout('Reset your password', `Hi ${escapeHtml(name)},<br>Someone (hopefully you) asked to reset your password. Use this code:${codeBlock(code)}It expires in <b>${minutes} minutes</b>.`)
  });
}

async function sendWelcomeEmail(user) {
  return sendMail({
    to: user.email,
    subject: `Welcome to ${config.appName}, ${user.name.split(' ')[0]}!`,
    text: `Hi ${user.name},\n\nYour email is verified and your account is ready. Explore gigs, opportunities and more.\n`,
    html: layout('Your account is ready', `Hi ${escapeHtml(user.name)},<br><br>Your email is verified and your ${config.appName} account is active. Find paid gigs, list items on the Bazaar, track your money and build your profile.`)
  });
}

async function sendSecurityAlert(user, what) {
  return sendMail({
    to: user.email,
    subject: `Security alert: ${what}`,
    text: `Hi ${user.name},\n\n${what} on your ${config.appName} account at ${new Date().toUTCString()}.\nIf this was not you, reset your password immediately.\n`,
    html: layout('Security alert', `Hi ${escapeHtml(user.name)},<br><br><b>${escapeHtml(what)}</b> on your account at ${escapeHtml(new Date().toUTCString())}.<br><br>If this was not you, reset your password immediately using “Forgot password”.`)
  });
}

/** Start-up check: can we reach and log in to the SMTP server? */
async function verifySmtp() {
  if (!config.mail.smtpHost) return false;
  const transport = nodemailer.createTransport({
    host: await ipv4(config.mail.smtpHost), port: config.mail.smtpPort, secure: config.mail.smtpPort === 465,
    tls: { servername: config.mail.smtpHost },
    auth: config.mail.smtpUser ? { user: config.mail.smtpUser, pass: config.mail.smtpPass } : undefined,
    connectionTimeout: SMTP_TIMEOUT_MS, greetingTimeout: SMTP_TIMEOUT_MS
  });
  try { await transport.verify(); return true; } finally { transport.close(); }
}

module.exports = { mailMode, explain, verifySmtp, sendMail, sendVerificationCode, sendPasswordResetCode, sendWelcomeEmail, sendSecurityAlert };
