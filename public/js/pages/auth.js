/**
 * Authentication screens:
 *   login    email + password + CAPTCHA (+ "remember me")
 *   register details + strong password + CAPTCHA  ->  verify
 *   verify   6-digit code sent to the user's email, with resend countdown
 *   forgot   email + CAPTCHA  ->  reset
 *   reset    code + new password
 */
import { $, esc } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, post } from '../core/api.js';
import { renderFields, bindForm, formError, showErrors } from '../core/forms.js';
import { mountCaptcha } from '../core/captcha.js';
import { toast, busy } from '../core/ui.js';
import { state } from '../core/state.js';
import { revealWords, marquee, crosses } from '../core/motion.js';
import { setBackground } from '../core/hero.js';

const V = window.Validation;
let onAuthenticated = () => {};
let timers = [];

export function initAuth(callback) { onAuthenticated = callback; }

function clearTimers() { timers.forEach(clearInterval); timers = []; }

function themeButton() {
  return `<button class="btn btn-ghost btn-icon theme-btn" data-action="theme" aria-label="Toggle dark mode">${icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')}</button>`;
}

function shell(card) {
  return `<main class="auth">
    <section class="auth-hero">
      <div class="row between"><div class="brand"><span class="brand-mark">S</span>Savant</div><span class="eyebrow" id="hero-count"><span class="dot"></span>Students only</span></div>
      <div class="hero-copy">
        <h1 data-reveal>Side gigs, second&#8209;hand books and a tutor for <em>Thursday.</em></h1>
        <p class="lead">Post a small job, sell what you no longer need, or find an internship before the deadline passes. Everyone here is a student, and every account is checked by email.</p>
      </div>
    </section>
    <section class="auth-panel">${themeButton()}<div class="auth-card view-enter">${card}</div></section>
    <div id="hero-ticker">${tapes(['Gig Exchange', 'Campus Bazaar', 'Tutor Exchange', 'Opportunity Radar', 'Competition Arena', 'Startup Central'])}</div>
  </main>`;
}

/** Two thin tapes crossing at the bottom of the page, scrolling in opposite directions. */
function tapes(items) {
  const a = marquee(items, { glyph: '✳' }).replace('class="marquee "', 'class="marquee tape tape-a"');
  const b = marquee([...items].reverse(), { dark: true, glyph: '/' }).replace('class="marquee dark"', 'class="marquee dark tape tape-b"');
  return `<div class="tapes" aria-hidden="true">${a}${b}</div>`;
}

/** Swap the ticker and top-right count for live numbers once they load. */
let statsCache = null;
async function fillLiveStats() {
  try {
    statsCache ||= await get('/api/public/stats');
    const s = statsCache;
    const items = [
      [s.gigs, 'open gigs'], [s.products, 'things for sale'], [s.tutors, 'tutors'],
      [s.opportunities, 'internships open'], [s.competitions, 'competitions'], [s.startups, 'student startups']
    ].filter(([n]) => n > 0).map(([n, label]) => `${n} ${label}`);
    const ticker = document.getElementById('hero-ticker');
    if (ticker && items.length >= 3) ticker.innerHTML = tapes(items);
    const count = document.getElementById('hero-count');
    if (count && s.students) count.innerHTML = `<span class="dot"></span>${s.students} student${s.students === 1 ? '' : 's'} so far`;
  } catch { /* the static ticker stays */ }
}

let stopCanvas = () => {};
/** Stop the login scene (called when the app takes over the page). */
export function stopAuthScene() { stopCanvas(); stopCanvas = () => {}; }

/** Entry point: render one of the auth views. */
export function renderAuth(view = 'login', data = {}) {
  clearTimers();
  stopCanvas();
  const views = { login, register, verify, forgot, reset };
  (views[view] || login)(data);
  document.documentElement.classList.add('on-auth');
  setBackground('auth');
  revealWords(document.querySelector('.auth-hero'));
  fillLiveStats();
  window.scrollTo(0, 0);
}

function bindGoogleAuth(button, captcha, intent) {
  if (!button) return;
  button.addEventListener('click', async () => {
    const captchaToken = captcha.token();
    if (!captchaToken) { toast(captcha.ready ? 'Please tick “I’m not a robot” first.' : 'The security check is still loading. Please wait a moment.', 'error'); return; }
    const restore = busy(button, 'Connecting…');
    try {
      const { url } = await post('/api/auth/google/start', { intent, captchaToken });
      if (!url || !url.startsWith('https://accounts.google.com/')) throw new Error('Google returned an invalid sign-in address.');
      window.location.assign(url);
    } catch (error) {
      restore(); captcha.reset(); toast(error.message, 'error');
    }
  });
}

