/**
 * Generic listings page used by Gig Exchange, Campus Bazaar, Tutor Exchange,
 * Opportunity Radar, Competition Arena and Startup Central.
 *
 * Read:   card grid or sortable table, instant search, category chips,
 *         status filter, sort menu, "only mine" and result count
 * Create: validated modal form       Update: same form, pre-filled
 * Delete: confirmation dialog        Extras: bookmarks, requests, quick status change
 */
import { $, $$, esc, money, formatDate, daysLeft, timeAgo, prefs, plural } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, post, put, del } from '../core/api.js';
import { toast, openModal, confirmDialog, emptyState, statusBadge, busy } from '../core/ui.js';
import { renderFields, bindForm } from '../core/forms.js';
import { modules } from '../modules.js';
import { photoPicker, avatar, gallery, bindGalleries } from '../core/images.js';
import { tick, ratingChip, personLink } from '../core/trust.js';
import { startChat } from './messages.js';
import { state } from '../core/state.js';

const V = window.Validation;

/* ------------------------------- Rendering -------------------------------- */
const titleOf = (kind, x) => x[V.resources[kind].titleField] || x.title || x.name;

function priceHtml(kind, x) {
  const m = modules[kind];
  if (!m.price) return '';
  return `<span class="price">${money(x[m.price.field])}${m.price.suffix ? `<small>${m.price.suffix}</small>` : ''}</span>`;
}

function statusLine(kind, x) {
  const parts = [];
  if (x.status && (x.is_mine || !['Open', 'Available', 'Approved'].includes(x.status))) parts.push(statusBadge(x.status));
  if (modules[kind].deadline && x.deadline) { const d = daysLeft(x.deadline); parts.push(`<span class="badge ${d.tone}">${icon('calendar', 'icon-sm')}${esc(d.text)}</span>`); }
  if (x.is_mine) parts.push('<span class="badge ink">Yours</span>');
  return parts.join('');
}

/** Primary / secondary buttons depend on whether the viewer owns the record. */
function actionsHtml(kind, x) {
  const m = modules[kind];
  const save = `<button class="btn btn-ghost btn-icon btn-sm" data-act="save" title="${x.saved ? 'Remove from saved' : 'Save for later'}" aria-pressed="${x.saved}" aria-label="Save">
    ${icon('bookmark', '')}</button>`;
  if (x.is_mine) {
    const quick = kind === 'gigs' && x.status === 'Open' ? `<button class="btn btn-sm" data-act="status" data-status="Completed">${icon('check', 'icon-sm')}Complete</button>`
      : kind === 'products' && x.status === 'Available' ? `<button class="btn btn-sm" data-act="status" data-status="Sold">${icon('check', 'icon-sm')}Mark sold</button>` : '';
    return `${x.request_count ? `<a class="btn btn-sm" href="#/inbox">${icon('inbox', 'icon-sm')}${plural(x.request_count, 'request')}</a>` : ''}${quick}
      <span class="spacer"></span>
      <button class="btn btn-ghost btn-icon btn-sm" data-act="edit" title="Edit" aria-label="Edit">${icon('edit')}</button>
      <button class="btn btn-ghost btn-icon btn-sm btn-danger" data-act="delete" title="Delete" aria-label="Delete">${icon('trash')}</button>`;
  }
  const closed = ['Completed', 'Sold', 'Archived', 'Closed', 'In progress'].includes(x.status) || (m.deadline && daysLeft(x.deadline).days < 0);
  const request = x.my_request === 'Pending' ? `<button class="btn btn-sm" disabled>${icon('clock', 'icon-sm')}Request sent</button>`
    : x.my_request === 'Accepted' ? `<a class="btn btn-sm" href="#/inbox" style="color:var(--success)">${icon('checkCircle', 'icon-sm')}Accepted</a>`
    : closed ? `<button class="btn btn-sm" disabled>Closed</button>`
    : `<button class="btn btn-primary btn-sm" data-act="request">${icon('send', 'icon-sm')}${esc(m.request.label)}</button>`;
  const chat = `<button class="btn btn-ghost btn-icon btn-sm" data-act="message" title="Message ${esc(x.owner_name || 'the poster')}" aria-label="Message the poster">${icon('message')}</button>`;
  return `${request}<span class="spacer"></span>${chat}${save}`;
}

