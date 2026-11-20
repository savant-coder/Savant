/**
 * Floating Savant AI widget, bottom-right on every signed-in page except the
 * full /assistant page (and never on the sign-in screens: it is mounted by the
 * app shell only after login and removed on logout).
 *
 * States: closed (round launcher), open (panel), minimised (compact bar that
 * keeps the conversation). Uses the same chat component as the page.
 */
import { icon } from '../core/icons.js';
import { createChat } from './chat.js';

let host = null;
let chat = null;
let mode = 'closed';
const store = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch { /* storage blocked */ } }
};
const key = () => `sv-ai-widget:${window.__svUserId || ''}`;

function setMode(next) {
  mode = next;
  if (!host) return;
  host.dataset.mode = next;
  document.documentElement.classList.toggle('ai-open', next === 'open' && !host.hidden);
  host.querySelector('.ai-launcher').setAttribute('aria-expanded', String(next === 'open'));
  store.set(`${key()}:mode`, next === 'closed' ? '' : next);
  if (next === 'open') {
    if (!chat) {
      chat = createChat(host.querySelector('.ai-panel-body'), { variant: 'widget', onChange: ({ id }) => store.set(`${key()}:conversation`, id || '') });
      chat.open(store.get(`${key()}:conversation`));
    }
    setTimeout(() => chat && chat.focus(), 60);
  }
}

export function mountAssistantWidget() {
  if (host) return;
  host = document.createElement('div');
  host.className = 'ai-widget';
  host.dataset.mode = 'closed';
  host.innerHTML = `
    <button class="ai-launcher" type="button" aria-expanded="false" aria-controls="ai-panel" aria-label="Open Savant AI" data-w="toggle">
      ${icon('sparkles')}<span class="ai-launcher-label">Savant AI</span>
    </button>
    <section class="ai-panel" id="ai-panel" role="dialog" aria-label="Savant AI assistant">
      <header class="ai-panel-head">
        <button type="button" class="ai-panel-title" data-w="restore" aria-label="Savant AI">${icon('sparkles', 'icon-sm')}<span><b>Savant AI</b><small>Your Savant assistant</small></span></button>
        <div class="ai-panel-tools">
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-w="new" title="New conversation" aria-label="New conversation">${icon('plus', 'icon-sm')}</button>
          <a class="btn btn-ghost btn-icon btn-sm" href="#/assistant" data-w="expand" title="Open full page" aria-label="Open full page">${icon('layers', 'icon-sm')}</a>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-w="minimize" title="Minimise" aria-label="Minimise">${icon('chevronDown', 'icon-sm')}</button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-w="close" title="Close" aria-label="Close">${icon('x', 'icon-sm')}</button>
        </div>
      </header>
      <div class="ai-panel-body"></div>
    </section>`;
  document.body.append(host);
  document.documentElement.classList.add('has-ai-widget');
  host.addEventListener('click', event => {
    const el = event.target.closest('[data-w]');
    if (!el) return;
    const what = el.dataset.w;
    if (what === 'toggle') setMode(mode === 'open' ? 'closed' : 'open');
    else if (what === 'restore') setMode('open');
    else if (what === 'minimize') setMode(mode === 'minimized' ? 'open' : 'minimized');
    else if (what === 'close') setMode('closed');
    else if (what === 'new' && chat && !chat.busy) { store.set(`${key()}:conversation`, ''); chat.open(null); chat.focus(); }
    else if (what === 'expand') {
      event.preventDefault();
      const id = chat && chat.conversationId;
      setMode('closed');
      location.hash = id ? `#/assistant/${id}` : '#/assistant';
    }
  });
  host.addEventListener('keydown', event => {
    if (event.key === 'Escape' && mode === 'open' && !document.querySelector('.modal')) { event.stopPropagation(); setMode('minimized'); host.querySelector('.ai-launcher').focus(); }
  });
  const saved = store.get(`${key()}:mode`);
  if (saved === 'open' || saved === 'minimized') setMode(saved);
}

/** Hide the widget on the full assistant page; show it elsewhere. */
let lastRoute = '';
export function syncAssistantWidget(route) {
  if (!host) return;
  host.hidden = route === 'assistant';
  document.documentElement.classList.toggle('ai-open', mode === 'open' && !host.hidden);
  // The page and the widget share history: refresh when coming back from the page.
  if (lastRoute === 'assistant' && route !== 'assistant' && chat && !chat.busy) chat.open(store.get(`${key()}:conversation`) || chat.conversationId);
  lastRoute = route;
}

export function unmountAssistantWidget() {
  if (chat) chat.destroy();
  if (host) host.remove();
  chat = null; host = null; mode = 'closed';
  document.documentElement.classList.remove('has-ai-widget', 'ai-open');
}