/* ---------------------------------- Login ---------------------------------- */
function login({ email = '' } = {}) {
  $('#app').innerHTML = shell(`
    <h2>Welcome back</h2><p class="sub">Log in to your Savant workspace.</p>
    <form id="login-form">
      <div class="form-error" role="alert"></div>
      ${renderFields(V.forms.login, { email })}
      <div class="row between" style="margin:-4px 0 14px">
        <label class="checkbox"><input type="checkbox" name="remember"> Remember me for 30 days</label>
        <button type="button" class="link-btn small" data-go="forgot">Forgot password?</button>
      </div>
      <div class="captcha-box" id="captcha"></div>
      <button class="btn btn-primary btn-block" type="submit">Log in</button>
      <div class="auth-divider"><span>or</span></div><button class="btn btn-block" type="button" data-google-auth="login">Continue with Google</button>
    </form>
    <p class="auth-switch">New to Savant? <button data-go="register">Create an account</button></p>`);
  const form = $('#login-form');
  const captcha = mountCaptcha($('#captcha'));
  bindForm(form, V.forms.login, {
    busyLabel: 'Signing in…',
    async onSubmit(values) {
      const captchaToken = captcha.token();
      if (!captchaToken) throw new Error(captcha.ready ? 'Please tick “I’m not a robot” first.' : 'The security check is still loading. Please wait a moment.');
      try {
        const result = await post('/api/auth/login', { ...values, remember: values.remember === true, captchaToken });
        toast(`Welcome back, ${result.user.name.split(' ')[0]}!`);
        onAuthenticated(result.user, result.previousLoginAt);
      } catch (error) {
        captcha.reset();
        throw error;
      }
    }
  });
  bindGoogleAuth($('[data-google-auth]', form.parentElement), captcha, 'login');
  bindSwitches();
}

/* -------------------------------- Register --------------------------------- */
function register(prefill = {}) {
  const f = V.forms.register;
  const pick = names => f.filter(x => names.includes(x.name));
  $('#app').innerHTML = shell(`
    <div class="steps" aria-label="Step 1 of 2"><i class="on"></i><i></i></div>
    <h2>Create your account</h2><p class="sub">Step 1 of 2: your details. We'll email you a code to verify it's really you.</p>
    <form id="register-form">
      <div class="form-error" role="alert"></div>
      ${renderFields(pick(['name', 'email']), prefill)}
      <div class="form-grid">${renderFields(pick(['college', 'city']), prefill)}</div>
      ${renderFields(pick(['course', 'password', 'confirmPassword']), prefill)}
      <label class="checkbox" style="margin:-2px 0 14px"><input type="checkbox" name="terms"> I agree to use Savant respectfully and honestly.</label>
      <div class="captcha-box" id="captcha"></div>
      <button class="btn btn-primary btn-block" type="submit">Continue ${icon('arrowRight', 'icon-sm')}</button>
      <div class="auth-divider"><span>or</span></div><button class="btn btn-block" type="button" data-google-auth="register">Continue with Google</button>
    </form>
    <p class="auth-switch">Already have an account? <button data-go="login">Log in</button></p>`);
  const form = $('#register-form');
  const captcha = mountCaptcha($('#captcha'));
  const binding = bindForm(form, f, {
    busyLabel: 'Sending code…',
    async onSubmit(values) {
      if (!values.terms) throw new Error('Please accept the community guidelines to continue.');
      const captchaToken = captcha.token();
      if (!captchaToken) throw new Error(captcha.ready ? 'Please tick “I’m not a robot” first.' : 'The security check is still loading. Please wait a moment.');
      try {
        const result = await post('/api/auth/register', { ...values, captchaToken });
        toast('Verification code sent. Check your inbox.');
        renderAuth('verify', { ...result, name: values.name });
      } catch (error) {
        captcha.reset();
        throw error;
      }
    }
  });
  bindGoogleAuth($('[data-google-auth]', form), captcha, 'register');
  // Live check: warn as soon as the email is already registered.
  form.elements.email.addEventListener('blur', async event => {
    const email = event.target.value.trim();
    if (!V.EMAIL_RE.test(email)) return;
    try {
      const { available } = await get(`/api/auth/email-available?email=${encodeURIComponent(email)}`);
      if (!available) binding.setError('email', 'This email is already registered. Log in instead?');
    } catch { /* non-critical */ }
  });
  bindSwitches();
}

/* ------------------------------- OTP widget -------------------------------- */
function otpMarkup() {
  return `<div class="otp" id="otp" role="group" aria-label="6-digit verification code">
    ${Array.from({ length: 6 }, (_, i) => `<input inputmode="numeric" autocomplete="${i === 0 ? 'one-time-code' : 'off'}" maxlength="1" aria-label="Digit ${i + 1}" ${i === 0 ? 'autofocus' : ''}>`).join('')}
  </div>`;
}

