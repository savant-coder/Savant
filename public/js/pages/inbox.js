/**
 * Inbox: requests other students sent to your listings, and requests you sent.
 *
 * Received: see the sender's profile, message, CV and how their skills match
 *           what you asked for; Accept (opens a chat), Decline (with an
 *           optional reason).
 * Sent:     track status, withdraw while pending.
 * Both:     once accepted, open the chat, mark the work or sale complete,
 *           then rate each other.
 * Contact emails are only revealed after a request is accepted.
 */
import { $, esc, timeAgo } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, patch, post } from '../core/api.js';
import { toast, emptyState, statusBadge, confirmDialog, busy, copyText, openModal } from '../core/ui.js';
import { renderFields, bindForm } from '../core/forms.js';
import { avatar } from '../core/images.js';
import { starInput } from '../core/trust.js';
import { kindLabel, kindIcon, kindRoute } from '../modules.js';

const V = window.Validation;
const list = t => String(t || '').split(',').map(x => x.trim()).filter(Boolean);

function skillMatch(r) {
  const wanted = list(r.requiredSkills);
  if (!wanted.length) return r.applicantSkills ? `<div class="meta"><span>${icon('star', 'icon-sm')}${esc(r.applicantSkills)}</span></div>` : '';
  const has = list(r.applicantSkills).map(x => x.toLowerCase());
  const hits = wanted.filter(w => has.includes(w.toLowerCase()));
  return `<div class="skill-tags">${wanted.map(w => `<span class="skill ${has.includes(w.toLowerCase()) ? 'match' : ''}">${has.includes(w.toLowerCase()) ? icon('check', 'icon-sm') : ''}${esc(w)}</span>`).join('')}
    <span class="tiny muted" style="align-self:center">${hits.length}/${wanted.length} skills match</span></div>`;
}

function requestCard(r) {
  const received = r.direction === 'received';
  const done = Boolean(r.completedAt);
  let actions = '';
  if (r.status === 'Pending') {
    actions = received
      ? `<button class="btn btn-primary btn-sm" data-respond="Accepted">${icon('check', 'icon-sm')}Accept</button><button class="btn btn-sm btn-danger" data-respond="Declined">Decline</button>`
      : `<button class="btn btn-sm" data-respond="Withdrawn">Withdraw</button>`;
  } else if (r.status === 'Accepted') {
    actions = `${r.threadId ? `<a class="btn btn-primary btn-sm" href="#/messages/${r.threadId}">${icon('message', 'icon-sm')}Open chat</a>` : ''}
      ${done ? (r.reviewed ? `<span class="badge success">${icon('check', 'icon-sm')}Reviewed</span>` : `<button class="btn btn-sm" data-review>${icon('star', 'icon-sm')}Rate ${esc(r.person.split(' ')[0])}</button>`)
        : `<button class="btn btn-sm" data-complete>${icon('checkCircle', 'icon-sm')}Mark complete</button>`}`;
  }
  return `<article class="card request-card" data-id="${r.id}" data-source="${r.source}" data-kind="${r.kind}">
    <div class="top"><a class="row" href="#/u/${r.personId}" style="min-width:0;color:inherit;text-decoration:none">${avatar(r.person, r.personAvatar, 'sm')}
      <div style="min-width:0"><div class="title" style="font-weight:600">${received ? `${esc(r.person)}` : `To ${esc(r.person)}`}</div>
      <span class="tiny muted">${received ? 'View their profile' : 'Listing owner'}</span></div></a>
      <div class="row">${done ? '<span class="badge info"><span class="dot"></span>Completed</span>' : statusBadge(r.status)}</div></div>
    <a class="request-listing" href="#/${kindRoute[r.kind]}"><span class="badge accent">${esc(kindLabel[r.kind])}</span>${icon(kindIcon[r.kind], 'icon-sm')}<span>${esc(r.listingTitle)}</span></a>
    <p class="desc" style="white-space:pre-wrap">${esc(r.message)}</p>
    <div class="meta"><span>${icon('info', 'icon-sm')}${esc(r.detail)}</span><span>${icon('clock', 'icon-sm')}${esc(timeAgo(r.createdAt))}</span></div>
    ${received ? skillMatch(r) : ''}
    ${r.resume ? `<a class="cv-chip" href="${esc(r.resume.url)}" target="_blank" rel="noopener">${icon('layers', 'icon-sm')}<span class="grow">${esc(r.resume.name)}</span><span class="tiny muted">Open CV</span></a>` : ''}
    ${r.status === 'Declined' && r.declineReason ? `<div class="notice">${icon('info')}<span>${esc(r.declineReason)}</span></div>` : ''}
    ${r.contact ? `<div class="notice success">${icon('mail')}<span>Contact: <b>${esc(r.contact)}</b></span><button class="btn btn-ghost btn-icon btn-sm" style="margin-left:auto" data-copy="${esc(r.contact)}" aria-label="Copy email">${icon('copy', 'icon-sm')}</button></div>` : ''}
    ${actions ? `<div class="foot">${actions}</div>` : ''}
  </article>`;
}

function openReview(r, onDone) {
  openModal({
    title: `Rate ${r.person}`,
    subtitle: `${kindLabel[r.kind]} · ${r.listingTitle}. Your review shows on their profile.`,
    body: `<form id="review-form"><div class="form-error" role="alert"></div>
      <div class="field" data-field="rating"><div class="label">How did it go?</div>${starInput()}<div class="field-error" role="alert"></div></div>
      ${renderFields(V.forms.review.filter(f => f.name === 'comment'))}
      <div class="modal-foot"><button type="button" class="btn" data-close>Later</button><button class="btn btn-primary" type="submit">Post review</button></div></form>`,
    onMount(el, close) {
      bindForm($('#review-form', el), V.forms.review.filter(f => f.name === 'comment'), {
        async onSubmit(values) {
          const picked = el.querySelector('input[name="rating"]:checked');
          if (!picked) { const e = new Error('Pick 1 to 5 stars.'); e.fields = { rating: 'Pick 1 to 5 stars.' }; throw e; }
          await post('/api/reviews', { source: r.source, requestId: r.id, rating: Number(picked.value), comment: values.comment });
          close();
          toast('Thanks. Your review is on their profile.');
          onDone();
        }
      });
    }
  });
}