export function cardHtml(kind, x) {
  const m = modules[kind];
  const meta = m.meta(x).filter(([, v]) => v).map(([i, v]) => `<span>${icon(i, 'icon-sm')}${esc(v)}</span>`).join('');
  const description = x.description || '';
  const images = x.images || [];
  const cover = images.length
    ? `<img src="${esc(images[0])}" alt="" loading="lazy" decoding="async">${images.length > 1 ? `<span class="cover-count">${icon('layers', 'icon-sm')}${images.length}</span>` : ''}`
    : `<span class="cover-art" aria-hidden="true">${icon(m.icon)}<i></i><i></i><i></i></span>`;
  return `<article class="card item-card" data-id="${x.id}" data-kind="${kind}">
    <button class="card-cover ${images.length ? '' : 'is-empty'}" data-act="view" tabindex="-1" aria-hidden="true">${cover}
      <span class="cover-tags"><span class="badge accent">${esc(m.tag(x))}</span>${statusLine(kind, x)}</span></button>
    <div class="top"><h3><button class="link-btn" data-act="view">${esc(titleOf(kind, x))}</button></h3>${priceHtml(kind, x)}</div>
    ${description ? `<p class="desc">${esc(description)}</p>` : ''}
    <div class="meta">${meta}</div>
    <div class="poster">${avatar(x.owner_name, x.owner_avatar, 'xs')}${personLink(x.owner_id, x.owner_name, x.owner_verification)}${ratingChip(x.owner_rating, x.owner_reviews)}<span class="muted">· ${esc(timeAgo(x.created_at))}</span></div>
    ${x.requiredSkills || x.requiresResume ? `<div class="wants">${x.requiresResume ? `<span class="want">${icon('layers', 'icon-sm')}CV required</span>` : ''}${String(x.requiredSkills || '').split(',').map(t => t.trim()).filter(Boolean).slice(0, 4).map(t => `<span class="want">${esc(t)}</span>`).join('')}</div>` : ''}
    <div class="foot">${actionsHtml(kind, x)}</div>
  </article>`;
}

function tableHtml(kind, items, sort) {
  const m = modules[kind];
  const cell = (x, [key, , type]) => {
    if (type === 'money') return `<td class="num">${money(x[key])}</td>`;
    if (type === 'status') return `<td>${statusBadge(x[key])}</td>`;
    if (type === 'date') return `<td class="nowrap">${esc(formatDate(x[key]))}</td>`;
    if (key === m.columns[0][0]) return `<td><button class="link-btn" data-act="view" style="color:var(--text);font-weight:600;text-align:left">${esc(x[key])}</button>${x.is_mine ? ' <span class="badge accent">Yours</span>' : ''}</td>`;
    return `<td>${esc(x[key])}</td>`;
  };
  return `<div class="card flush"><div class="table-wrap"><table class="table">
    <thead><tr>${m.columns.map(([key, label, type]) => `<th class="sortable ${sort.key === key ? 'sorted' : ''} ${type === 'money' ? 'num' : ''}" data-sort="${key}" aria-sort="${sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}">${esc(label)}<span class="arrow">${sort.key === key && sort.dir === -1 ? '↓' : '↑'}</span></th>`).join('')}<th></th></tr></thead>
    <tbody>${items.map(x => `<tr data-id="${x.id}" data-kind="${kind}">${m.columns.map(c => cell(x, c)).join('')}<td><div class="actions">${actionsHtml(kind, x).replace('<span class="spacer"></span>', '')}</div></td></tr>`).join('')}</tbody>
  </table></div></div>`;
}

