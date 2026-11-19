/**
 * Application entry point: boots the session, renders the shell (sidebar +
 * top bar), routes between pages with the URL hash (so Back/Forward and
 * refresh work) and hosts global features such as the theme toggle and the
 * Ctrl/Cmd + K command palette.
 */
import { $, $$, esc, initials, prefs, debounce, money } from './core/dom.js';
import { icon } from './core/icons.js';
import { get, post, setUnauthorizedHandler } from './core/api.js';
import { toast, openModal, skeletonPage } from './core/ui.js';
import { state } from './core/state.js';
import { initAuth, renderAuth } from './pages/auth.js';
import { modules, routeToKind, kindLabel, kindIcon, kindRoute } from './modules.js';
import { preloader, scrollIndicator, revealWords, roll } from './core/motion.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderListings } from './pages/listings.js';
import { renderCommons } from './pages/commons.js';
import { renderMoney } from './pages/money.js';
import { renderInbox } from './pages/inbox.js';
import { renderSaved } from './pages/saved.js';
import { renderProfile } from './pages/profile.js';
import { renderAdmin } from './pages/admin.js';

/* --------------------------------- Routes --------------------------------- */
/** Routes that are not listing modules but still carry a module colour. */
const NAV_KIND = { commons: 'posts', money: 'transactions' };

const NAV = [
  { section: 'Workspace' },
  { route: 'dashboard', label: 'Dashboard', icon: 'home' },
  { route: 'inbox', label: 'Inbox', icon: 'inbox', badge: 'inbox' },
  { route: 'saved', label: 'Saved', icon: 'bookmark' },
  { section: 'Earn & grow' },
  ...Object.values(modules).map(m => ({ route: m.route, label: m.title, icon: m.icon })),
  { route: 'commons', label: 'The Commons', icon: 'message' },
  { section: 'Manage' },
  { route: 'money', label: 'Money Matters', icon: 'wallet' },
  { route: 'profile', label: 'Profile & Security', icon: 'user' },
  { route: 'admin', label: 'Admin', icon: 'shield', admin: true }
];

const PAGES = {
  dashboard: renderDashboard,
  inbox: renderInbox,
  saved: renderSaved,
  commons: renderCommons,
  money: renderMoney,
  profile: renderProfile,
  admin: renderAdmin
};

const currentRoute = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || 'dashboard');
export const navigate = route => { if (currentRoute() === route) renderRoute(); else location.hash = `#/${route}`; };

/* --------------------------------- Theme ---------------------------------- */
function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  prefs.set('theme', next);
  $$('[data-action="theme"]').forEach(b => { b.innerHTML = icon(next === 'dark' ? 'sun' : 'moon'); });
}

/* --------------------------------- Shell ---------------------------------- */
function renderShell() {
  const u = state.user;
  $('#app').innerHTML = `<div class="shell">
    <aside class="sidebar" id="sidebar" aria-label="Main navigation">
      <div class="brand"><span class="brand-mark">S</span>Savant</div>
      <nav class="nav" id="nav"></nav>
      <div class="sidebar-foot">
        <div class="user-chip">
          <a href="#/profile" class="avatar" aria-label="Your profile">${esc(initials(u.name))}</a>
          <div class="meta"><div class="name">${esc(u.name)}</div><div class="email">${esc(u.email)}</div></div>
          <button class="btn btn-ghost btn-icon btn-sm" data-action="logout" title="Log out" aria-label="Log out">${icon('logout')}</button>
        </div>
      </div>
    </aside>
    <div class="scrim" id="scrim" data-action="close-menu"></div>
    <div class="main">
      <header class="topbar">
        <button class="btn btn-ghost btn-icon menu-toggle" data-action="menu" aria-label="Open menu">${icon('menu')}</button>
        <button class="search-trigger" data-action="palette" aria-label="Search everything">${icon('search')}<span>Search gigs, items, people…</span><kbd>Ctrl K</kbd></button>
        <div class="topbar-actions">
          <button class="btn btn-ghost btn-icon" data-action="theme" aria-label="Toggle dark mode" title="Toggle dark mode">${icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon')}</button>
          <a class="btn btn-ghost btn-icon" href="#/inbox" aria-label="Inbox" title="Inbox">${icon('inbox')}</a>
          <button class="btn btn-ink" data-action="quick-create">${icon('plus', 'icon-sm')}<span class="hide-sm">Create</span></button>
        </div>
      </header>
      <main class="content" id="content" tabindex="-1"></main>
    </div>
  </div>`;
  renderNav();
}

