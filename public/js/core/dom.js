/**
 * DOM and formatting helpers used across the app.
 */
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Escape any value for safe insertion into HTML (prevents XSS). */
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
export const money = n => `₹${inr.format(Number(n || 0))}`;
export const compactMoney = n => {
  const v = Number(n || 0);
  if (v >= 1e7) return `₹${(v / 1e7).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (v >= 1e5) return `₹${(v / 1e5).toFixed(1).replace(/\.0$/, '')}L`;
  if (v >= 1e3) return `₹${(v / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
  return `₹${inr.format(v)}`;
};

export const initials = name => String(name || '?').trim().split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase();

/** Parse 'YYYY-MM-DD' as a local date (avoids the UTC off-by-one bug). */
export const parseDate = value => {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) { const [y, m, d] = value.split('-').map(Number); return new Date(y, m - 1, d); }
  return new Date(value);
};
export const formatDate = (value, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => {
  const d = parseDate(value);
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-IN', opts) : '';
};
export const formatDateTime = value => {
  const d = new Date(value);
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};

/** "3 days left", "Due today", "Closed" for deadlines. */
export function daysLeft(value) {
  const d = parseDate(value);
  if (!d) return { text: '', tone: '' };
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((d - today) / 86400000);
  if (diff < 0) return { text: 'Closed', tone: 'danger', days: diff };
  if (diff === 0) return { text: 'Due today', tone: 'danger', days: 0 };
  if (diff <= 7) return { text: `${diff} day${diff === 1 ? '' : 's'} left`, tone: 'warning', days: diff };
  return { text: `${diff} days left`, tone: 'info', days: diff };
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function timeAgo(value) {
  const seconds = Math.round((new Date(value) - Date.now()) / 1000);
  const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [unit, s] of units) if (Math.abs(seconds) >= s) return rtf.format(Math.round(seconds / s), unit);
  return 'just now';
}

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/** Simple browser-side storage that never throws (private mode, blocked storage). */
export const prefs = {
  get(key, fallback) { try { const v = localStorage.getItem(`os-${key}`); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(`os-${key}`, JSON.stringify(value)); } catch { /* ignore */ } }
};

/** Pluralise: plural(3, 'item') -> "3 items". */
export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