/* ------------------------------ Modals: CRUD ------------------------------ */
/** Create (item = null) or edit an existing record. Calls onSaved(item). */
/** What each module's photos are for, shown under the picker. */
const PHOTO_HINT = {
  products: 'Show the item from a few angles. The first photo is the cover.',
  gigs: 'Add a reference, mood board or sample of what you need.',
  tutors: 'A friendly photo of you works best.',
  startups: 'Logo first, then product shots or the team.',
  opportunities: 'Office, team or a poster for the role.',
  competitions: 'The event poster or past photos.'
};

export function openEditor(kind, item, onSaved) {
  const def = V.resources[kind];
  const mode = item ? 'edit' : 'create';
  const original = item ? Object.fromEntries(def.fields.map(f => [f.name, item[f.name]])) : null;
  const pairs = ['budget', 'price', 'rate', 'stipend', 'prize', 'amount', 'category', 'type', 'level', 'mode', 'condition', 'city', 'location', 'stage', 'founder', 'organization', 'organizer', 'deadline', 'date'];
  // Put short fields side by side; long text fields span the full width.
  const half = def.fields.filter(f => pairs.includes(f.name) && !(f.editOnly && mode === 'create'));
  const full = def.fields.filter(f => !half.includes(f));
  const title = full.filter(f => f.type !== 'textarea' && f.name !== 'status');
  const rest = full.filter(f => !title.includes(f));
  openModal({
    title: `${item ? 'Edit' : 'New'} ${def.singular}`,
    subtitle: def.moderated && !item ? 'Submissions are reviewed by an admin before everyone can see them.' : def.moderated ? 'Edits are re-reviewed by an admin.' : '',
    wide: true,
    body: `<form id="editor" data-kind="${kind}"><div class="form-error" role="alert"></div>
      ${renderFields(title, item || {}, mode)}
      <div class="form-grid">${renderFields(half, item || {}, mode)}</div>
      ${renderFields(rest, item || {}, mode)}
      ${def.private ? '' : '<div id="editor-photos" class="field"></div>'}
      <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">${item ? 'Save changes' : `Create ${def.singular}`}</button></div></form>`,
    onMount(el, close) {
      const photos = def.private ? null : photoPicker($('#editor-photos', el), { initial: item ? item.images || [] : [], hint: PHOTO_HINT[kind] || 'The first photo becomes the cover.' });
      bindForm($('#editor', el), def.fields, {
        mode, original,
        async onSubmit(values) {
          if (photos && photos.pending()) throw new Error('Wait for the photos to finish uploading.');
          if (photos) values.images = photos.ids();
          const result = item ? await put(`/api/${kind}/${item.id}`, values) : await post(`/api/${kind}`, values);
          close();
          toast(item ? 'Changes saved.' : def.moderated ? 'Submitted for admin review.' : `${def.singular[0].toUpperCase()}${def.singular.slice(1)} created.`);
          onSaved(result.item, !item);
        }
      });
    }
  });
}

/**
 * Choose which CV to send: the one saved on your profile, or a new PDF.
 * Returns { id(), pending() }.
 */
function cvPicker(root) {
  let fileId = state.user.resumeId || null;
  let fileName = null;
  let uploading = false;
  const draw = () => {
    root.innerHTML = fileId
      ? `<div class="cv-chip">${icon('layers', 'icon-sm')}<span class="grow">${esc(fileName || 'CV from your profile')}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-cv-change>Use a different file</button><button type="button" class="btn btn-ghost btn-icon btn-sm" data-cv-clear aria-label="Do not attach">${icon('x', 'icon-sm')}</button></div>`
      : `<label class="cv-drop">${uploading ? '<span class="spinner"></span> Uploading…' : `${icon('download', 'icon-sm')} Attach a PDF (max 2 MB)`}<input type="file" accept="application/pdf" hidden data-cv-input></label>`;
  };
  root.addEventListener('click', e => {
    if (e.target.closest('[data-cv-clear]')) { fileId = null; draw(); }
    if (e.target.closest('[data-cv-change]')) { fileId = null; draw(); root.querySelector('[data-cv-input]').click(); }
  });
  root.addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    if (f.type !== 'application/pdf') return toast('CVs must be PDF files.', 'error');
    if (f.size > 2 * 1024 * 1024) return toast('That PDF is larger than 2 MB.', 'error');
    uploading = true; draw();
    try {
      const res = await fetch('/api/files', { method: 'POST', credentials: 'same-origin', body: f, headers: { 'Content-Type': 'application/pdf', 'X-File-Name': f.name.slice(0, 120) } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      fileId = data.file.id; fileName = data.file.name;
      // Clear the "attach your CV" error now that one is attached.
      const field = root.closest('[data-field]');
      if (field) { field.classList.remove('invalid'); const err = field.querySelector('.field-error'); if (err) err.innerHTML = ''; }
      const banner = root.closest('form') && root.closest('form').querySelector('.form-error');
      if (banner) banner.innerHTML = '';
    } catch (error) { toast(error.message, 'error'); }
    uploading = false; draw();
  });
  draw();
  return { id: () => fileId, pending: () => uploading };
}