function renderNav() {
  const nav = $('#nav');
  if (!nav) return;
  const route = currentRoute();
  nav.innerHTML = NAV.filter(n => !n.admin || state.user.role === 'admin').map(n => n.section
    ? `<div class="nav-label">${n.section}</div>`
    : `<a href="#/${n.route}" class="${route === n.route ? 'active' : ''}" ${routeToKind[n.route] || NAV_KIND[n.route] ? `data-kind="${routeToKind[n.route] || NAV_KIND[n.route]}"` : ''} ${route === n.route ? 'aria-current="page"' : ''}>${icon(n.icon)}${roll(n.label)}${n.badge && state.badges[n.badge] ? `<span class="count">${state.badges[n.badge]}</span>` : ''}</a>`
  ).join('');
}

/** Refresh the unread inbox badge; notify when new requests arrive. */
export async function refreshBadges({ notify = false } = {}) {
  try {
    const { pending } = await get('/api/inbox/count');
    if (notify && pending > state.badges.inbox) toast(`You have ${pending - state.badges.inbox} new request${pending - state.badges.inbox === 1 ? '' : 's'} in your Inbox.`);
    state.badges.inbox = pending;
    renderNav();
  } catch { /* offline or logged out: keep the old badge */ }
}

let badgeTimer;
function startBadgePolling() {
  clearInterval(badgeTimer);
  badgeTimer = setInterval(() => { if (state.user && !document.hidden) refreshBadges({ notify: true }); }, 30000);
}

let renderToken = 0;
async function renderRoute() {
  if (!state.user) return;
  const route = currentRoute();
  const content = $('#content');
  if (!content) return;
  if (route === 'admin' && state.user.role !== 'admin') { location.hash = '#/dashboard'; return; }
  renderNav();
  closeMenu();
  refreshBadges();
  const token = ++renderToken;
  content.innerHTML = skeletonPage();
  const kind = routeToKind[route];
  const page = kind ? ctx => renderListings(kind, ctx) : PAGES[route];
  if (!page) { location.hash = '#/dashboard'; return; }
  try {
    const node = document.createElement('div');
    node.className = 'view-enter';
    if (kind || NAV_KIND[route]) node.dataset.kind = kind || NAV_KIND[route];
    await page({ el: node, navigate, refreshBadges, isCurrent: () => token === renderToken });
    if (token !== renderToken) return; // user navigated away while loading
    content.replaceChildren(node);
    revealWords(node, '.page-head h1, .welcome h1, [data-reveal]');
    document.title = `${NAV.find(n => n.route === route)?.label || 'Savant'} · Savant`;
    window.scrollTo({ top: 0 });
  } catch (error) {
    if (token !== renderToken) return;
    content.innerHTML = `<div class="notice danger">${icon('alert')}<span>${esc(error.message)}</span></div>
      <button class="btn mt" data-action="reload">${icon('refresh', 'icon-sm')}Try again</button>`;
  }
}

/* ------------------------------ Mobile menu ------------------------------- */
function openMenu() { $('#sidebar')?.classList.add('open'); $('#scrim')?.classList.add('show'); }
function closeMenu() { $('#sidebar')?.classList.remove('open'); $('#scrim')?.classList.remove('show'); }

/* ------------------------------ Quick create ------------------------------ */
function quickCreate() {
  const options = [
    ...Object.entries(modules).map(([kind, m]) => ({ kind, route: m.route, label: m.addLabel, icon: m.icon, sub: m.title })),
    { kind: 'posts', route: 'commons', label: 'Start a discussion', icon: 'message', sub: 'The Commons' },
    { kind: 'transactions', route: 'money', label: 'Log a transaction', icon: 'wallet', sub: 'Money Matters' }
  ];
  openModal({
    title: 'Create something new',
    subtitle: 'Pick what you want to add.',
    body: `<div class="grid grid-2">${options.map(o => `<button class="quick-link" style="text-align:left" data-create="${o.kind}" data-route="${o.route}">
        <span class="stat-icon">${icon(o.icon)}</span><b>${esc(o.label)}</b><span>${esc(o.sub)}</span></button>`).join('')}</div>`,
    onMount(el, close) {
      el.addEventListener('click', event => {
        const button = event.target.closest('[data-create]');
        if (!button) return;
        close();
        // Navigate, then ask the page to open its create form.
        sessionStorage.setItem('os-open-create', button.dataset.create);
        navigate(button.dataset.route);
      });
    }
  });
}

