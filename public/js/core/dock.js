/**
 * Savant's navigation: a floating "dock" on the left edge instead of the
 * usual full-height sidebar, plus "Atlas", a full-screen launcher.
 *
 *  - Dock: one icon per destination, tinted with that module's colour. Icons
 *    magnify as the pointer passes (closest icon grows most), a liquid
 *    highlight slides to the active page, and a label pops out with the
 *    page's name, unread count and keyboard shortcut.
 *  - Atlas: opened from the dock's logo button, the M key, or "All" on
 *    phones. Every destination as a tile with a one-line description and
 *    live counts; type to filter, arrow keys to move, Enter to open.
 *  - Phones: the dock becomes a bottom bar with the main destinations.
 *
 * Everything is keyboard reachable and respects prefers-reduced-motion.
 */
import { esc } from './dom.js';
import { icon } from './icons.js';
import { reducedMotion } from './motion.js';

let host = null;
let items = [];
let options = {};

/** Shortcut letters (G then key) for each route, shown in the labels. */
const SHORTCUT = { dashboard: 'D', inbox: 'I', saved: 'S', gigs: 'G', bazaar: 'B', tutors: 'T', opportunities: 'O', competitions: 'C', startups: 'U', money: 'M', profile: 'P', commons: 'H' };
/** Destinations shown in the phone bottom bar (the rest live in Atlas). */
const MOBILE = ['dashboard', 'inbox', 'messages', 'assistant'];

const count = (n, badges) => (n.badge && badges[n.badge]) || 0;

/**
 * Render the dock into `container`.
 *   nav:     NAV array from app.js ({ section } or { route, label, icon, badge, kind, desc })
 *   user:    current user (name, email, avatar html)
 *   avatar:  avatar markup
 */
export function renderDock(container, { nav, avatarHtml, user, onLogout }) {
  options = { nav, user, onLogout };
  items = nav;
  container.innerHTML = `
    <nav class="dock" id="dock" aria-label="Main navigation">
      <button type="button" class="dock-logo" data-atlas title="All of Savant (M)" aria-label="Open all destinations">
        <span class="dock-logo-mark">S</span>
      </button>
      <div class="dock-rail" id="dock-rail" role="list">
        <span class="dock-blob" aria-hidden="true"></span>
        ${nav.map(n => n.section
          ? '<span class="dock-sep" aria-hidden="true"></span>'
          : `<a class="dock-item" role="listitem" href="#/${n.route}" data-route="${n.route}" ${n.kind ? `data-kind="${n.kind}"` : ''} aria-label="${esc(n.label)}">
              <span class="dock-icon">${icon(n.icon)}</span>
              <span class="dock-badge" aria-hidden="true"></span>
              <span class="dock-label" aria-hidden="true"><b>${esc(n.label)}</b><em class="dock-count"></em>${SHORTCUT[n.route] ? `<kbd>G</kbd><kbd>${SHORTCUT[n.route]}</kbd>` : ''}</span>
            </a>`).join('')}
      </div>
      <div class="dock-foot">
        <a class="dock-item dock-me" href="#/profile" data-route="profile-me" aria-label="Your profile: ${esc(user.name)}">
          <span class="dock-avatar">${avatarHtml}</span>
          <span class="dock-label" aria-hidden="true"><b>${esc(user.name)}</b><small>${esc(user.email)}</small></span>
        </a>
        <button type="button" class="dock-item dock-logout" data-action="logout" aria-label="Log out">
          <span class="dock-icon">${icon('logout')}</span>
          <span class="dock-label" aria-hidden="true"><b>Log out</b></span>
        </button>
      </div>
    </nav>
    <nav class="tabbar" aria-label="Quick navigation">
      ${MOBILE.map(r => nav.find(n => n.route === r)).filter(Boolean).map(n => `<a class="tab-item" href="#/${n.route}" data-route="${n.route}" ${n.kind ? `data-kind="${n.kind}"` : ''}>
        <span class="tab-icon">${icon(n.icon)}<span class="dock-badge" aria-hidden="true"></span></span><span class="tab-text">${esc(n.short || n.label)}</span></a>`).join('')}
      <button type="button" class="tab-item" data-atlas aria-label="All destinations"><span class="tab-icon">${icon('grid')}</span><span class="tab-text">All</span></button>
    </nav>`;
  host = container;
  bindMagnify(container.querySelector('.dock'));
  container.addEventListener('click', event => {
    if (event.target.closest('[data-atlas]')) openAtlas();
  });
}

