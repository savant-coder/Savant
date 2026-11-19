/**
 * Profile & Security
 *   Profile tab:  edit profile (validated), live preview card, completeness
 *                 ring, LinkedIn-style headline, saved profile versions
 *   Security tab: verified email, change password (strength meter), active
 *                 sessions, sign out other devices, login history
 *   Account tab:  permanent account deletion (password + typing DELETE)
 */
import { $, $$, esc, initials, formatDate, formatDateTime, timeAgo, plural } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, post, put, del } from '../core/api.js';
import { toast, openModal, confirmDialog, copyText, emptyState, busy } from '../core/ui.js';
import { renderFields, bindForm } from '../core/forms.js';
import { ring } from '../core/charts.js';
import { state } from '../core/state.js';
import { profileScore } from './dashboard.js';
import { updateUser } from '../app.js';
import { renderAuth } from './auth.js';
import { avatar, upload } from '../core/images.js';

const V = window.Validation;
const VERSION_FIELDS = [
  { name: 'title', label: 'Version title', type: 'text', required: true, minLength: 3, maxLength: 120, placeholder: 'Internship applications, November' },
  { name: 'content', label: 'Profile content', type: 'textarea', required: true, minLength: 10, maxLength: 4000, placeholder: 'Paste an About section, project summary or cover note…' }
];

const headline = u => [u.name, u.course && `${u.course} student${u.college ? ` at ${u.college}` : ''}`, u.skills].filter(Boolean).join(' | ');

