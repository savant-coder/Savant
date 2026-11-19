/**
 * Public profile (#/u/<id>): LinkedIn-style page for any student.
 * Shows verification, rating, badges, education / experience / certifications,
 * reviews from both sides of past deals, and recent listings. Email is never
 * shown here; people talk through Messages.
 */
import { esc, formatDate, timeAgo } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, post, patch, del } from '../core/api.js';
import { toast, emptyState, confirmDialog, busy } from '../core/ui.js';
import { avatar } from '../core/images.js';
import { tick, stars, badgeList } from '../core/trust.js';
import { state } from '../core/state.js';
import { kindLabel, kindIcon, kindRoute } from '../modules.js';
import { startChat } from './messages.js';

const monthLabel = v => {
  if (!v) return '';
  const [y, m] = v.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
};
const period = e => [monthLabel(e.startDate), e.endDate ? monthLabel(e.endDate) : (e.startDate ? 'Present' : '')].filter(Boolean).join(' – ');

/** One timeline entry (education, experience or certification). */
export function entryHtml(e, { editable = false } = {}) {
  return `<div class="entry" data-entry="${e.id}">
    <span class="entry-icon">${icon(e.type === 'education' ? 'graduation' : e.type === 'certification' ? 'star' : 'briefcase', 'icon-sm')}</span>
    <div class="grow">
      <b>${esc(e.title)}</b>${e.field ? `<span class="muted">, ${esc(e.field)}</span>` : ''}
      ${e.org ? `<div class="small">${esc(e.org)}</div>` : ''}
      <div class="tiny muted">${esc(period(e))}${e.grade ? ` · ${esc(e.grade)}` : ''}</div>
      ${e.description ? `<p class="small" style="margin-top:6px;white-space:pre-wrap">${esc(e.description)}</p>` : ''}
      ${e.url ? `<a class="small" href="${esc(e.url)}" target="_blank" rel="noopener noreferrer nofollow">${icon('arrowRight', 'icon-sm')} ${e.type === 'certification' ? 'View credential' : 'Link'}</a>` : ''}
    </div>
    ${editable ? `<div class="row"><button class="btn btn-ghost btn-icon btn-sm" data-edit-entry="${e.id}" aria-label="Edit">${icon('edit', 'icon-sm')}</button>
      <button class="btn btn-ghost btn-icon btn-sm btn-danger" data-del-entry="${e.id}" aria-label="Delete">${icon('trash', 'icon-sm')}</button></div>` : ''}
  </div>`;
}

function section(title, list, empty) {
  return `<div class="card"><h3 style="margin-bottom:10px">${esc(title)}</h3>${list.length ? `<div class="entries">${list.map(e => entryHtml(e)).join('')}</div>` : `<p class="small muted">${esc(empty)}</p>`}</div>`;
}

function friendLabel(status) {
  return {
    friends: `${icon('check', 'icon-sm')}Friends`, outgoing: `${icon('clock', 'icon-sm')}Request sent`,
    incoming: `${icon('plus', 'icon-sm')}Accept friend request`, none: `${icon('plus', 'icon-sm')}Add friend`
  }[status] || `${icon('plus', 'icon-sm')}Add friend`;
}

const safeLinks = text => String(text || '').split(/\s+/).filter(u => /^https?:\/\/[^\s]+\.[^\s]+$/i.test(u)).slice(0, 5);