function askDeclineReason() {
  return new Promise(resolve => {
    let answered = false;
    openModal({
      title: 'Decline this request?',
      subtitle: 'A short reason helps them, but it is optional.',
      body: `<form id="decline-form"><div class="field"><label for="decline-reason">Reason <span class="hint">Optional</span></label>
        <textarea id="decline-reason" name="reason" maxlength="300" placeholder="e.g. We went with someone who could start this week."></textarea></div>
        <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-danger-solid" type="submit">Decline</button></div></form>`,
      onMount(el, close) {
        $('#decline-form', el).addEventListener('submit', e => { e.preventDefault(); answered = true; resolve({ reason: e.target.elements.reason.value.trim() }); close(); });
      },
      onClose() { if (!answered) resolve(null); }
    });
  });
}

export async function renderInbox({ el, refreshBadges, isCurrent }) {
  let data = await get('/api/inbox');
  let tab = 'received';
  let status = 'all';
  const statusOf = r => (r.completedAt ? 'Completed' : r.status);

  const draw = () => {
    const items = data[tab].filter(r => status === 'all' || statusOf(r) === status);
    const pending = data.received.filter(r => r.status === 'Pending').length;
    el.innerHTML = `
      <div class="page-head"><div><span class="eyebrow"><span class="dot"></span>Requests</span><h1 style="margin-top:12px">Inbox</h1><p>Proposals, offers and session requests. Accept one to start a chat.</p></div></div>
      <div class="tabs" role="tablist">
        <button role="tab" data-tab="received" class="${tab === 'received' ? 'active' : ''}">${icon('inbox', 'icon-sm')}Received ${pending ? `<span class="badge danger">${pending}</span>` : `<span class="badge">${data.received.length}</span>`}</button>
        <button role="tab" data-tab="sent" class="${tab === 'sent' ? 'active' : ''}">${icon('send', 'icon-sm')}Sent <span class="badge">${data.sent.length}</span></button>
      </div>
      <div class="chips">${['all', 'Pending', 'Accepted', 'Completed', 'Declined', 'Withdrawn'].map(s => `<button class="chip ${status === s ? 'active' : ''}" data-status="${s}">${s === 'all' ? 'All' : s}</button>`).join('')}</div>
      ${items.length ? `<div class="cards stagger">${items.map(requestCard).join('')}</div>`
        : emptyState({ iconName: tab === 'received' ? 'inbox' : 'send', title: data[tab].length ? 'Nothing with this status' : tab === 'received' ? 'No requests yet' : 'You have not sent any requests', text: tab === 'received' ? 'When students respond to your listings, their requests appear here.' : 'Send a proposal on a gig, make an offer on an item or book a tutor.', action: tab === 'sent' ? '<a class="btn btn-primary" href="#/gigs">Browse gigs</a>' : '' })}`;
  };
  const reload = async () => { if (!isCurrent()) return; data = await get('/api/inbox'); draw(); refreshBadges(); };

  el.addEventListener('click', async event => {
    const t = event.target.closest('[data-tab]');
    if (t) { tab = t.dataset.tab; status = 'all'; return draw(); }
    const s = event.target.closest('[data-status]');
    if (s) { status = s.dataset.status; return draw(); }
    const copy = event.target.closest('[data-copy]');
    if (copy) return copyText(copy.dataset.copy);
    const card = event.target.closest('[data-id]');
    if (!card) return;
    const r = data[tab].find(x => x.id === card.dataset.id);
    if (event.target.closest('[data-review]')) return openReview(r, reload);
    const completeBtn = event.target.closest('[data-complete]');
    if (completeBtn) {
      if (!await confirmDialog({ title: 'Mark as complete?', message: r.kind === 'products' ? 'The item will be marked as sold and you can both leave a review.' : 'Use this once the work or session is done. You can both leave a review afterwards.', confirmLabel: 'Mark complete' })) return;
      const restore = busy(completeBtn);
      try { await patch(`/api/requests/${r.source}/${r.id}`, { status: 'Completed' }); toast('Marked complete. Leave a quick review?'); await reload(); const fresh = data[tab].find(x => x.id === r.id); if (fresh && !fresh.reviewed) openReview(fresh, reload); }
      catch (error) { restore(); toast(error.message, 'error'); }
      return;
    }
    const button = event.target.closest('[data-respond]');
    if (!button) return;
    const next = button.dataset.respond;
    let body = { status: next };
    if (next === 'Declined') { const answer = await askDeclineReason(); if (!answer) return; body.reason = answer.reason; }
    if (next === 'Withdrawn' && !await confirmDialog({ title: 'Withdraw this request?', message: 'The poster will no longer see it as pending.', confirmLabel: 'Withdraw', danger: true })) return;
    const restore = busy(button);
    try {
      const result = await patch(`/api/requests/${r.source}/${r.id}`, body);
      if (next === 'Accepted') {
        toast('Accepted. A chat is open so you can sort out the details.');
        if (result.threadId) { location.hash = `#/messages/${result.threadId}`; return; }
      } else toast(`Request ${next.toLowerCase()}.`);
      await reload();
    } catch (error) { restore(); toast(error.message, 'error'); }
  });
  draw();
}
