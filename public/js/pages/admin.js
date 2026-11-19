/**
 * Admin moderation queue: approve or reject opportunities and competitions
 * submitted by students, plus quick platform stats.
 */
import { esc, money, formatDate, timeAgo } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, patch } from '../core/api.js';
import { toast, emptyState, busy } from '../core/ui.js';
import { kindLabel, kindIcon } from '../modules.js';

export async function renderAdmin({ el, isCurrent }) {
  let data = await get('/api/admin/queue');
  const draw = () => {
    el.innerHTML = `<div class="page-head"><div><h1>Admin</h1><p>Review submissions before they go live for everyone.</p></div></div>
      <div class="grid grid-4 stagger">
        <div class="card stat"><span class="stat-label">${icon('flag', 'icon-sm')}Awaiting review</span><div class="value">${data.items.length}</div></div>
        <div class="card stat"><span class="stat-label">${icon('users', 'icon-sm')}Total users</span><div class="value">${data.stats.users}</div></div>
        <div class="card stat"><span class="stat-label">${icon('sparkles', 'icon-sm')}New this week</span><div class="value">${data.stats.new_users}</div></div>
        <div class="card stat"><span class="stat-label">${icon('shield', 'icon-sm')}Failed logins (24h)</span><div class="value">${data.stats.failed_logins}</div></div>
      </div>
      <h2 class="mt-lg" style="margin-bottom:12px">Moderation queue</h2>
      ${data.items.length ? `<div class="stack stagger">${data.items.map(x => `<article class="card" data-id="${x.id}" data-kind="${x.kind}">
        <div class="row between wrap"><div class="row" style="min-width:0"><span class="list-icon">${icon(kindIcon[x.kind])}</span><div>
          <h3>${esc(x.title)}</h3><div class="small muted">${esc(kindLabel[x.kind])} · ${esc(x.organization || x.organizer)} · by ${esc(x.owner_name)} · ${esc(timeAgo(x.created_at))}</div></div></div>
          <div class="row"><b>${money(x.stipend ?? x.prize)}</b><span class="badge info">Deadline ${esc(formatDate(x.deadline))}</span></div></div>
        <p class="muted mt" style="white-space:pre-wrap">${esc(x.description)}</p>
        <div class="row mt"><button class="btn btn-primary btn-sm" data-mod="Approved">${icon('check', 'icon-sm')}Approve</button><button class="btn btn-sm btn-danger" data-mod="Rejected">${icon('x', 'icon-sm')}Reject</button></div>
      </article>`).join('')}</div>` : emptyState({ iconName: 'checkCircle', title: 'All caught up', text: 'There are no submissions waiting for review.' })}`;
  };
  el.addEventListener('click', async event => {
    const button = event.target.closest('[data-mod]');
    if (!button) return;
    const card = button.closest('[data-id]');
    const restore = busy(button);
    try {
      await patch(`/api/admin/${card.dataset.kind}/${card.dataset.id}`, { status: button.dataset.mod });
      toast(button.dataset.mod === 'Approved' ? 'Approved and now visible to everyone.' : 'Submission rejected.');
      if (!isCurrent()) return;
      data = await get('/api/admin/queue');
      draw();
    } catch (error) { restore(); toast(error.message, 'error'); }
  });
  draw();
}