/** Update the active item, the sliding highlight and the unread badges. */
export function updateDock(route, badges = {}) {
  if (!host) return;
  for (const el of host.querySelectorAll('[data-route]')) {
    const r = el.dataset.route;
    const active = r === route || (r === 'profile-me' && route === 'profile');
    el.classList.toggle('active', active);
    if (active) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    const n = items.find(x => x.route === r);
    const c = n ? count(n, badges) : 0;
    const badge = el.querySelector('.dock-badge');
    if (badge) badge.textContent = c ? (c > 99 ? '99+' : String(c)) : '';
    const label = el.querySelector('.dock-count');
    if (label) label.textContent = c ? `${c} new` : '';
  }
  placeBlob();
}

/** Move the liquid highlight behind the active dock item. */
function placeBlob() {
  const rail = host && host.querySelector('#dock-rail');
  if (!rail) return;
  const blob = rail.querySelector('.dock-blob');
  const active = rail.querySelector('.dock-item.active');
  if (!active) { blob.style.opacity = '0'; return; }
  const r = active.getBoundingClientRect(), base = rail.getBoundingClientRect();
  blob.style.opacity = '1';
  blob.style.setProperty('--y', `${r.top - base.top + r.height / 2}px`);
  blob.style.setProperty('--blob-mod', getComputedStyle(active).getPropertyValue('--mod') || 'var(--accent)');
}

/**
 * Dock magnification: each icon grows with how close the pointer is (a smooth
 * cosine falloff over ~2.5 icons), and neighbours make room for it.
 */
function bindMagnify(dock) {
  if (!dock) return;
  const all = () => [...dock.querySelectorAll('.dock-rail .dock-item')];
  let raf = 0, y = null;
  const apply = () => {
    raf = 0;
    for (const el of all()) {
      let mag = 1;
      if (y !== null) {
        const r = el.getBoundingClientRect();
        const d = Math.abs(y - (r.top + r.height / 2));
        const reach = 120;
        if (d < reach) mag = 1 + 0.38 * (0.5 + 0.5 * Math.cos(Math.PI * d / reach));
      }
      el.style.setProperty('--mag', mag.toFixed(3));
    }
    placeBlob();
  };
  dock.addEventListener('pointermove', e => {
    if (reducedMotion() || e.pointerType === 'touch') return;
    y = e.clientY;
    if (!raf) raf = requestAnimationFrame(apply);
  });
  dock.addEventListener('pointerleave', () => { y = null; if (!raf) raf = requestAnimationFrame(apply); setTimeout(placeBlob, 260); });
  addEventListener('resize', () => placeBlob());
}

/* ---------------------------------- Atlas ---------------------------------- */
let atlas = null;

