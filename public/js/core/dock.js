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
const MOBILE = ['dashboard', 'inbox', 'messages', 'saved'];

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
        <span class="dock-blob" aria-hidden="true"><span class="dock-blob-fill"></span></span>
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
  // Layout position (ignores the magnify transforms, which the blob follows separately).
  blob.style.opacity = '1';
  blob.style.setProperty('--y', `${active.offsetTop + active.offsetHeight / 2}px`);
  blob.style.setProperty('--blob-mod', getComputedStyle(active).getPropertyValue('--mod') || 'var(--accent)');
}

/**
 * Dock magnification without layout changes (so nothing jitters):
 *  - every item keeps its fixed slot; only the drawn icon scales (GPU transform),
 *  - neighbours glide apart using offsets computed from the items' resting
 *    positions, which never move, so the pointer never "chases" a moving target,
 *  - sizes ease towards their target each frame, for smooth motion.
 */
function bindMagnify(dock) {
  if (!dock) return;
  const rail = dock.querySelector('.dock-rail');
  const items = [...rail.querySelectorAll('.dock-item')];
  const icons = items.map(el => el.querySelector('.dock-icon'));
  const blob = rail.querySelector('.dock-blob');
  let MAX = 0.42, REACH = 110;
  let rest = [], size = 40, y = null, raf = 0;
  const mags = items.map(() => 1);
  const measure = () => {
    // Read resting centres with all motion removed.
    items.forEach(el => { el.style.transform = ''; });
    rest = items.map(el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
    size = items[0] ? items[0].getBoundingClientRect().height : 40;
    // Short windows have less free space at the ends of the dock: magnify a little less there.
    const compact = (parseFloat(getComputedStyle(rail).paddingTop) || 14) < 14;
    MAX = compact ? 0.3 : 0.42; REACH = compact ? 85 : 110;
  };
  const frame = () => {
    raf = 0;
    let moving = false;
    for (let i = 0; i < items.length; i += 1) {
      let target = 1;
      if (y !== null) {
        const d = Math.abs(y - rest[i]);
        if (d < REACH) target = 1 + MAX * (0.5 + 0.5 * Math.cos(Math.PI * d / REACH));
      }
      mags[i] += (target - mags[i]) * 0.28;
      if (Math.abs(target - mags[i]) > 0.002) moving = true; else mags[i] = target;
    }
    // Each enlarged icon pushes the ones above it up and the ones below it down by half its extra size.
    const extra = mags.map(m => (m - 1) * size * 0.5);
    const total = extra.reduce((a, b) => a + b, 0);
    let before = 0;
    const offsets = extra.map((e, i) => { const o = before - (total - before - e); before += e; return o; });
    // Keep the magnified group inside the dock: if the first or last icon would be pushed past
    // the rail's padding, shift the whole group back instead of overlapping other buttons.
    const room = Math.max(4, (parseFloat(getComputedStyle(rail).paddingTop) || 14) - 4);
    const last = offsets.length - 1;
    const topOver = Math.max(0, -(offsets[0] - extra[0]) - room);
    const bottomOver = Math.max(0, offsets[last] + extra[last] - room);
    const shift = topOver && bottomOver ? (topOver - bottomOver) / 2 : topOver - bottomOver;
    let activeOffset = 0, activeMag = 1;
    for (let i = 0; i < items.length; i += 1) {
      const offset = offsets[i] + shift;
      items[i].style.transform = `translate3d(0, ${offset.toFixed(2)}px, 0)`;
      if (icons[i]) icons[i].style.transform = `translate3d(${((mags[i] - 1) * size * 0.32).toFixed(2)}px, 0, 0) scale(${mags[i].toFixed(3)})`;
      if (items[i].classList.contains('active')) { activeOffset = offset; activeMag = mags[i]; }
    }
    if (blob) {
      // The outer blob slides between pages (CSS transition); the inner fill follows the
      // active icon's magnify offset and size every frame, scaling around its own centre.
      const fill = blob.firstElementChild;
      if (fill) fill.style.transform = `translate3d(${((activeMag - 1) * size * 0.32).toFixed(2)}px, ${activeOffset.toFixed(2)}px, 0) scale(${activeMag.toFixed(3)})`;
    }
    if (moving || y !== null) raf = requestAnimationFrame(frame);
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  dock.addEventListener('pointerenter', e => { if (reducedMotion() || e.pointerType === 'touch') return; measure(); });
  dock.addEventListener('pointermove', e => {
    if (reducedMotion() || e.pointerType === 'touch') return;
    if (!rest.length) measure();
    y = e.clientY;
    kick();
  });
  dock.addEventListener('pointerleave', () => { y = null; kick(); });
  addEventListener('resize', () => { rest = []; placeBlob(); });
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
