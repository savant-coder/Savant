/**
 * Reusable UI primitives: toasts, modals (with focus trap and Esc to close),
 * confirmation dialogs, loading buttons, skeletons and empty states.
 */
import { $, esc } from './dom.js';
import { icon } from './icons.js';

/* --------------------------------- Toasts --------------------------------- */
export function toast(message, type = 'success') {
  let root = $('#toasts');
  if (!root) { root = document.createElement('div'); root.id = 'toasts'; root.className = 'toasts'; root.setAttribute('aria-live', 'polite'); document.body.append(root); }
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.setAttribute('role', type === 'error' ? 'alert' : 'status');
  node.innerHTML = `${icon(type === 'error' ? 'alert' : 'checkCircle')}<span>${esc(message)}</span>`;
  root.append(node);
  setTimeout(() => { node.classList.add('leaving'); node.addEventListener('animationend', () => node.remove(), { once: true }); }, type === 'error' ? 4800 : 3200);
}

/* --------------------------------- Modals --------------------------------- */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
let openCount = 0;

/**
 * Open a modal. Returns { el, close }. `onMount(el, close)` runs once the
 * content is in the DOM so callers can attach listeners.
 */
export function openModal({ title, subtitle = '', body, wide = false, className = '', onMount, onClose, labelledBy } = {}) {
  const previousFocus = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const titleId = labelledBy || `modal-title-${Date.now()}`;
  backdrop.innerHTML = `<div class="modal ${wide ? 'wide' : ''} ${className}" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
    ${title !== undefined ? `<div class="modal-head"><div><h2 id="${titleId}">${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div>
    <button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="Close">${icon('x')}</button></div>` : ''}
    <div class="modal-body">${body}</div></div>`;
  document.body.append(backdrop);
  openCount += 1;
  document.body.style.overflow = 'hidden';

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    backdrop.classList.add('closing');
    setTimeout(() => {
      backdrop.remove();
      openCount -= 1;
      if (!openCount) document.body.style.overflow = '';
      if (previousFocus && previousFocus.focus) previousFocus.focus();
      onClose && onClose();
    }, 140);
  }
  function onKey(event) {
    if (event.key === 'Escape') { event.stopPropagation(); close(); }
    if (event.key === 'Tab') { // keep focus inside the dialog
      const items = [...backdrop.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }
  document.addEventListener('keydown', onKey, true);
  backdrop.addEventListener('mousedown', event => { if (event.target === backdrop) close(); });
  backdrop.addEventListener('click', event => { if (event.target.closest('[data-close]')) close(); });

  const el = backdrop.querySelector('.modal');
  onMount && onMount(el, close);
  requestAnimationFrame(() => {
    // Do not steal focus if the user (or a test) already moved into the dialog.
    if (el.contains(document.activeElement)) return;
    const target = el.querySelector('[autofocus]') || el.querySelector('input:not([type="hidden"]), textarea, select') || el.querySelector(FOCUSABLE);
    target && target.focus();
  });
  return { el, close };
}

/** Promise-based replacement for window.confirm with optional typed confirmation. */
export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise(resolve => {
    let answered = false;
    openModal({
      title,
      body: `<p class="muted">${esc(message)}</p>
        <div class="modal-foot" style="margin-top:20px"><button class="btn" data-close>Cancel</button>
        <button class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" data-confirm autofocus>${esc(confirmLabel)}</button></div>`,
      onMount(el, close) {
        el.querySelector('[data-confirm]').addEventListener('click', () => { answered = true; resolve(true); close(); });
      },
      onClose() { if (!answered) resolve(false); }
    });
  });
}

/* -------------------------------- Helpers --------------------------------- */
/** Put a button into a loading state; returns a function that restores it. */
export function busy(button, label) {
  if (!button) return () => {};
  const original = button.innerHTML;
  const width = button.offsetWidth;
  button.disabled = true;
  button.style.minWidth = `${width}px`;
  button.innerHTML = `<span class="spinner"></span>${label ? `<span>${esc(label)}</span>` : ''}`;
  return () => { button.disabled = false; button.innerHTML = original; button.style.minWidth = ''; };
}

export const skeletonCards = (n = 6) => `<div class="cards">${Array.from({ length: n }, () => '<div class="skeleton sk-card"></div>').join('')}</div>`;

export const skeletonPage = () => `<div class="skeleton" style="height:28px;width:240px;margin-bottom:10px"></div>
  <div class="skeleton" style="height:16px;width:360px;margin-bottom:26px"></div>${skeletonCards(6)}`;

export function emptyState({ iconName = 'layers', title, text = '', action = '' }) {
  return `<div class="empty">${icon(iconName)}<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${action}</div>`;
}

export function badge(text, tone = '') {
  return `<span class="badge ${tone}">${esc(text)}</span>`;
}

/** Status -> colour mapping used for listing and request statuses. */
export function statusBadge(status) {
  const tone = {
    Open: 'success', Available: 'success', Approved: 'success', Accepted: 'success',
    Pending: 'warning', Completed: 'info', Sold: 'info', Closed: '', Archived: '',
    Rejected: 'danger', Declined: 'danger', Withdrawn: ''
  }[status] ?? '';
  return `<span class="badge ${tone}"><span class="dot"></span>${esc(status)}</span>`;
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied to clipboard.'); }
  catch { toast('Copy failed. Select the text and copy it manually.', 'error'); }
}