function browserName(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : ua ? 'Browser' : 'Unknown';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b} on ${os}` : b;
}

function preview(u) {
  const skills = String(u.skills || '').split(',').map(s => s.trim()).filter(Boolean);
  return `<div class="row" style="gap:14px">${avatar(u.name, u.avatarUrl, 'lg')}<div style="min-width:0">
      <h2>${esc(u.name || 'Your name')}</h2><p class="muted">${esc([u.course, u.college].filter(Boolean).join(' · ') || 'Course · College')}</p>
      ${u.city ? `<p class="small muted">${icon('mapPin', 'icon-sm')} ${esc(u.city)}</p>` : ''}</div></div>
    <p class="mt" style="white-space:pre-wrap">${esc(u.bio || 'Add a short bio so people know what you do.')}</p>
    <div class="skill-tags mt">${skills.map(s => `<span class="badge accent">${esc(s)}</span>`).join('') || '<span class="small muted">No skills added yet.</span>'}</div>`;
}

async function profileTab(root, reload) {
  const u = state.user;
  const { items: versions } = await get('/api/profile-versions');
  root.innerHTML = `<div class="grid grid-2">
    <div class="card pad-lg">
      <div class="card-head"><div><h3>Edit profile</h3><p>Visible on your listings and requests.</p></div></div>
      <div class="avatar-edit">
        <label class="avatar-drop" title="Change photo">${avatar(u.name, u.avatarUrl, 'xl')}<input type="file" accept="image/jpeg,image/png,image/webp" hidden data-avatar-input><span class="avatar-overlay">${icon('edit')}</span></label>
        <div class="stack" style="gap:8px"><b>Profile photo</b><span class="small muted">Shown on your listings, comments and in the top-left corner. JPG, PNG or WebP, up to 5 MB.</span>
          <div class="row"><button type="button" class="btn btn-sm" data-avatar-pick>Upload photo</button>${u.avatarUrl ? '<button type="button" class="btn btn-sm btn-ghost btn-danger" data-avatar-remove>Remove</button>' : ''}</div></div>
      </div>
      <form id="profile-form"><div class="form-error" role="alert"></div>
        ${renderFields(V.forms.profile.filter(f => f.name === 'name'), u, 'edit')}
        <div class="form-grid">${renderFields(V.forms.profile.filter(f => ['college', 'course', 'city'].includes(f.name)), u, 'edit')}</div>
        ${renderFields(V.forms.profile.filter(f => ['skills', 'bio'].includes(f.name)), u, 'edit')}
        <div class="row"><button class="btn btn-primary" type="submit">Save profile</button><span class="small muted">${icon('mail', 'icon-sm')} ${esc(u.email)}</span></div>
      </form>
    </div>
    <div class="stack" style="gap:16px">
      <div class="card"><div class="card-head"><div><h3>Live preview</h3><p>How others see you.</p></div><div id="score-ring">${ring(profileScore(u), 64)}</div></div><div id="preview">${preview(u)}</div></div>
      <div class="card"><div class="card-head"><div><h3>Professional headline</h3><p>Ready to paste into LinkedIn or a resume.</p></div>
        <button class="btn btn-sm" data-copy-headline>${icon('copy', 'icon-sm')}Copy</button></div><p id="headline" class="mono small">${esc(headline(u))}</p></div>
      <div class="card"><div class="card-head"><div><h3>Profile versions</h3><p>Save tailored versions for different applications.</p></div>
        <button class="btn btn-sm" data-new-version>${icon('plus', 'icon-sm')}New</button></div>
        <div class="list" id="versions">${versions.map(v => `<div class="list-item" data-version="${v.id}"><div class="grow"><div class="title">${esc(v.title)}</div>
          <div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(v.content)}</div><div class="tiny muted">${esc(formatDate(v.createdAt))}</div></div>
          <button class="btn btn-ghost btn-icon btn-sm" data-use-version title="Use as bio" aria-label="Use as bio">${icon('refresh', 'icon-sm')}</button>
          <button class="btn btn-ghost btn-icon btn-sm btn-danger" data-del-version aria-label="Delete version">${icon('trash', 'icon-sm')}</button></div>`).join('') || '<p class="small muted">No saved versions yet.</p>'}</div></div>
    </div></div>`;

  const form = $('#profile-form', root);
  // Live preview updates while typing.
  form.addEventListener('input', () => {
    const draft = { ...state.user, ...Object.fromEntries(new FormData(form)) };
    $('#preview', root).innerHTML = preview(draft);
    $('#headline', root).textContent = headline(draft);
    $('#score-ring', root).innerHTML = ring(profileScore(draft), 64);
  });
  bindForm(form, V.forms.profile, {
    mode: 'edit',
    async onSubmit(values) {
      const { user } = await put('/api/profile', values);
      updateUser(user);
      toast('Profile saved.');
    }
  });
  const avatarInput = root.querySelector('[data-avatar-input]');
  avatarInput.addEventListener('change', async () => {
    const file = avatarInput.files[0];
    if (!file) return;
    root.querySelector('.avatar-drop').classList.add('busy');
    try {
      const { id } = await upload(file, 512);
      const { user } = await put('/api/profile/avatar', { mediaId: id });
      updateUser(user);
      toast('Profile photo updated.');
      reload();
    } catch (error) { toast(error.message, 'error'); root.querySelector('.avatar-drop').classList.remove('busy'); }
  });
  root.addEventListener('click', async event => {
    if (event.target.closest('[data-avatar-pick]')) return avatarInput.click();
    if (event.target.closest('[data-avatar-remove]')) {
      try { const { user } = await put('/api/profile/avatar', { mediaId: null }); updateUser(user); toast('Photo removed.'); reload(); }
      catch (error) { toast(error.message, 'error'); }
      return;
    }
    if (event.target.closest('[data-copy-headline]')) return copyText($('#headline', root).textContent);
    if (event.target.closest('[data-new-version]')) {
      return openModal({
        title: 'Save a profile version',
        body: `<form id="version-form"><div class="form-error" role="alert"></div>${renderFields(VERSION_FIELDS, { content: state.user.bio })}
          <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save version</button></div></form>`,
        onMount(el, close) {
          bindForm($('#version-form', el), VERSION_FIELDS, { async onSubmit(values) { await post('/api/profile-versions', values); close(); toast('Version saved.'); reload(); } });
        }
      });
    }
    const row = event.target.closest('[data-version]');
    if (!row) return;
    const version = versions.find(v => v.id === row.dataset.version);
    if (event.target.closest('[data-use-version]')) {
      form.elements.bio.value = version.content.slice(0, 600);
      form.dispatchEvent(new Event('input'));
      form.elements.bio.focus();
      toast('Copied into your bio. Save the profile to keep it.');
    }
    if (event.target.closest('[data-del-version]') && await confirmDialog({ title: 'Delete this version?', message: `“${version.title}” will be removed.`, confirmLabel: 'Delete', danger: true })) {
      try { await del(`/api/profile-versions/${version.id}`); toast('Version deleted.'); reload(); } catch (error) { toast(error.message, 'error'); }
    }
  });
}

async function securityTab(root, reload) {
  const [sec, google] = await Promise.all([get('/api/account/security'), get('/api/account/google')]);
  const u = state.user;
  root.innerHTML = `<div class="grid grid-2">
    <div class="stack" style="gap:16px">
      <div class="card"><div class="card-head"><div><h3>Sign-in details</h3><p>How you log in to Savant.</p></div></div>
        <div class="list">
          <div class="list-item"><span class="list-icon">${icon('mail')}</span><div class="grow"><div class="title">${esc(u.email)}</div><div class="small muted">Login email</div></div>
            ${u.emailVerified ? `<span class="badge success">${icon('checkCircle', 'icon-sm')}Verified</span>` : '<span class="badge warning">Unverified</span>'}</div>
          <div class="list-item"><span class="list-icon">${icon('calendar')}</span><div class="grow"><div class="title">Member since ${esc(formatDate(u.createdAt))}</div><div class="small muted">Last login ${u.lastLoginAt ? esc(timeAgo(u.lastLoginAt)) : '–'}</div></div></div>
          <div class="list-item"><span class="list-icon">${icon('device')}</span><div class="grow"><div class="title">${plural(sec.activeSessions, 'active session')}</div><div class="small muted">Devices currently signed in</div></div>
            <button class="btn btn-sm" data-logout-others ${sec.activeSessions <= 1 ? 'disabled' : ''}>Sign out others</button></div>
          <div class="list-item"><span class="list-icon">${icon('shield')}</span><div class="grow"><div class="title">Google account</div><div class="small muted">${google.linked ? 'A Google account is linked to this Savant account.' : 'Connect Google after confirming your Savant password.'}</div></div>
            ${google.linked ? '<span class="badge success">Linked</span>' : '<button class="btn btn-sm" data-google-link>Link Google</button>'}</div>
        </div>
      </div>
      <div class="card pad-lg"><div class="card-head"><div><h3>Change password</h3><p>Other devices are signed out after a change.</p></div></div>
        <form id="password-form"><div class="form-error" role="alert"></div>${renderFields(V.forms.changePassword)}
        <button class="btn btn-primary" type="submit">Update password</button></form></div>
    </div>
    <div class="card flush"><div style="padding:20px 20px 6px"><h3>Recent login activity</h3><p class="small muted">Successful and failed sign-in attempts on your account.</p></div>
      ${sec.events.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>When</th><th>Device</th><th>IP</th><th>Result</th></tr></thead><tbody>
        ${sec.events.map(e => `<tr><td class="nowrap">${esc(formatDateTime(e.created_at))}</td><td>${esc(browserName(e.user_agent))}</td><td class="mono small">${esc(e.ip)}</td>
        <td>${e.success ? `<span class="badge success">${icon('check', 'icon-sm')}Success</span>` : `<span class="badge danger">${icon('x', 'icon-sm')}Failed</span>`}</td></tr>`).join('')}</tbody></table></div>`
        : `<div style="padding:0 20px 20px">${emptyState({ iconName: 'shield', title: 'No activity yet' })}</div>`}
    </div></div>`;
  bindForm($('#password-form', root), V.forms.changePassword, {
    busyLabel: 'Updating…',
    async onSubmit(values, { form }) {
      await put('/api/account/password', values);
      form.reset();
      $$('.field', form).forEach(f => f.classList.remove('valid', 'invalid'));
      toast('Password updated. Other devices were signed out.');
      reload();
    }
  });
  $('[data-google-link]', root)?.addEventListener('click', () => {
    const fields = [{ name: 'password', label: 'Current Savant password', type: 'password', required: true, autocomplete: 'current-password' }];
    openModal({
      title: 'Link your Google account',
      subtitle: 'Confirm your Savant password, then choose the Google account to connect.',
      body: `<form id="google-link-form"><div class="form-error" role="alert"></div>${renderFields(fields)}
        <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">Continue to Google</button></div></form>`,
      onMount(el, close) {
        bindForm($('#google-link-form', el), fields, {
          busyLabel: 'Opening Google…',
          async onSubmit(values) {
            const { url } = await post('/api/account/google/start', values);
            if (!url || !url.startsWith('https://accounts.google.com/')) throw new Error('Google returned an invalid sign-in address.');
            close();
            window.location.assign(url);
          }
        });
      }
    });
  });
  $('[data-logout-others]', root)?.addEventListener('click', async event => {
    const restore = busy(event.currentTarget);
    try { const r = await post('/api/account/logout-others'); toast(`Signed out ${plural(r.signedOut, 'other session')}.`); reload(); }
    catch (error) { restore(); toast(error.message, 'error'); }
  });
}