/** Wire the six boxes: auto-advance, backspace, arrow keys and paste of the full code. */
function bindOtp(root, onComplete) {
  const boxes = [...root.querySelectorAll('input')];
  const value = () => boxes.map(b => b.value).join('');
  const fill = digits => {
    digits.slice(0, 6).split('').forEach((d, i) => { boxes[i].value = d; boxes[i].classList.add('filled'); });
    boxes[Math.min(digits.length, 5)].focus();
    if (value().length === 6) onComplete(value());
  };
  boxes.forEach((box, i) => {
    box.addEventListener('input', () => {
      root.classList.remove('error');
      const digits = box.value.replace(/\D/g, '');
      if (digits.length > 1) { boxes.forEach(b => { b.value = ''; b.classList.remove('filled'); }); return fill(digits); }
      box.value = digits;
      box.classList.toggle('filled', Boolean(digits));
      if (digits && i < 5) boxes[i + 1].focus();
      if (value().length === 6) onComplete(value());
    });
    box.addEventListener('keydown', event => {
      if (event.key === 'Backspace' && !box.value && i > 0) { boxes[i - 1].focus(); boxes[i - 1].value = ''; boxes[i - 1].classList.remove('filled'); }
      if (event.key === 'ArrowLeft' && i > 0) boxes[i - 1].focus();
      if (event.key === 'ArrowRight' && i < 5) boxes[i + 1].focus();
    });
    box.addEventListener('paste', event => {
      event.preventDefault();
      const digits = (event.clipboardData.getData('text') || '').replace(/\D/g, '');
      if (digits) { boxes.forEach(b => { b.value = ''; b.classList.remove('filled'); }); fill(digits); }
    });
  });
  return {
    value,
    error() { root.classList.remove('error'); void root.offsetWidth; root.classList.add('error'); },
    clear() { boxes.forEach(b => { b.value = ''; b.classList.remove('filled'); }); boxes[0].focus(); }
  };
}

/** "Resend code" link with a live cooldown countdown. */
function startResendTimer(button, seconds) {
  let left = seconds;
  const tick = () => {
    if (left <= 0) { button.disabled = false; button.textContent = 'Resend code'; return true; }
    button.disabled = true;
    button.textContent = `Resend in ${left}s`;
    left -= 1;
    return false;
  };
  if (!tick()) timers.push(setInterval(() => { if (tick()) clearTimers(); }, 1000));
}

