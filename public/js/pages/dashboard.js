/**
 * Dashboard: personal greeting, key numbers, budget progress, upcoming
 * deadlines, profile completeness, quick links and recent community activity.
 */
import { esc, money, formatDate, daysLeft, timeAgo, parseDate, formatDateTime } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get } from '../core/api.js';
import { state } from '../core/state.js';
import { ring } from '../core/charts.js';
import { marquee } from '../core/motion.js';

import { modules, kindLabel, kindIcon, kindRoute } from '../modules.js';

export function profileScore(u) {
  const parts = [u.name, u.college, u.course, u.city, u.bio, u.skills];
  return Math.round(parts.filter(v => v && String(v).trim()).length / parts.length * 100);
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** One plain sentence about what needs attention, built from real numbers. */
function todayLine(s, budget, spentPct) {
  const bits = [];
  const pending = s.inbox.pending_received;
  const soon = s.deadlines.filter(d => daysLeft(d.deadline).days <= 7).length;
  if (pending) bits.push(`${pending} request${pending === 1 ? '' : 's'} waiting for a reply`);
  if (soon) bits.push(`${soon} deadline${soon === 1 ? '' : 's'} this week`);
  if (budget && spentPct >= 80) bits.push(`${spentPct}% of this month's budget used`);
  if (!bits.length) return 'Nothing needs you right now.';
  const last = bits.pop();
  return `You have ${bits.length ? `${bits.join(', ')} and ${last}` : last}.`;
}

export async function renderDashboard({ el }) {
  const s = await get('/api/summary');
  const u = state.user;
  const score = profileScore(u);
  const { income, expense, budget } = s.money;
  const spentPct = budget ? Math.round(expense / budget * 100) : 0;
  const isNew = sessionStorage.getItem('os-new-user');
  const prevLogin = sessionStorage.getItem('os-prev-login');
  sessionStorage.removeItem('os-new-user');
  sessionStorage.removeItem('os-prev-login');
  const myListings = Object.entries(s.mine).filter(([k]) => k !== 'transactions').reduce((a, [, v]) => a + v, 0);
  const missing = [['bio', 'a short bio'], ['skills', 'your skills'], ['city', 'your city']].filter(([k]) => !u[k]);
  const filled = [u.name, u.college, u.course, u.city, u.bio, u.skills].filter(v => v && String(v).trim()).length;
  const openNow = s.counts.gigs + s.counts.products + s.counts.tutors;

  el.innerHTML = `
    <section class="welcome">
      <div>
        <span class="eyebrow"><span class="dot"></span>${esc(new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }))}</span>
        <h1 class="hello" style="margin-top:14px"><span class="hello-greet">${isNew ? 'Welcome' : greeting()},</span> <span class="hello-name">${esc(u.name.split(' ')[0])}.</span></h1>
      </div>
      <div class="hero-side">
        <p>${isNew ? 'Your email is verified. Add a photo and a short bio so people know who they are talking to.' : esc(todayLine(s, budget, spentPct))}</p>
        ${prevLogin ? `<p class="small muted">${icon('shield', 'icon-sm')} Last login ${esc(formatDateTime(prevLogin))}. Not you? <a href="#/profile">Check security</a></p>` : ''}
        <div class="row wrap">
          <button class="btn btn-cta" data-action="quick-create"><span class="cta-dot"></span><span class="cta-text">New post</span><span class="cta-arrow">${icon('arrowRight', 'icon-sm')}</span></button>
          <a class="btn" href="#/inbox">Inbox${s.inbox.pending_received ? ` · ${s.inbox.pending_received}` : ''}</a>
        </div>
      </div>
    </section>


    <div class="grid grid-4 stagger mt">
      ${stat('Requests waiting', s.inbox.pending_received, 'inbox', s.inbox.pending_received ? 'Reply from your Inbox' : 'None right now', '#/inbox', 'is-blue')}
      ${stat('Your listings', myListings, 'layers', myListings ? 'Live across Savant' : 'You have not posted yet', '#/gigs')}
      ${stat('In this month', money(income), 'trendUp', `${money(income - expense)} after spending`, '#/money', 'is-ink')}
      ${stat('Out this month', money(expense), 'wallet', budget ? `${spentPct}% of your ${money(budget)} budget` : 'No budget set', '#/money')}
    </div>

    <div class="grid grid-3 mt">
      <div class="card" style="grid-column:span 2">
        <div class="card-head"><div><h3>Closing soon</h3><p>Internships and competitions, nearest deadline first.</p></div><a class="btn btn-sm" href="#/opportunities">All</a></div>
        <div class="list">${s.deadlines.length ? s.deadlines.map(deadlineRow).join('') : `<p class="muted small">No open deadlines. If you know of an internship or competition, post it.</p>`}</div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Your profile</h3><p>${filled} of 6 details filled in.</p></div></div>
        <div class="profile-hero">${ring(score)}<div class="stack" style="gap:6px">
          ${missing.map(([, label]) => `<a class="small" href="#/profile">${icon('plus', 'icon-sm')} Add ${label}</a>`).join('') || '<span class="small" style="color:var(--success)">All filled in.</span>'}
          ${u.avatarUrl ? '' : `<a class="small" href="#/profile">${icon('plus', 'icon-sm')} Add a photo</a>`}</div></div>
        ${budget ? `<div class="mt"><div class="row between small"><span class="muted">Budget this month</span><b>${money(expense)} / ${money(budget)}</b></div>
          <div class="progress ${spentPct >= 100 ? 'over' : spentPct >= 80 ? 'warn' : ''}" style="margin-top:6px"><span style="width:${Math.min(100, spentPct)}%"></span></div></div>` : ''}
      </div>
    </div>

    <div class="mt-lg">
      <div style="margin-bottom:16px"><span class="eyebrow"><span class="dot"></span>Sections</span><h2 style="font-size:clamp(28px,3.4vw,46px);margin-top:8px">Where to next</h2></div>
      <div class="deck">${[
        ...Object.entries(modules).map(([kind, m]) => ({ kind, route: m.route, title: m.title, icon: m.icon, desc: m.description, count: s.counts[kind], unit: kind === 'tutors' ? 'tutors' : kind === 'startups' ? 'startups' : 'listings' })),
        { kind: 'posts', route: 'commons', title: 'The Commons', icon: 'message', desc: 'Questions, advice and the occasional rant from people on your campus.', count: s.counts.posts, unit: 'threads' },
        { kind: 'transactions', route: 'money', title: 'Money Matters', icon: 'wallet', desc: 'What came in, what went out, and how this month compares. Only you can see it.', count: s.counts.transactions, unit: 'entries' }
      ].map((c, i) => playCard(c, i)).join('')}</div>
    </div>
    ${s.activity.length >= 3 ? `<div class="mt-lg">${marquee(s.activity.map(a => a.title), { dark: true, glyph: '/' })}</div>` : ''}

    <div class="card mt-lg">
      <div class="card-head"><div><h3>Latest posts</h3><p>New across every section.</p></div></div>
      <div class="list">${s.activity.length ? s.activity.map(a => `<a class="list-item" href="#/${kindRoute[a.kind]}" style="color:inherit;text-decoration:none" data-kind="${a.kind}">
        <span class="list-icon" style="background:var(--mod);color:var(--mod-ink)">${icon(kindIcon[a.kind])}</span>
        <div class="grow"><div class="title">${esc(a.title)}</div><div class="small muted">${esc(a.who)} · ${esc(kindLabel[a.kind])}</div></div>
        <span class="small muted nowrap">${esc(timeAgo(a.created_at))}</span></a>`).join('') : '<p class="muted small">No posts yet.</p>'}</div>
    </div>`;
  bindTilt(el);

}

/**
 * One card of the deck. The outer link never moves (it is the hover area);
 * only the inner flipper turns, so the card cannot slip out from under the
 * cursor mid-flip. Front: section and icon. Back: live count, a line about
 * the section and an "Open" button.
 */
function playCard(c, i) {
  return `<a class="play-card" href="#/${c.route}" data-kind="${c.kind}" aria-label="${esc(c.title)}: ${c.count} ${c.unit}">
    <div class="play-flip">
      <div class="play-face play-front"><span class="play-glow"></span>
        <div class="play-head"><span>${String(i + 1).padStart(2, '0')}</span><span class="play-dot"></span></div>
        <div class="play-icon">${icon(c.icon)}</div>
        <div class="play-foot"><span class="play-unit">${c.count} ${esc(c.unit)}</span><h3>${esc(c.title)}</h3></div>
      </div>
      <div class="play-face play-back">
        <div class="play-head"><span>${String(i + 1).padStart(2, '0')}</span><span class="play-dot"></span></div>
        <div><b class="play-count">${c.count}</b><span class="play-unit">${esc(c.unit)}</span></div>
        <p class="play-desc">${esc(c.desc || '')}</p>
        <span class="play-open">Open ${icon('arrowRight', 'icon-sm')}</span>
      </div>
    </div></a>`;
}

/** The light on the card front follows the cursor. */
function bindTilt(root) {
  root.querySelectorAll('.play-card').forEach(card => {
    card.addEventListener('pointermove', e => {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`);
      card.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`);
    });
  });
}

function stat(label, value, iconName, sub, href, tone = '') {
  return `<a class="card stat ${tone}" href="${href}" style="text-decoration:none${tone ? '' : ';color:inherit'}">
    <div class="row between"><span class="stat-label">${esc(label)}</span><span class="stat-icon">${icon(iconName)}</span></div>
    <div class="value">${esc(value)}</div><div class="sub">${esc(sub)}</div></a>`;
}

function deadlineRow(d) {
  const date = parseDate(d.deadline);
  const left = daysLeft(d.deadline);
  return `<a class="list-item" href="#/${kindRoute[d.kind]}" style="color:inherit;text-decoration:none">
    <div class="deadline-date"><b>${date.getDate()}</b><span>${date.toLocaleDateString('en-IN', { month: 'short' })}</span></div>
    <div class="grow"><div class="title">${esc(d.title)}</div><div class="small muted">${esc(d.org)} · ${esc(kindLabel[d.kind])} · ${money(d.amount)}</div></div>
    <span class="badge ${left.tone}">${esc(left.text)}</span></a>`;
}

export { formatDate };