function accountTab(root) {
  root.innerHTML = `<div class="card pad-lg" style="border-color:color-mix(in srgb, var(--danger) 35%, var(--border))">
    <div class="card-head"><div><h3 style="color:var(--danger)">Delete account</h3>
    <p>Permanently delete your account, profile, listings, posts and transactions. Requests you sent to others are removed too. This cannot be undone.</p></div>
    <button class="btn btn-danger-solid" data-delete-account>${icon('trash', 'icon-sm')}Delete account</button></div></div>`;
  $('[data-delete-account]', root).addEventListener('click', () => {
    const fields = [
      { name: 'password', label: 'Current password', type: 'password', required: true, autocomplete: 'current-password' },
      { name: 'confirmation', label: 'Type DELETE to confirm', type: 'text', required: true }
    ];
    openModal({
      title: 'Delete your account?',
      subtitle: 'Everything you created will be permanently removed.',
      body: `<form id="delete-form"><div class="form-error" role="alert"></div>${renderFields(fields)}
        <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-danger-solid" type="submit">Permanently delete</button></div></form>`,
      onMount(el, close) {
        const form = $('#delete-form', el);
        bindForm(form, fields, {
          busyLabel: 'Deleting…',
          async onSubmit(values) {
            if (values.confirmation !== 'DELETE') { const e = new Error('Type DELETE in capital letters to confirm.'); e.fields = { confirmation: 'Must be exactly DELETE.' }; throw e; }
            await del('/api/account', values);
            close();
            state.user = null;
            history.replaceState(null, '', location.pathname);
            renderAuth('login');
            toast('Your account has been deleted.');
          }
        });
      }
    });
  });
}

