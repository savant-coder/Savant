/**
 * Outgoing email.
 *
 * Delivery is chosen automatically:
 *   1. BREVO_API_KEY set  -> Brevo HTTPS API (works on hosts that block SMTP ports)
 *   2. SMTP_HOST set      -> SMTP via nodemailer (e.g. Gmail with an App Password)
 *   3. neither            -> "console mode": the email is printed to the server log.
 *      Outside production the verification code is also returned to the browser
 *      so the sign-up flow can still be demonstrated without a mail account.
 */
const nodemailer = require('nodemailer');
const config = require('./config');

let transport;
function smtpTransport() {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: config.mail.smtpHost,
      port: config.mail.smtpPort,
      secure: config.mail.smtpPort === 465,
      auth: config.mail.smtpUser ? { user: config.mail.smtpUser, pass: config.mail.smtpPass } : undefined
    });
  }
  return transport;
}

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

async function sendMail({ to, subject, text, html }) {
  const mode = mailMode();
  if (mode === 'brevo') {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': config.mail.brevoApiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: parseFrom(config.mail.from), to: [{ email: to }], subject, textContent: text, htmlContent: html }),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error(`Brevo rejected the email (${response.status}): ${await response.text()}`);
    return { delivered: true, mode };
  }
  if (mode === 'smtp') {
    await smtpTransport().sendMail({ from: config.mail.from, to, subject, text, html });
    return { delivered: true, mode };
  }
  if (config.isProduction) throw new Error('Email delivery is not configured.');
  // Never print the recipient, subject, message body, or OTP to server logs.
  console.info('[mail:console] Email provider is not configured; development code is returned to the browser.');
  return { delivered: false, mode };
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

async function verifySmtp() {
  if (mailMode() !== 'smtp') return false;
  await smtpTransport().verify();
  return true;
}

module.exports = { mailMode, verifySmtp, sendMail, sendVerificationCode, sendPasswordResetCode, sendWelcomeEmail, sendSecurityAlert };