function startExpiryTimer(node, seconds) {
  const end = Date.now() + seconds * 1000;
  const tick = () => {
    const s = Math.max(0, Math.round((end - Date.now()) / 1000));
    node.textContent = s ? `Code expires in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Code expired. Request a new one.';
    node.classList.toggle('event-bad', !s);
  };
  tick();
  timers.push(setInterval(tick, 1000));
}

function devCodeNotice(code) {
  return code ? `<div class="dev-code">${icon('info', 'icon-sm')} <b>Demo mode:</b> no email service is configured on this server, so the code is shown here instead of being emailed:<span class="code">${esc(code)}</span></div>` : '';
}

/* ------------------------------ Verify email ------------------------------- */
function verify(data) {
  if (!data.email) return renderAuth('register');
  $('#app').innerHTML = shell(`
    <div class="steps" aria-label="Step 2 of 2"><i class="on"></i><i class="on"></i></div>
    <div class="mail-icon">${icon('mail', 'icon-lg')}</div>
    <h2>Check your email</h2>
    <p class="sub">We sent a 6-digit code to <b>${esc(data.email)}</b>. Enter it below to activate your account.</p>
    <form id="verify-form">
      <div class="form-error" role="alert"></div>
      ${otpMarkup()}
      <p class="small muted" id="expiry" style="margin-bottom:16px"></p>
      <div id="dev-code">${devCodeNotice(data.devCode)}</div>
      <button class="btn btn-primary btn-block" type="submit">Verify & create account</button>
    </form>
    <p class="auth-switch">Didn't get it? Check spam, or <button id="resend" disabled>Resend code</button></p>
    <p class="auth-switch" style="margin-top:8px"><button data-go="register" class="small">${icon('arrowLeft', 'icon-sm')} Use a different email</button></p>`);
  const form = $('#verify-form');
  const resendBtn = $('#resend');
  startExpiryTimer($('#expiry'), data.expiresInSeconds || 600);
  startResendTimer(resendBtn, data.resendInSeconds || 60);

  const submit = async code => {
    formError(form, '');
    const button = form.querySelector('[type="submit"]');
    if (button.disabled) return;
    const restore = busy(button, 'Verifying…');
    try {
      const result = await post('/api/auth/verify-email', { email: data.email, code });
      toast('Email verified. Welcome to Savant!');
      onAuthenticated(result.user, null, true);
    } catch (error) {
      restore();
      otp.error();
      formError(form, error.message);
      if (error.data && error.data.expired) otp.clear();
    }
  };
  const otp = bindOtp($('#otp'), submit);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const code = otp.value();
    if (code.length !== 6) { otp.error(); formError(form, 'Enter all 6 digits of the code.'); return; }
    submit(code);
  });
  resendBtn.addEventListener('click', () => resend(data, 'register', resendBtn, form));
  bindSwitches();
}

async function resend(data, purpose, button, form) {
  const restore = busy(button);
  try {
    const result = await post('/api/auth/resend-code', { email: data.email, purpose });
    restore();
    clearTimers();
    startExpiryTimer($('#expiry'), result.expiresInSeconds);
    startResendTimer(button, result.resendInSeconds);
    $('#dev-code').innerHTML = devCodeNotice(result.devCode);
    toast('A new code is on its way.');
  } catch (error) {
    restore();
    formError(form, error.message);
    if (error.data && error.data.retryAfter) startResendTimer(button, error.data.retryAfter);
  }
}

/* ----------------------------- Forgot password ----------------------------- */
function forgot({ email = '' } = {}) {
  const fields = [V.forms.login[0]];
  $('#app').innerHTML = shell(`
    <div class="mail-icon">${icon('key', 'icon-lg')}</div>
    <h2>Reset your password</h2><p class="sub">Enter your account email and we'll send you a reset code.</p>
    <form id="forgot-form">
      <div class="form-error" role="alert"></div>
      ${renderFields(fields, { email })}
      <div class="captcha-box" id="captcha"></div>
      <button class="btn btn-primary btn-block" type="submit">Send reset code</button>
    </form>
    <p class="auth-switch"><button data-go="login">${icon('arrowLeft', 'icon-sm')} Back to login</button></p>`);
  const captcha = mountCaptcha($('#captcha'));
  bindForm($('#forgot-form'), fields, {
    busyLabel: 'Sending…',
    async onSubmit(values) {
      const captchaToken = captcha.token();
      if (!captchaToken) throw new Error(captcha.ready ? 'Please tick “I’m not a robot” first.' : 'The security check is still loading.');
      try {
        const result = await post('/api/auth/forgot-password', { email: values.email, captchaToken });
        toast('If that email is registered, a code is on its way.');
        renderAuth('reset', result);
      } catch (error) { captcha.reset(); throw error; }
    }
  });
  bindSwitches();
}

/* ------------------------------ Reset password ----------------------------- */
function reset(data) {
  const fields = V.forms.resetPassword;
  $('#app').innerHTML = shell(`
    <div class="mail-icon">${icon('lock', 'icon-lg')}</div>
    <h2>Choose a new password</h2>
    <p class="sub">If <b>${esc(data.email)}</b> has an account, we've emailed it a 6-digit code.</p>
    <form id="reset-form">
      <div class="form-error" role="alert"></div>
      <div class="label" style="margin-bottom:6px">Reset code</div>
      ${otpMarkup()}
      <p class="small muted" id="expiry" style="margin-bottom:16px"></p>
      <div id="dev-code">${devCodeNotice(data.devCode)}</div>
      ${renderFields(fields)}
      <button class="btn btn-primary btn-block" type="submit">Update password</button>
    </form>
    <p class="auth-switch">No code? <button id="resend" disabled>Resend code</button></p>
    <p class="auth-switch" style="margin-top:8px"><button data-go="login" class="small">${icon('arrowLeft', 'icon-sm')} Back to login</button></p>`);
  const form = $('#reset-form');
  const otp = bindOtp($('#otp'), () => form.elements.password.focus());
  startExpiryTimer($('#expiry'), data.expiresInSeconds || 600);
  const resendBtn = $('#resend');
  startResendTimer(resendBtn, data.resendInSeconds || 60);
  resendBtn.addEventListener('click', () => resend(data, 'reset', resendBtn, form));
  bindForm(form, fields, {
    busyLabel: 'Updating…',
    async onSubmit(values) {
      const code = otp.value();
      if (code.length !== 6) { otp.error(); throw new Error('Enter the 6-digit code from your email.'); }
      try {
        await post('/api/auth/reset-password', { email: data.email, code, password: values.password, confirmPassword: values.confirmPassword });
      } catch (error) {
        otp.error();
        if (error.data && error.data.expired) otp.clear();
        throw error;
      }
      toast('Password updated. Log in with your new password.');
      renderAuth('login', { email: data.email });
    }
  });
  bindSwitches();
}

/** Buttons with data-go switch between auth views. */
function bindSwitches() {
  document.querySelectorAll('.auth [data-go]').forEach(button => {
    button.addEventListener('click', () => {
      const email = document.querySelector('.auth input[name="email"]')?.value || '';
      renderAuth(button.dataset.go, { email });
    });
  });
}

export { showErrors };