export async function renderProfile({ el }) {
  const tabs = [['profile', 'Profile', 'user'], ['security', 'Security', 'shield'], ['account', 'Account', 'alert']];
  let active = sessionStorage.getItem('os-profile-tab') || 'profile';
  el.innerHTML = `<div class="page-head"><div><h1>Profile & Security</h1><p>Your details, photo and sign-in security.</p></div></div>
    <div class="tabs" role="tablist">${tabs.map(([id, label, i]) => `<button role="tab" data-tab="${id}">${icon(i, 'icon-sm')}${label}</button>`).join('')}</div>
    <div id="tab-body"></div>`;
  const body = $('#tab-body', el);
  const show = async id => {
    active = id;
    sessionStorage.setItem('os-profile-tab', id);
    $$('[data-tab]', el).forEach(b => { b.classList.toggle('active', b.dataset.tab === id); b.setAttribute('aria-selected', b.dataset.tab === id); });
    const fresh = document.createElement('div');
    fresh.className = 'view-enter';
    try { await ({ profile: profileTab, security: securityTab, account: accountTab }[id])(fresh, () => show(id)); body.replaceChildren(fresh); }
    catch (error) { toast(error.message, 'error'); }
  };
  el.addEventListener('click', event => { const t = event.target.closest('[data-tab]'); if (t) show(t.dataset.tab); });
  await show(active);
}
