/**
 * Google reCAPTCHA v2 ("I'm not a robot") loader and widget wrapper.
 * The script is loaded once, on demand, the first time an auth form needs it.
 */
import { esc } from './dom.js';
import { icon } from './icons.js';
import { state } from './state.js';

let loader = null;

function loadScript() {
  if (window.grecaptcha && window.grecaptcha.render) return Promise.resolve();
  if (loader) return loader;
  loader = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('reCAPTCHA is taking too long to load. Check your connection or ad blocker.')), 15000);
    window.__onRecaptchaLoad = () => { clearTimeout(timer); resolve(); };
    const script = document.createElement('script');
    script.src = 'https://www.google.com/recaptcha/api.js?onload=__onRecaptchaLoad&render=explicit';
    script.async = true;
    script.onerror = () => { clearTimeout(timer); reject(new Error('reCAPTCHA could not be loaded. Disable content blockers and reload.')); };
    document.head.append(script);
  }).catch(error => { loader = null; throw error; });
  return loader;
}

/**
 * Render a widget into `holder`. Returns { token(), reset(), ready }.
 * The widget re-renders automatically when the theme changes.
 */
export function mountCaptcha(holder) {
  let widgetId = null;
  const widget = {
    token: () => (window.grecaptcha && widgetId !== null ? window.grecaptcha.getResponse(widgetId) : ''),
    reset: () => { if (window.grecaptcha && widgetId !== null) window.grecaptcha.reset(widgetId); },
    get ready() { return widgetId !== null; }
  };
  if (!state.config.recaptchaSiteKey) {
    holder.innerHTML = `<div class="notice warning">${icon('alert')}<span>CAPTCHA is not configured on this server. Set <b>RECAPTCHA_SITE_KEY</b> and <b>RECAPTCHA_SECRET_KEY</b>.</span></div>`;
    return widget;
  }
  holder.innerHTML = '<div class="loading"><span class="spinner" style="width:16px;height:16px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:spin .7s linear infinite"></span>Loading security check…</div>';
  loadScript().then(() => {
    if (!holder.isConnected) return;
    holder.innerHTML = '';
    const target = document.createElement('div');
    holder.append(target);
    widgetId = window.grecaptcha.render(target, {
      sitekey: state.config.recaptchaSiteKey,
      theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
    });
  }).catch(error => {
    if (holder.isConnected) holder.innerHTML = `<div class="notice danger">${icon('alert')}<span>${esc(error.message)}</span></div>`;
  });
  return widget;
}