export function openRequest(kind, x, onSent) {
  const r = modules[kind].request;
  const fields = V.forms.request.map(f => f.name === 'message'
    ? { ...f, label: r.message, placeholder: r.messagePlaceholder }
    : { ...f, label: r.detail, placeholder: r.detailType === 'number' ? 'e.g. 2500' : '' });
  const wanted = String(x.requiredSkills || '').split(',').map(t => t.trim()).filter(Boolean);
  const mine = String(state.user.skills || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
  const canAttach = V.resources[kind].fields.some(f => f.name === 'requiresResume') || kind === 'opportunities';
  openModal({
    title: r.title,
    subtitle: `${titleOf(kind, x)}${x.owner_name ? ` · ${x.owner_name}` : ''}`,
    body: `<form id="request-form" data-kind="${kind}"><div class="form-error" role="alert"></div>
      ${wanted.length ? `<div class="field"><div class="label">They are looking for</div><div class="skill-tags">${wanted.map(t => `<span class="skill ${mine.includes(t.toLowerCase()) ? 'match' : ''}">${mine.includes(t.toLowerCase()) ? icon('check', 'icon-sm') : ''}${esc(t)}</span>`).join('')}</div>
        <div class="field-help">${wanted.filter(t => mine.includes(t.toLowerCase())).length} of ${wanted.length} match the skills on your profile.</div></div>
        <div class="field"><label for="f-applicantSkills">Your relevant skills <span class="hint">Optional</span></label><input id="f-applicantSkills" name="applicantSkills" maxlength="300" value="${esc(state.user.skills || '')}"></div>` : ''}
      ${renderFields(fields)}
      ${canAttach ? `<div class="field" data-field="resume"><div class="label">CV ${x.requiresResume ? '<span class="hint">Required by the poster</span>' : '<span class="hint">Optional</span>'}</div><div id="cv-slot"></div><div class="field-error" role="alert"></div></div>` : ''}
      <p class="small muted" style="margin:-4px 0 14px">${icon('lock', 'icon-sm')} Your email is shared only if the owner accepts. You can message them any time.</p>
      <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">${icon('send', 'icon-sm')}Send</button></div></form>`,
    onMount(el, close) {
      const cv = canAttach ? cvPicker($('#cv-slot', el)) : null;
      // Live skills match as the applicant edits their skills.
      const skillsInput = el.querySelector('[name="applicantSkills"]');
      if (skillsInput) skillsInput.addEventListener('input', () => {
        const have = skillsInput.value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
        el.querySelectorAll('.skill-tags .skill').forEach((chip, i) => chip.classList.toggle('match', have.includes(wanted[i].toLowerCase())));
        const help = el.querySelector('.skill-tags + .field-help');
        if (help) help.textContent = `${wanted.filter(t => have.includes(t.toLowerCase())).length} of ${wanted.length} match your skills.`;
      });
      bindForm($('#request-form', el), fields, {
        busyLabel: 'Sending…',
        async onSubmit(values) {
          if (cv && cv.pending()) throw new Error('Wait for the CV to finish uploading.');
          const resumeId = cv ? cv.id() : null;
          if (x.requiresResume && !resumeId) { const e = new Error('This poster asks for a CV. Attach one to apply.'); e.fields = { resume: 'Attach your CV.' }; throw e; }
          await post('/api/requests', { kind, targetId: x.id, ...values, resumeId, applicantSkills: values.applicantSkills });
          close();
          toast('Request sent. You can track it in your Inbox.');
          onSent();
        }
      });
    }
  });
}

function openDetail(kind, x, handlers) {
  const m = modules[kind];
  const def = V.resources[kind];
  const rows = def.fields.filter(f => !['description', V.resources[kind].titleField].includes(f.name)).map(f => {
    let v = x[f.name];
    if (v === undefined || v === null || v === '') return '';
    if (f.type === 'number') v = money(v);
    if (f.type === 'date') v = formatDate(v);
    return `<div class="list-item"><span class="small muted" style="width:140px">${esc(f.label.replace(/ \(₹\)/, ''))}</span><b>${esc(v)}</b></div>`;
  }).join('');
  openModal({
    title: titleOf(kind, x),
    subtitle: `${m.title} · posted by ${x.owner_name || 'a student'} ${x.created_at ? timeAgo(x.created_at) : ''}`,
    wide: true,
    body: `<div data-kind="${kind}"><div class="row wrap" style="gap:6px;margin-bottom:12px"><span class="badge accent">${esc(m.tag(x))}</span>${statusLine(kind, x)}</div>
      ${gallery(x.images)}
      ${x.description ? `<p style="white-space:pre-wrap;margin:14px 0 12px">${esc(x.description)}</p>` : ''}
      <div class="poster" style="margin-bottom:6px">${avatar(x.owner_name, x.owner_avatar, 'sm')}${personLink(x.owner_id, x.owner_name, x.owner_verification)}${ratingChip(x.owner_rating, x.owner_reviews)}<span class="muted">· posted ${esc(timeAgo(x.created_at))}</span></div>
      <div class="list">${rows}</div>
      <div class="foot row" style="margin-top:18px" data-id="${x.id}" data-kind="${kind}">${actionsHtml(kind, x)}</div></div>`,
    onMount(el, close) { bindGalleries(el); el.addEventListener('click', event => handlers(event, close)); }
  });
}

/**
 * Shared click handling for cards / rows / detail modals. Used by this page
 * and by the Saved page. `store` provides get(id) and refresh().
 */
export function handleItemAction(event, store, closeModal) {
  const button = event.target.closest('[data-act]');
  if (!button) return;
  const host = button.closest('[data-id]');
  const kind = host.dataset.kind;
  const item = store.get(host.dataset.id, kind);
  if (!item) return;
  const act = button.dataset.act;
  const done = () => { closeModal && closeModal(); store.refresh(); };

  if (act === 'view') return openDetail(kind, item, (e, close) => handleItemAction(e, store, close));
  if (act === 'message') { closeModal && closeModal(); return startChat(item.owner_id, { kind, listingId: item.id }).catch(error => toast(error.message, 'error')); }
  if (act === 'edit') { closeModal && closeModal(); return openEditor(kind, item, () => store.refresh()); }
  if (act === 'request') { closeModal && closeModal(); return openRequest(kind, item, () => store.refresh()); }
  if (act === 'delete') {
    return confirmDialog({ title: `Delete this ${V.resources[kind].singular}?`, message: `“${titleOf(kind, item)}” will be permanently removed. This cannot be undone.`, confirmLabel: 'Delete', danger: true })
      .then(async ok => {
        if (!ok) return;
        try { await del(`/api/${kind}/${item.id}`); toast('Deleted.'); done(); } catch (error) { toast(error.message, 'error'); }
      });
  }
  if (act === 'status') {
    const restore = busy(button);
    const values = Object.fromEntries(V.resources[kind].fields.map(f => [f.name, item[f.name]]));
    return put(`/api/${kind}/${item.id}`, { ...values, status: button.dataset.status })
      .then(() => { toast(`Marked as ${button.dataset.status.toLowerCase()}.`); done(); })
      .catch(error => { restore(); toast(error.message, 'error'); });
  }
  if (act === 'save') {
    return post('/api/bookmarks', { kind, targetId: item.id }).then(({ saved }) => {
      item.saved = saved;
      $$(`[data-id="${item.id}"] [data-act="save"]`).forEach(b => { b.setAttribute('aria-pressed', saved); b.title = saved ? 'Remove from saved' : 'Save for later'; b.classList.add('pulse'); setTimeout(() => b.classList.remove('pulse'), 300); });
      toast(saved ? 'Saved. Find it under “Saved”.' : 'Removed from saved.');
      store.onSaveToggle && store.onSaveToggle(item, saved);
    }).catch(error => toast(error.message, 'error'));
  }
}

/* --------------------------------- Page ----------------------------------- */
export async function renderListings(kind, { el, isCurrent }) {
  const m = modules[kind];
  const hasDeadline = Boolean(m.deadline);
  const view = { q: '', chip: 'All', status: 'All', mine: false, sort: hasDeadline ? 'deadline' : 'newest', layout: prefs.get(`layout-${kind}`, 'grid'), tableSort: { key: null, dir: 1 } };
  let items = (await get(`/api/${kind}`)).items;

  // Deadline-driven modules sort by deadline, recency and reward; marketplaces by price.
  const sortOptions = hasDeadline
    ? [['deadline', 'Deadline soonest'], ['newest', 'Newest first'], ['high', kind === 'opportunities' ? 'Highest stipend' : 'Highest prize pool'], ['az', 'A → Z']]
    : [['newest', 'Newest first'], ['oldest', 'Oldest first'], ...(m.price ? [['low', 'Lowest price'], ['high', 'Highest price']] : []), ['az', 'A → Z']];
  el.innerHTML = `
    <div class="page-head"><div><span class="eyebrow"><span class="dot"></span>Module ${String(Object.keys(modules).indexOf(kind) + 1).padStart(2, '0')} · ${plural(items.length, 'listing')}</span><h1 style="margin-top:12px">${esc(m.title)}</h1><p>${esc(m.description)}</p></div>
      <div class="actions"><button class="btn btn-primary" data-new>${icon('plus', 'icon-sm')}${esc(m.addLabel)}</button></div></div>
    <div class="toolbar">
      <div class="search-box">${icon('search')}<input class="input" id="list-q" type="search" placeholder="Search ${esc(m.title)}…" aria-label="Search"></div>
      ${m.statusFilter ? `<select class="input" id="list-status" aria-label="Status"><option value="All">Any status</option>${m.statusFilter.map(s => `<option>${s}</option>`).join('')}</select>` : ''}
      <select class="input" id="list-sort" aria-label="Sort">${sortOptions.map(([v, l]) => `<option value="${v}" ${view.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <label class="checkbox"><input type="checkbox" id="list-mine"> Only mine</label>
      <div class="segmented" role="group" aria-label="Layout"><button data-layout="grid" aria-label="Card view">${icon('grid', 'icon-sm')}</button><button data-layout="table" aria-label="Table view">${icon('list', 'icon-sm')}</button></div>
    </div>
    <div class="chips" id="list-chips">${['All', ...m.chips].map(c => `<button class="chip ${c === 'All' ? 'active' : ''}" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <div class="result-count" id="list-count" aria-live="polite"></div>
    <div id="list-body"></div>`;

  const body = $('#list-body', el);
  const priceKey = m.price && m.price.field;

  function visible() {
    const q = view.q.toLowerCase();
    let list = items.filter(x => !q || Object.values(x).some(v => typeof v === 'string' && v.toLowerCase().includes(q)));
    if (view.chip !== 'All') list = list.filter(x => x[m.filterField] === view.chip);
    if (view.status !== 'All') list = list.filter(x => x.status === view.status);
    if (view.mine) list = list.filter(x => x.is_mine);
    const by = {
      newest: (a, b) => new Date(b.created_at) - new Date(a.created_at),
      oldest: (a, b) => new Date(a.created_at) - new Date(b.created_at),
      low: (a, b) => a[priceKey] - b[priceKey],
      high: (a, b) => b[priceKey] - a[priceKey],
      az: (a, b) => String(titleOf(kind, a)).localeCompare(String(titleOf(kind, b))),
      deadline: (a, b) => String(a.deadline).localeCompare(String(b.deadline))
    }[view.sort];
    list = [...list].sort(by);
    if (view.layout === 'table' && view.tableSort.key) {
      const { key, dir } = view.tableSort;
      list.sort((a, b) => (typeof a[key] === 'number' ? a[key] - b[key] : String(a[key] ?? '').localeCompare(String(b[key] ?? ''))) * dir);
    }
    return list;
  }

  function draw() {
    const list = visible();
    $('#list-count', el).textContent = items.length ? `Showing ${list.length} of ${plural(items.length, 'listing')}` : '';
    $$('[data-layout]', el).forEach(b => b.classList.toggle('active', b.dataset.layout === view.layout));
    if (!items.length) {
      body.innerHTML = emptyState({ iconName: m.icon, title: 'Nothing here yet', text: `Be the first to add to ${m.title}.`, action: `<button class="btn btn-primary" data-new>${icon('plus', 'icon-sm')}${esc(m.addLabel)}</button>` });
      return;
    }
    if (!list.length) {
      body.innerHTML = emptyState({ iconName: 'filter', title: 'No matches', text: 'Try a different search or clear the filters.', action: '<button class="btn" data-clear>Clear filters</button>' });
      return;
    }
    body.innerHTML = view.layout === 'table' ? tableHtml(kind, list, view.tableSort) : `<div class="cards stagger">${list.map(x => cardHtml(kind, x)).join('')}</div>`;
    const highlight = sessionStorage.getItem('os-highlight');
    if (highlight) {
      sessionStorage.removeItem('os-highlight');
      const node = body.querySelector(`[data-id="${highlight}"]`);
      if (node) { node.scrollIntoView({ block: 'center' }); node.style.boxShadow = '0 0 0 3px var(--accent)'; setTimeout(() => { node.style.boxShadow = ''; }, 1800); }
    }
  }

  const store = {
    get: id => items.find(x => x.id === id),
    async refresh() {
      if (!isCurrent()) return;
      items = (await get(`/api/${kind}`)).items;
      draw();
    }
  };

  // Toolbar events
  $('#list-q', el).addEventListener('input', event => { view.q = event.target.value; draw(); });
  $('#list-sort', el).addEventListener('change', event => { view.sort = event.target.value; view.tableSort.key = null; draw(); });
  $('#list-status', el)?.addEventListener('change', event => { view.status = event.target.value; draw(); });
  $('#list-mine', el).addEventListener('change', event => { view.mine = event.target.checked; draw(); });
  el.addEventListener('click', event => {
    const chip = event.target.closest('[data-chip]');
    if (chip) { view.chip = chip.dataset.chip; $$('[data-chip]', el).forEach(c => c.classList.toggle('active', c === chip)); return draw(); }
    const layout = event.target.closest('[data-layout]');
    if (layout) { view.layout = layout.dataset.layout; prefs.set(`layout-${kind}`, view.layout); return draw(); }
    const th = event.target.closest('[data-sort]');
    if (th) { const key = th.dataset.sort; view.tableSort = { key, dir: view.tableSort.key === key ? -view.tableSort.dir : 1 }; return draw(); }
    if (event.target.closest('[data-new]')) return openEditor(kind, null, () => store.refresh());
    if (event.target.closest('[data-clear]')) {
      Object.assign(view, { q: '', chip: 'All', status: 'All', mine: false });
      $('#list-q', el).value = ''; $('#list-mine', el).checked = false;
      if ($('#list-status', el)) { $('#list-status', el).value = 'All'; $('#list-status', el).dispatchEvent(new Event('sv-sync')); }
      $$('[data-chip]', el).forEach(c => c.classList.toggle('active', c.dataset.chip === 'All'));
      return draw();
    }
    handleItemAction(event, store);
  });

  draw();
  if (sessionStorage.getItem('os-open-create') === kind) {
    sessionStorage.removeItem('os-open-create');
    setTimeout(() => openEditor(kind, null, () => store.refresh()), 60);
  }
}
