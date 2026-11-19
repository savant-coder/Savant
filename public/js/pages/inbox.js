/**
 * Inbox: requests other students sent to your listings (accept / decline)
 * and requests you sent (track status, withdraw). Contact emails are only
 * revealed after a request is accepted.
 */
import { $, $$, esc, initials, timeAgo, plural } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, patch } from '../core/api.js';
import { toast, emptyState, statusBadge, confirmDialog, busy, copyText } from '../core/ui.js';
import { kindLabel, kindIcon, kindRoute } from '../modules.js';

function requestCard(r) {
  const received = r.direction === 'received';
  const actions = r.status !== 'Pending' ? ''
    : received ? `<button class="btn btn-primary btn-sm" data-respond="Accepted">${icon('check', 'icon-sm')}Accept</button><button class="btn btn-sm btn-danger" data-respond="Declined">Decline</button>`
    : `<button class="btn btn-sm" data-respond="Withdrawn">Withdraw</button>`;
  return `<article class="card item-card" data-id="${r.id}" data-source="${r.source}">
    <div class="top"><div class="row" style="min-width:0"><span class="avatar">${esc(initials(r.person))}</span>
      <div style="min-width:0"><div class="title" style="font-weight:600">${received ? `${esc(r.person)} → your ${esc(kindLabel[r.kind].toLowerCase())}` : `To ${esc(r.person)}`}</div>
      <a class="small" href="#/${kindRoute[r.kind]}">${icon(kindIcon[r.kind], 'icon-sm')} ${esc(r.listingTitle)}</a></div></div>${statusBadge(r.status)}</div>
    <p class="desc" style="white-space:pre-wrap">${esc(r.message)}</p>
    <div class="meta"><span>${icon('info', 'icon-sm')}${esc(r.detail)}</span><span>${icon('clock', 'icon-sm')}${esc(timeAgo(r.createdAt))}</span></div>
    ${r.contact ? `<div class="notice success">${icon('mail')}<span>Contact: <b>${esc(r.contact)}</b></span><button class="btn btn-ghost btn-icon btn-sm" style="margin-left:auto" data-copy="${esc(r.contact)}" aria-label="Copy email">${icon('copy', 'icon-sm')}</button></div>` : ''}
    ${actions ? `<div class="foot">${actions}</div>` : ''}
  </article>`;
}

export async function renderInbox({ el, refreshBadges, isCurrent }) {
  let data = await get('/api/inbox');
  let tab = 'received';
  let status = 'all';

  const draw = () => {
    const list = data[tab].filter(r => status === 'all' || r.status === status);
    const pending = data.received.filter(r => r.status === 'Pending').length;
    el.innerHTML = `
      <div class="page-head"><div><h1>Inbox</h1><p>Proposals, enquiries and session requests in one place.</p></div></div>
      <div class="tabs" role="tablist">
        <button role="tab" data-tab="received" class="${tab === 'received' ? 'active' : ''}">${icon('inbox', 'icon-sm')}Received ${pending ? `<span class="badge danger">${pending}</span>` : `<span class="badge">${data.received.length}</span>`}</button>
        <button role="tab" data-tab="sent" class="${tab === 'sent' ? 'active' : ''}">${icon('send', 'icon-sm')}Sent <span class="badge">${data.sent.length}</span></button>
      </div>
      <div class="chips">${['all', 'Pending', 'Accepted', 'Declined', 'Withdrawn'].map(s => `<button class="chip ${status === s ? 'active' : ''}" data-status="${s}">${s === 'all' ? 'All' : s}</button>`).join('')}</div>
      ${list.length ? `<div class="cards stagger">${list.map(requestCard).join('')}</div>`
        : emptyState({ iconName: tab === 'received' ? 'inbox' : 'send', title: data[tab].length ? 'Nothing with this status' : tab === 'received' ? 'No requests yet' : 'You have not sent any requests', text: tab === 'received' ? 'When students respond to your listings, their requests appear here.' : 'Send a proposal on a gig, contact a seller or book a tutor.', action: tab === 'sent' ? '<a class="btn btn-primary" href="#/gigs">Browse gigs</a>' : '' })}`;
  };

  el.addEventListener('click', async event => {
    const t = event.target.closest('[data-tab]');
    if (t) { tab = t.dataset.tab; status = 'all'; return draw(); }
    const s = event.target.closest('[data-status]');
    if (s) { status = s.dataset.status; return draw(); }
    const copy = event.target.closest('[data-copy]');
    if (copy) return copyText(copy.dataset.copy);
    const button = event.target.closest('[data-respond]');
    if (!button) return;
    const card = button.closest('[data-id]');
    const next = button.dataset.respond;
    if (next !== 'Accepted' && !await confirmDialog({ title: `${next === 'Declined' ? 'Decline' : 'Withdraw'} this request?`, message: 'This cannot be undone.', confirmLabel: next === 'Declined' ? 'Decline' : 'Withdraw', danger: true })) return;
    const restore = busy(button);
    try {
      await patch(`/api/requests/${card.dataset.source}/${card.dataset.id}`, { status: next });
      toast(next === 'Accepted' ? 'Accepted. Contact details are now shared.' : `Request ${next.toLowerCase()}.`);
      if (!isCurrent()) return;
      data = await get('/api/inbox');
      draw();
      refreshBadges();
    } catch (error) { restore(); toast(error.message, 'error'); }
  });
  draw();
}
