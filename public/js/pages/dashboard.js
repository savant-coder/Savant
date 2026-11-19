/**
 * Dashboard: personal greeting, key numbers, budget progress, upcoming
 * deadlines, profile completeness, quick links and recent community activity.
 */
import { esc, money, formatDate, daysLeft, timeAgo, parseDate, formatDateTime } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get } from '../core/api.js';
import { state } from '../core/state.js';
import { ring } from '../core/charts.js';
import { crosses, marquee } from '../core/motion.js';
import { modules, kindLabel, kindIcon, kindRoute } from '../modules.js';

export function profileScore(u) {
  const parts = [u.name, u.college, u.course, u.city, u.bio, u.skills];
  return Math.round(parts.filter(v => v && String(v).trim()).length / parts.length * 100);
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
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

  el.innerHTML = `
    <section class="welcome">
      <div>
        <span class="eyebrow"><span class="dot"></span>${esc(new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }))}</span>
        <h1 style="margin-top:14px">${isNew ? 'Welcome aboard' : greeting()}, ${esc(u.name.split(' ')[0])}.</h1>
      </div>
      <div class="hero-side">
        <p>${isNew ? 'Your email is verified and your workspace is ready. Start by completing your profile.' : `Earn, learn and build. Here's what's happening across your campus today.`}</p>
        ${prevLogin ? `<p class="small muted">${icon('shield', 'icon-sm')} Last login ${esc(formatDateTime(prevLogin))}. Not you? <a href="#/profile">Review security</a></p>` : ''}
        <div class="row wrap">
          <button class="btn btn-cta" data-action="quick-create"><span class="cta-dot"></span><span class="cta-text">Create something</span><span class="cta-arrow">${icon('arrowRight', 'icon-sm')}</span></button>
          <a class="btn" href="#/profile">Profile ${score}%</a>
        </div>
      </div>
    </section>
    ${crosses(5)}

    <div class="grid grid-4 stagger">
      ${stat('Pending requests', s.inbox.pending_received, 'inbox', s.inbox.pending_received ? 'Waiting for your reply' : 'All caught up', '#/inbox', 'is-blue')}
      ${stat('My listings', myListings, 'layers', 'Across all modules', '#/gigs')}
      ${stat('Income this month', money(income), 'trendUp', `${money(income - expense)} net`, '#/money', 'is-lime')}
      ${stat('Spent this month', money(expense), 'wallet', budget ? `${spentPct}% of ${money(budget)} budget` : 'No budget set', '#/money')}
    </div>

    <div class="grid grid-3 mt">
      <div class="card" style="grid-column:span 2">
        <div class="card-head"><div><h3>Upcoming deadlines</h3><p>Approved opportunities and competitions closing soon.</p></div><a class="btn btn-sm" href="#/opportunities">View all</a></div>
        <div class="list">${s.deadlines.length ? s.deadlines.map(deadlineRow).join('') : `<p class="muted small">No upcoming deadlines yet. Submit an opportunity or competition.</p>`}</div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Profile strength</h3><p>Complete profiles get more replies.</p></div></div>
        <div class="profile-hero">${ring(score)}<div class="stack" style="gap:6px">
          ${['bio', 'skills', 'city'].filter(k => !u[k]).map(k => `<span class="small muted">${icon('plus', 'icon-sm')} Add your ${k}</span>`).join('') || '<span class="small" style="color:var(--success)">Your profile is complete!</span>'}
          <a class="btn btn-sm" href="#/profile" style="margin-top:6px">Improve profile</a></div></div>
        ${budget ? `<div class="mt"><div class="row between small"><span class="muted">Monthly budget</span><b>${money(expense)} / ${money(budget)}</b></div>
          <div class="progress ${spentPct >= 100 ? 'over' : spentPct >= 80 ? 'warn' : ''}" style="margin-top:6px"><span style="width:${Math.min(100, spentPct)}%"></span></div></div>` : ''}
      </div>
    </div>

    <div class="mt-lg">
      <div class="row between" style="margin-bottom:16px;align-items:flex-end"><div><span class="eyebrow"><span class="dot"></span>Pick a card</span><h2 style="font-size:clamp(28px,3.4vw,46px);margin-top:8px">Explore the deck</h2></div>
      <span class="small muted hide-sm">Hover a card to flip it</span></div>
      <div class="deck">${[
        ...Object.entries(modules).map(([kind, m]) => ({ kind, route: m.route, title: m.title, icon: m.icon, count: s.counts[kind], unit: 'listings' })),
        { kind: 'posts', route: 'commons', title: 'The Commons', icon: 'message', count: s.counts.posts, unit: 'discussions' },
        { kind: 'transactions', route: 'money', title: 'Money Matters', icon: 'wallet', count: s.counts.transactions, unit: 'transactions' }
      ].map((c, i) => playCard(c, i)).join('')}</div>
    </div>
    <div class="mt-lg">${marquee(['Earn', 'Learn', 'Build', 'Compete', 'Trade', 'Save'], { dark: true })}</div>

    <div class="card mt-lg">
      <div class="card-head"><div><h3>Recent activity</h3><p>The latest from students on Savant.</p></div></div>
      <div class="list">${s.activity.length ? s.activity.map(a => `<a class="list-item" href="#/${kindRoute[a.kind]}" style="color:inherit;text-decoration:none">
        <span class="list-icon">${icon(kindIcon[a.kind])}</span>
        <div class="grow"><div class="title">${esc(a.title)}</div><div class="small muted">${esc(a.who)} added a ${esc(kindLabel[a.kind].toLowerCase())}</div></div>
        <span class="small muted nowrap">${esc(timeAgo(a.created_at))}</span></a>`).join('') : '<p class="muted small">Nothing yet. Be the first to post something!</p>'}</div>
    </div>`;
}

/** One card of the module deck: coloured front, ink back with the live count. */
function playCard(c, i) {
  const letter = c.title.replace(/^The /, '')[0];
  const no = String(i + 1).padStart(2, '0');
  const head = `<div class="play-head"><b>${esc(letter)}</b><span>${no}</span></div>`;
  return `<a class="play-card" href="#/${c.route}" data-kind="${c.kind}" aria-label="${esc(c.title)}: ${c.count} ${c.unit}">
    <div class="play-face play-front">${head}<div class="play-mid">${icon(c.icon)}${esc(c.title)}</div>${head}</div>
    <div class="play-face play-back">${head}<div class="play-mid"><b>${c.count}</b><span>${c.unit} · open ${icon('arrowRight', 'icon-sm')}</span></div>${head}</div>
  </a>`;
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