export async function renderUser({ el, param }) {
  const data = await get(`/api/users/${encodeURIComponent(param || '')}`);
  const u = data.user;
  const s = data.stats;
  const isAdmin = state.user.role === 'admin';
  const by = t => data.entries.filter(e => e.type === t);
  const skills = String(u.skills || '').split(',').map(x => x.trim()).filter(Boolean);
  const links = safeLinks(u.links);

  el.innerHTML = `
    <section class="profile-cover">
      <div class="cover-ribbons" aria-hidden="true"><svg viewBox="0 0 1200 140" preserveAspectRatio="none">
        <path class="rb rb1" d="M-50 90 C 200 10, 380 150, 620 70 S 1000 0, 1260 60"/>
        <path class="rb rb2" d="M-50 40 C 180 120, 420 0, 660 80 S 1020 130, 1260 30"/>
        <path class="rb rb3" d="M-50 120 C 240 70, 480 130, 700 100 S 1040 40, 1260 110"/></svg></div>
      <div class="profile-main">
        ${avatar(u.name, u.avatarUrl, 'xxl')}
        <div class="grow">
          <h1 class="profile-name">${esc(u.name)}${tick(u.verification, { withLabel: true })}</h1>
          <p class="profile-handle">@${esc(u.username || '')} · ${data.friendCount} friend${data.friendCount === 1 ? '' : 's'}</p>
          ${u.headline ? `<p class="profile-headline">${esc(u.headline)}</p>` : ''}
          <p class="small muted">${esc([u.course, u.college, u.city].filter(Boolean).join(' · '))} · Member since ${esc(formatDate(u.createdAt, { month: 'short', year: 'numeric' }))}</p>
          <div class="row wrap" style="margin-top:10px">${s.review_count ? `${stars(s.rating)}<b>${s.rating.toFixed(1)}</b><span class="small muted">${s.review_count} review${s.review_count === 1 ? '' : 's'}</span>` : '<span class="small muted">No reviews yet</span>'}
            ${links.map(l => `<a class="small" href="${esc(l)}" target="_blank" rel="noopener noreferrer nofollow">${icon('arrowRight', 'icon-sm')} ${esc(new URL(l).hostname.replace(/^www\./, ''))}</a>`).join('')}</div>
        </div>
        <div class="profile-actions">
          ${data.isSelf ? `<a class="btn" href="#/profile">${icon('edit', 'icon-sm')}Edit profile</a>` : `
            <button class="btn btn-primary" data-message ${data.canMessage ? '' : 'disabled'} title="${data.canMessage ? '' : 'Only accepts messages from friends'}">${icon('message', 'icon-sm')}Message</button>
            <button class="btn ${data.friend === 'friends' ? 'is-friends' : ''}" data-friend>${friendLabel(data.friend)}</button>
            <button class="btn btn-ghost btn-sm" data-block>${data.blocked ? 'Unblock' : 'Block'}</button>`}
          ${isAdmin && !data.isSelf ? `<button class="btn btn-sm" data-verify>${u.verification === 'verified' ? 'Remove verification' : 'Verify student'}</button>` : ''}
        </div>
      </div>
    </section>

    <div class="grid grid-4 mt stagger">
      <div class="card stat"><span class="stat-label">Gigs completed</span><div class="value">${s.gigs_done}</div></div>
      <div class="card stat"><span class="stat-label">Items sold</span><div class="value">${s.sales}</div></div>
      <div class="card stat"><span class="stat-label">Sessions taught</span><div class="value">${s.sessions_taught}</div></div>
      <div class="card stat"><span class="stat-label">Hired others</span><div class="value">${s.gigs_hired}</div></div>
    </div>

    <div class="profile-grid mt">
      <div class="stack" style="gap:16px">
        <div class="card"><h3 style="margin-bottom:10px">About</h3>
          ${u.bio ? `<p style="white-space:pre-wrap">${esc(u.bio)}</p>` : '<p class="small muted">No bio yet.</p>'}
          ${skills.length ? `<div class="skill-tags mt">${skills.map(x => `<span class="skill">${esc(x)}</span>`).join('')}</div>` : ''}</div>
        ${section('Experience', by('experience'), 'Nothing added yet.')}
        ${section('Education', by('education'), 'Nothing added yet.')}
        ${section('Licences and certifications', by('certification'), 'Nothing added yet.')}
        <div class="card"><h3 style="margin-bottom:10px">Reviews</h3>
          ${data.reviews.length ? `<div class="list">${data.reviews.map(r => `<div class="list-item" style="align-items:flex-start">
            ${avatar(r.reviewer_name, r.reviewer_avatar, 'sm')}
            <div class="grow"><div class="row wrap"><a href="#/u/${r.reviewer_id}"><b>${esc(r.reviewer_name)}</b></a>${stars(r.rating)}
              <span class="tiny muted">${r.role === 'as_applicant' ? 'hired them' : 'worked with them'} · ${esc(kindLabel[r.listing_kind] || '')} · ${esc(timeAgo(r.created_at))}</span></div>
              ${r.comment ? `<p class="small" style="margin-top:4px">${esc(r.comment)}</p>` : ''}</div></div>`).join('')}</div>` : '<p class="small muted">Reviews appear after a gig, sale or session is marked complete.</p>'}</div>
      </div>
      <div class="stack" style="gap:16px">
        <div class="card"><h3 style="margin-bottom:12px">Badges</h3>${badgeList(data.badges)}</div>
        <div class="card"><h3 style="margin-bottom:10px">Recent listings</h3>
          ${data.listings.length ? `<div class="list">${data.listings.map(l => `<a class="list-item" href="#/${kindRoute[l.kind]}" data-kind="${l.kind}" style="color:inherit;text-decoration:none">
            <span class="list-icon mod-dot">${icon(kindIcon[l.kind], 'icon-sm')}</span><div class="grow"><div class="title">${esc(l.title)}</div><div class="tiny muted">${esc(kindLabel[l.kind])} · ${esc(timeAgo(l.created_at))}</div></div></a>`).join('')}</div>`
            : emptyState({ iconName: 'layers', title: 'Nothing posted yet' })}</div>
      </div>
    </div>`;

  el.addEventListener('click', async event => {
    const friendBtn = event.target.closest('[data-friend]');
    if (friendBtn) {
      try {
        if (data.friend === 'friends' || data.friend === 'outgoing') {
          if (data.friend === 'friends' && !await confirmDialog({ title: `Remove ${u.name} as a friend?`, message: 'You can add each other again later.', confirmLabel: 'Remove', danger: true })) return;
          await del(`/api/friends/${u.id}`); data.friend = 'none';
        } else {
          data.friend = (await post(`/api/friends/${u.id}`)).status;
          toast(data.friend === 'friends' ? `You and ${u.name} are now friends.` : 'Friend request sent.');
        }
        friendBtn.innerHTML = friendLabel(data.friend);
        friendBtn.classList.toggle('is-friends', data.friend === 'friends');
      } catch (error) { toast(error.message, 'error'); }
      return;
    }
    if (event.target.closest('[data-message]')) {
      try { await startChat(u.id); } catch (error) { toast(error.message, 'error'); }
    }
    const blockBtn = event.target.closest('[data-block]');
    if (blockBtn) {
      if (!data.blocked && !await confirmDialog({ title: `Block ${u.name}?`, message: 'They will not be able to message you or send requests to your listings.', confirmLabel: 'Block', danger: true })) return;
      try {
        data.blocked ? await del(`/api/blocks/${u.id}`) : await post(`/api/blocks/${u.id}`);
        data.blocked = !data.blocked;
        blockBtn.textContent = data.blocked ? 'Unblock' : 'Block';
        const m = el.querySelector('[data-message]'); if (m) m.disabled = data.blocked;
        toast(data.blocked ? 'Blocked.' : 'Unblocked.');
      } catch (error) { toast(error.message, 'error'); }
    }
    const verifyBtn = event.target.closest('[data-verify]');
    if (verifyBtn) {
      const restore = busy(verifyBtn);
      try {
        const { user } = await patch(`/api/admin/users/${u.id}/verify`, { verified: u.verification !== 'verified' });
        toast(user.verification === 'verified' ? 'Marked as a verified student.' : 'Verification removed.');
        location.hash = `#/u/${u.id}`; dispatchEvent(new HashChangeEvent('hashchange'));
      } catch (error) { restore(); toast(error.message, 'error'); }
    }
  });
}