/* ---------------------------- Command palette ----------------------------- */
function openPalette() {
  if ($('.palette')) return;
  const pages = NAV.filter(n => n.route && (!n.admin || state.user.role === 'admin'));
  let items = [];
  let active = 0;
  let controller;
  const { el, close } = openModal({
    className: 'palette',
    body: '',
    onMount(modal) {
      modal.innerHTML = `<div class="palette-input">${icon('search')}<input id="palette-q" placeholder="Search listings, posts, pages…" autocomplete="off" aria-label="Search"><kbd>Esc</kbd></div>
        <div class="palette-results" id="palette-results" role="listbox"></div>
        <div class="palette-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> navigate</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div>`;
    }
  });
  const input = $('#palette-q', el);
  const results = $('#palette-results', el);

  const draw = groups => {
    items = groups.flatMap(g => g.items);
    active = Math.min(active, Math.max(0, items.length - 1));
    let i = -1;
    results.innerHTML = items.length ? groups.filter(g => g.items.length).map(g => `<div class="palette-group">${g.title}</div>${g.items.map(item => {
      i += 1;
      return `<div class="palette-item ${i === active ? 'active' : ''}" data-index="${i}" role="option">
        <span class="list-icon">${icon(item.icon)}</span><div class="grow"><div class="title">${esc(item.title)}</div><div class="tiny muted">${esc(item.sub || '')}</div></div>${item.right ? `<span class="small muted">${esc(item.right)}</span>` : ''}</div>`;
    }).join('')}`).join('') : `<div class="empty" style="border:0">${icon('search')}<h3>No results</h3><p>Try another word.</p></div>`;
  };
  const pageItems = q => pages.filter(p => p.label.toLowerCase().includes(q)).map(p => ({ title: p.label, sub: 'Go to page', icon: p.icon, go: () => navigate(p.route) }));

  const search = debounce(async q => {
    controller?.abort();
    controller = new AbortController();
    const groups = [{ title: 'Pages', items: pageItems(q.toLowerCase()) }];
    if (q.length >= 2) {
      try {
        const { results: found } = await get(`/api/search?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        groups.push({
          title: 'Results',
          items: found.map(r => ({
            title: r.title || r.name || r.category, sub: `${kindLabel[r.kind]} · ${r.owner_name || ''}`, icon: kindIcon[r.kind],
            right: r.budget ?? r.price ?? r.rate ?? r.stipend ?? r.prize ?? r.amount ? money(r.budget ?? r.price ?? r.rate ?? r.stipend ?? r.prize ?? r.amount) : '',
            go: () => { sessionStorage.setItem('os-highlight', r.id); navigate(kindRoute[r.kind]); }
          }))
        });
      } catch (error) { if (error.name === 'AbortError') return; }
    }
    draw(groups);
  }, 160);

  draw([{ title: 'Pages', items: pageItems('') }]);
  input.addEventListener('input', () => { active = 0; search(input.value.trim()); });
  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); active = Math.min(items.length - 1, active + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); active = Math.max(0, active - 1); }
    else if (event.key === 'Enter') { event.preventDefault(); if (items[active]) { close(); items[active].go(); } return; }
    else return;
    $$('.palette-item', results).forEach((n, i) => n.classList.toggle('active', i === active));
    $('.palette-item.active', results)?.scrollIntoView({ block: 'nearest' });
  });
  results.addEventListener('click', event => {
    const row = event.target.closest('[data-index]');
    if (row) { close(); items[Number(row.dataset.index)].go(); }
  });
}

/* ------------------------------ Global events ----------------------------- */
async function logout() {
  try { await post('/api/auth/logout'); } catch { /* session may already be gone */ }
  state.user = null;
  clearInterval(badgeTimer);
  history.replaceState(null, '', location.pathname);
  renderAuth('login');
  toast('You have been logged out.');
}

document.addEventListener('click', event => {
  // Any navigation tap closes the mobile menu, even when it targets the current page.
  if (event.target.closest('.nav a')) closeMenu();
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action) return;
  ({
    theme: toggleTheme,
    logout,
    menu: openMenu,
    'close-menu': closeMenu,
    palette: openPalette,
    'quick-create': quickCreate,
    reload: renderRoute
  }[action] || (() => {}))();
});

document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && state.user) { event.preventDefault(); openPalette(); }
  if (event.key === '/' && state.user && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && !$('.modal')) { event.preventDefault(); openPalette(); }
});

window.addEventListener('hashchange', renderRoute);

/* ---------------------------------- Boot ---------------------------------- */
function enterApp(user, previousLoginAt, isNew) {
  state.user = user;
  if (!location.hash || location.hash === '#/') history.replaceState(null, '', '#/dashboard');
  renderShell();
  renderRoute();
  startBadgePolling();
  if (isNew) sessionStorage.setItem('os-new-user', '1');
  if (previousLoginAt) sessionStorage.setItem('os-prev-login', previousLoginAt);
}

export function updateUser(user) {
  state.user = user;
  const chip = $('.user-chip');
  if (chip) {
    chip.querySelector('.name').textContent = user.name;
    chip.querySelector('.avatar').textContent = initials(user.name);
  }
}

async function boot() {
  initAuth(enterApp);
  const oauthParams = new URLSearchParams(location.search);
  const googleVerify = oauthParams.get('googleVerify') === '1' ? {
    email: oauthParams.get('email') || '',
    expiresInSeconds: Number(oauthParams.get('seconds')) || 600,
    resendInSeconds: Number(oauthParams.get('resend')) || 60,
    devCode: oauthParams.get('devCode') || ''
  } : null;
  const googleResult = oauthParams.get('google');
  const googleError = oauthParams.get('authError');
  const googleMessages = {
    google_state: 'Google sign-in expired or could not be verified. Please try again.',
    google_invalid: 'Google could not verify this sign-in. Please try again.',
    google_existing: 'If you already have a Savant account with this email, sign in first and link Google in Profile & Security.',
    google_link: 'Google could not be linked. Sign in again and retry from Profile & Security.'
  };
  if (oauthParams.size) history.replaceState(null, '', location.pathname + location.hash);
  setUnauthorizedHandler(() => {
    if (!state.user) return;
    state.user = null;
    renderAuth('login');
    toast('Your session has ended. Please log in again.', 'error');
  });
  scrollIndicator();
  const intro = preloader();
  // Free hosting tiers sleep when idle; tell people why the first load is slow.
  const waking = setTimeout(() => {
    if (!state.config.loaded) $('#app').innerHTML = `<div class="auth-panel" style="min-height:100vh"><div class="stack" style="align-items:center;text-align:center">
      <span class="spinner" style="width:22px;height:22px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:spin .7s linear infinite"></span>
      <h2>Waking up the server…</h2><p class="muted">The free hosting plan sleeps when idle. This can take up to a minute.</p></div></div>`;
  }, 3500);
  try {
    state.config = { ...(await get('/api/config')), loaded: true };
    const { user } = await get('/api/auth/me');
    clearTimeout(waking);
    await intro;
    if (user) {
      enterApp(user);
      if (googleResult === 'linked') toast('Google account linked successfully.');
      if (googleError) toast(googleMessages[googleError] || 'Google sign-in failed. Please try again.', 'error');
      return;
    }
  } catch (error) {
    clearTimeout(waking);
    $('#app').innerHTML = `<div class="content"><div class="notice danger">${icon('alert')}<span>Could not reach the server: ${esc(error.message)}</span></div></div>`;
    return;
  }
  if (googleVerify) renderAuth('verify', { ...googleVerify, googleVerification: true });
  else renderAuth('login');
  if (googleError) toast(googleMessages[googleError] || 'Google sign-in failed. Please try again.', 'error');
}

boot();