export function openAtlas() {
  if (atlas || !options.nav) return;
  const badges = options.badges ? options.badges() : {};
  const groups = [];
  for (const n of options.nav) {
    if (n.section) groups.push({ title: n.section, items: [] });
    else if (groups.length) groups[groups.length - 1].items.push(n);
  }
  const previous = document.activeElement;
  atlas = document.createElement('div');
  atlas.className = 'atlas';
  atlas.setAttribute('role', 'dialog');
  atlas.setAttribute('aria-modal', 'true');
  atlas.setAttribute('aria-label', 'All of Savant');
  let index = 0;
  atlas.innerHTML = `
    <div class="atlas-inner">
      <div class="atlas-head">
        <div><span class="eyebrow">Atlas</span><h2>Where to?</h2></div>
        <label class="atlas-search">${icon('search')}<input id="atlas-q" type="search" placeholder="Type to filter…" autocomplete="off" aria-label="Filter destinations"></label>
        <button type="button" class="btn btn-ghost btn-icon" data-close aria-label="Close">${icon('x')}</button>
      </div>
      <div class="atlas-groups">
        ${groups.map(g => `<section class="atlas-group"><h3>${esc(g.title)}</h3><div class="atlas-grid">
          ${g.items.map(n => {
            const c = count(n, badges);
            return `<a class="atlas-tile" href="#/${n.route}" data-route="${n.route}" ${n.kind ? `data-kind="${n.kind}"` : ''} data-text="${esc(`${n.label} ${n.desc || ''}`.toLowerCase())}">
              <span class="atlas-icon">${icon(n.icon)}</span>
              <span class="atlas-text"><b>${esc(n.label)}</b><small>${esc(n.desc || '')}</small></span>
              ${c ? `<span class="atlas-count">${c}</span>` : ''}
              ${SHORTCUT[n.route] ? `<span class="atlas-keys"><kbd>G</kbd><kbd>${SHORTCUT[n.route]}</kbd></span>` : ''}
            </a>`;
          }).join('')}</div></section>`).join('')}
      </div>
      <p class="atlas-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span><span><kbd>M</kbd> open Atlas from anywhere</span></p>
    </div>`;
  document.body.append(atlas);
  document.documentElement.classList.add('atlas-open');
  const input = atlas.querySelector('#atlas-q');
  const visible = () => [...atlas.querySelectorAll('.atlas-tile:not([hidden])')];
  const highlight = () => visible().forEach((t, i) => t.classList.toggle('focus', i === index));
  requestAnimationFrame(() => { atlas.classList.add('in'); input.focus(); highlight(); });

  const close = () => {
    if (!atlas) return;
    const el = atlas;
    atlas = null;
    el.classList.remove('in');
    document.documentElement.classList.remove('atlas-open');
    document.removeEventListener('keydown', onKey, true);
    setTimeout(() => el.remove(), reducedMotion() ? 0 : 260);
    if (previous && previous.focus) previous.focus();
  };
  const onKey = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    const list = visible();
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); index = Math.min(list.length - 1, index + 1); highlight(); list[index]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); index = Math.max(0, index - 1); highlight(); list[index]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && document.activeElement === input) { e.preventDefault(); if (list[index]) { location.hash = list[index].getAttribute('href'); close(); } }
    else if (e.key === 'Tab') {
      const f = [...atlas.querySelectorAll('input, button, a')];
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  document.addEventListener('keydown', onKey, true);
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    const tiles = [...atlas.querySelectorAll('.atlas-tile')];
    // Names win: if any destination's name matches, only show name matches.
    const byName = tiles.filter(t => t.querySelector('b').textContent.toLowerCase().includes(q));
    const pool = q && byName.length ? byName : tiles.filter(t => !q || t.dataset.text.includes(q));
    for (const t of tiles) t.hidden = !pool.includes(t);
    for (const g of atlas.querySelectorAll('.atlas-group')) g.hidden = !g.querySelector('.atlas-tile:not([hidden])');
    index = 0; highlight();
  });
  atlas.addEventListener('click', e => {
    if (e.target.closest('[data-close]') || e.target === atlas) close();
    else if (e.target.closest('.atlas-tile')) close();
  });
}

export const atlasIsOpen = () => Boolean(atlas);
export function setBadgeSource(fn) { options.badges = fn; }
export function destroyDock() { host = null; if (atlas) atlas.remove(); atlas = null; document.documentElement.classList.remove('atlas-open'); }
