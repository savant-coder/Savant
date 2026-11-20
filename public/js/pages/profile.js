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
import { entryHtml } from './user.js';
import { badgeList, tick } from '../core/trust.js';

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
  let paymentDetails = { upi_id: '', has_qr: false };
  try { ({ details: paymentDetails } = await get('/api/account/payment-details')); } catch { /* payment settings remain available after reload if temporarily offline */ }
  root.innerHTML = `<div class="grid grid-2">
    <div class="card pad-lg">
      <div class="card-head"><div><h3>Edit profile</h3><p>Visible on your listings and requests.</p></div></div>
      <div class="avatar-edit">
        <label class="avatar-drop" title="Change photo">${avatar(u.name, u.avatarUrl, 'xl')}<input type="file" accept="image/jpeg,image/png,image/webp" hidden data-avatar-input><span class="avatar-overlay">${icon('edit')}</span></label>
        <div class="stack" style="gap:8px"><b>Profile photo</b><span class="small muted">Shown on your listings, comments and in the top-left corner. JPG, PNG or WebP, up to 5 MB.</span>
          <div class="row"><button type="button" class="btn btn-sm" data-avatar-pick>Upload photo</button>${u.avatarUrl ? '<button type="button" class="btn btn-sm btn-ghost btn-danger" data-avatar-remove>Remove</button>' : ''}</div></div>
      </div>
      <form id="username-form" class="field" style="margin-bottom:18px"><label for="f-username">Username <span class="hint">People can message you by typing this</span></label>
        <div class="row"><div class="at-input grow"><span>@</span><input id="f-username" name="username" value="${esc(u.username || '')}" maxlength="20" autocomplete="off" spellcheck="false"></div>
        <button class="btn" type="submit">Save</button></div><div class="field-error" role="alert"></div></form>
      <form id="profile-form"><div class="form-error" role="alert"></div>
        ${renderFields(V.forms.profile.filter(f => ['name', 'headline'].includes(f.name)), u, 'edit')}
        <div class="form-grid">${renderFields(V.forms.profile.filter(f => ['college', 'course', 'city'].includes(f.name)), u, 'edit')}</div>
        ${renderFields(V.forms.profile.filter(f => ['skills', 'links', 'bio'].includes(f.name)), u, 'edit')}
        <div class="row"><button class="btn btn-primary" type="submit">Save profile</button><span class="small muted">${icon('mail', 'icon-sm')} ${esc(u.email)}</span></div>
      </form>
      <section class="card pad mt profile-payment-setup" aria-labelledby="payment-setup-title">
        <div class="card-head"><div><h3 id="payment-setup-title">Private UPI payment details</h3><p>Set up how you receive payments. These details are shared only with the payer in an accepted arrangement.</p></div><a class="btn btn-sm" href="#/payments">Payments &amp; Support</a></div>
        <form id="payment-details-form" class="field"><label for="profile-upi-id">Your UPI ID</label><div class="row"><input id="profile-upi-id" name="upiId" value="${esc(paymentDetails.upi_id || '')}" maxlength="100" placeholder="name@bank" autocomplete="off"><button class="btn btn-primary" type="submit">Save UPI ID</button></div><div class="field-error" role="alert"></div></form>
        <div class="profile-qr-setup"><div><label for="profile-qr-file">QR code image</label><p class="tiny muted">PNG, JPEG or WebP, up to 120 KB.</p><input id="profile-qr-file" type="file" accept="image/png,image/jpeg,image/webp" data-profile-qr></div>
        <div class="profile-qr-preview">${paymentDetails.has_qr ? '<img data-qr-preview alt="Your saved payment QR code" src="/api/account/payment-details/qr">' : '<span class="small muted" data-qr-empty>No QR code uploaded yet.</span>'}</div>
        <div class="row"><button class="btn btn-sm btn-primary" type="button" data-save-qr>Upload QR code</button>${paymentDetails.has_qr ? '<button class="btn btn-sm btn-ghost btn-danger" type="button" data-remove-qr>Remove QR</button>' : ''}</div></div>
        <p class="tiny muted mt">Savant records payment status between participants; it does not verify bank transfers.</p>
      </section>
    </div>
    <div class="stack" style="gap:16px">
      <div class="card"><div class="card-head"><div><h3>Badges</h3><p>Earned from completed gigs, sales, sessions and reviews.</p></div><a class="btn btn-sm" href="#/u/${u.id}">Public profile</a></div><div id="my-badges"><div class="skeleton" style="height:40px"></div></div></div>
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

  get('/api/profile/badges').then(({ badges }) => { const slot = root.querySelector('#my-badges'); if (slot) slot.innerHTML = badgeList(badges); }).catch(() => {});
  const userForm = $('#username-form', root);
  userForm.addEventListener('submit', async e => {
    e.preventDefault();
    const err = userForm.querySelector('.field-error');
    err.textContent = '';
    try { const { user } = await put('/api/profile/username', { username: userForm.elements.username.value }); updateUser(user); toast(`You are now @${user.username}.`); }
    catch (error) { err.textContent = error.message; }
  });
  const paymentForm = $('#payment-details-form', root);
  paymentForm.addEventListener('submit', async event => {
    event.preventDefault(); const button = paymentForm.querySelector('button[type=submit]'); button.disabled = true;
    try { await put('/api/account/payment-details', { upiId: paymentForm.elements.upiId.value.trim() }); toast('UPI ID saved privately.'); }
    catch (error) { paymentForm.querySelector('.field-error').textContent = error.message || 'Could not save the UPI ID.'; }
    finally { button.disabled = false; }
  });
  const qrInput = root.querySelector('[data-profile-qr]');
  root.querySelector('[data-save-qr]').addEventListener('click', async event => {
    const file = qrInput.files[0]; if (!file) return toast('Choose your QR image first.', 'error');
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 120 * 1024) return toast('Choose a PNG, JPEG or WebP image up to 120 KB.', 'error');
    const button = event.currentTarget; button.disabled = true;
    try {
      const imageData = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('Could not read that image.')); reader.readAsDataURL(file); });
      await put('/api/account/payment-details/qr', { imageData });
      let preview = root.querySelector('[data-qr-preview]'); if (!preview) { preview = document.createElement('img'); preview.dataset.qrPreview = ''; preview.alt = 'Your saved payment QR code'; root.querySelector('.profile-qr-preview').replaceChildren(preview); }
      preview.src = '/api/account/payment-details/qr?updated=' + Date.now(); toast('QR code uploaded privately.'); reload();
    } catch (error) { toast(error.message || 'Could not upload the QR code.', 'error'); }
    finally { button.disabled = false; }
  });
  root.querySelector('[data-remove-qr]')?.addEventListener('click', async event => {
    const button = event.currentTarget; button.disabled = true;
    try { await del('/api/account/payment-details/qr'); toast('QR code removed.'); reload(); }
    catch (error) { toast(error.message || 'Could not remove the QR code.', 'error'); button.disabled = false; }
  });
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
      <div class="card"><div class="card-head"><div><h3>Who can message you</h3><p>Friends, people you are working with, and buyers asking about your listings can always reach you.</p></div></div>
        <label class="switch"><input type="checkbox" id="allow-dms" ${state.user.allowDms !== false ? 'checked' : ''}><span class="switch-ui" aria-hidden="true"></span><span>Let anyone message me by my username</span></label>
        <p class="tiny muted mt">Turn this off and only friends can start a new chat with you.</p></div>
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
  root.querySelector('#allow-dms').addEventListener('change', async e => {
    try { const { user } = await put('/api/profile/privacy', { allowDms: e.target.checked }); updateUser(user); toast(user.allowDms ? 'Anyone can message you now.' : 'Only friends can start new chats with you.'); }
    catch (error) { e.target.checked = !e.target.checked; toast(error.message, 'error'); }
  });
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


/* ------------------------------ Background tab ------------------------------ */
const ENTRY_COPY = {
  experience: { title: 'Experience', add: 'Add experience', titleLabel: 'Role', orgLabel: 'Company or club', fieldLabel: 'Type (internship, part-time…)' },
  education: { title: 'Education', add: 'Add education', titleLabel: 'Degree or school level', orgLabel: 'School or college', fieldLabel: 'Field of study' },
  certification: { title: 'Licences and certifications', add: 'Add certification', titleLabel: 'Certificate name', orgLabel: 'Issued by', fieldLabel: 'Credential ID' }
};

function openEntryEditor(type, item, onSaved) {
  const copy = ENTRY_COPY[type];
  const fields = V.forms.entry.map(f => f.name === 'title' ? { ...f, label: copy.titleLabel } : f.name === 'org' ? { ...f, label: copy.orgLabel } : f.name === 'field' ? { ...f, label: copy.fieldLabel } : f);
  const byName = n => fields.filter(f => n.includes(f.name));
  openModal({
    title: item ? `Edit ${copy.title.toLowerCase()}` : copy.add,
    body: `<form id="entry-form"><div class="form-error" role="alert"></div>
      ${renderFields(byName(['title', 'org']), item || {}, item ? 'edit' : 'create')}
      <div class="form-grid">${renderFields(byName(['field', 'grade', 'startDate', 'endDate']), item || {}, item ? 'edit' : 'create')}</div>
      ${renderFields(byName(['url', 'description']), item || {}, item ? 'edit' : 'create')}
      <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save</button></div></form>`,
    onMount(el, close) {
      bindForm($('#entry-form', el), fields, {
        mode: item ? 'edit' : 'create',
        async onSubmit(values) {
          item ? await put(`/api/profile/entries/${item.id}`, { ...values, type }) : await post('/api/profile/entries', { ...values, type });
          close(); toast('Saved.'); onSaved();
        }
      });
    }
  });
}

async function backgroundTab(root, reload) {
  const [{ items }, { user }] = await Promise.all([get('/api/profile/entries'), get('/api/profile/resume')]);
  const cv = user.resume;
  const group = type => `<div class="card"><div class="card-head"><div><h3>${ENTRY_COPY[type].title}</h3></div>
      <button class="btn btn-sm" data-add-entry="${type}">${icon('plus', 'icon-sm')}${ENTRY_COPY[type].add}</button></div>
      <div class="entries">${items.filter(e => e.type === type).map(e => entryHtml(e, { editable: true })).join('') || '<p class="small muted">Nothing added yet.</p>'}</div></div>`;
  root.innerHTML = `<div class="profile-grid">
    <div class="stack" style="gap:16px">${group('experience')}${group('education')}${group('certification')}</div>
    <div class="stack" style="gap:16px">
      <div class="card"><div class="card-head"><div><h3>CV</h3><p>Attached when you apply. Some posters require one.</p></div></div>
        ${cv ? `<a class="cv-chip" href="${esc(cv.url)}" target="_blank" rel="noopener">${icon('layers', 'icon-sm')}<span class="grow">${esc(cv.name)}</span><span class="tiny muted">${Math.round(cv.size / 1024)} KB</span></a>` : '<p class="small muted">No CV yet.</p>'}
        <div class="row mt"><label class="btn btn-sm">${icon('download', 'icon-sm')}${cv ? 'Replace PDF' : 'Upload PDF'}<input type="file" accept="application/pdf" hidden data-cv-upload></label>
          ${cv ? '<button class="btn btn-ghost btn-sm btn-danger" data-cv-remove>Remove</button>' : ''}</div>
        <p class="tiny muted mt">PDF only, up to 2 MB. Only people you apply to can open it.</p></div>
      <div class="card"><h3 style="margin-bottom:6px">How others see this</h3><p class="small muted">Everything here appears on your public profile.</p>
        <a class="btn btn-sm mt" href="#/u/${state.user.id}">View public profile ${icon('arrowRight', 'icon-sm')}</a></div>
    </div></div>`;

  root.addEventListener('click', async event => {
    const add = event.target.closest('[data-add-entry]');
    if (add) return openEntryEditor(add.dataset.addEntry, null, reload);
    const edit = event.target.closest('[data-edit-entry]');
    if (edit) { const e = items.find(x => x.id === edit.dataset.editEntry); return openEntryEditor(e.type, e, reload); }
    const remove = event.target.closest('[data-del-entry]');
    if (remove && await confirmDialog({ title: 'Remove this entry?', message: 'It will disappear from your public profile.', confirmLabel: 'Remove', danger: true })) {
      try { await del(`/api/profile/entries/${remove.dataset.delEntry}`); toast('Removed.'); reload(); } catch (error) { toast(error.message, 'error'); }
    }
    if (event.target.closest('[data-cv-remove]')) {
      try { const { user: u } = await put('/api/profile/resume', { fileId: null }); updateUser(u); toast('CV removed.'); reload(); } catch (error) { toast(error.message, 'error'); }
    }
  });
  root.querySelector('[data-cv-upload]').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.type !== 'application/pdf') return toast('CVs must be PDF files.', 'error');
    if (f.size > 2 * 1024 * 1024) return toast('That PDF is larger than 2 MB.', 'error');
    try {
      const res = await fetch('/api/files', { method: 'POST', credentials: 'same-origin', body: f, headers: { 'Content-Type': 'application/pdf', 'X-File-Name': f.name.slice(0, 120) } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      const { user: u } = await put('/api/profile/resume', { fileId: data.file.id });
      updateUser(u); toast('CV saved.'); reload();
    } catch (error) { toast(error.message, 'error'); }
  });
}

export async function renderProfile({ el }) {
  const tabs = [['profile', 'Profile', 'user'], ['background', 'Experience & education', 'graduation'], ['security', 'Security', 'shield'], ['account', 'Account', 'alert']];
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
    try { await ({ profile: profileTab, background: backgroundTab, security: securityTab, account: accountTab }[id])(fresh, () => show(id)); body.replaceChildren(fresh); }
    catch (error) { toast(error.message, 'error'); }
  };
  el.addEventListener('click', event => { const t = event.target.closest('[data-tab]'); if (t) show(t.dataset.tab); });
  await show(active);
}
