/**
 * Help & Redressal (#/support, #/support/<ticket id>).
 *
 * Students file a ticket, follow it on a timeline, talk to the Savant team in
 * a reply thread, escalate if they are not satisfied, and rate the outcome.
 * Admins also get a staff queue with service-level targets.
 *
 * Every field is validated here before sending, and again on the server.
 */
import { $, $$, esc, timeAgo, formatDateTime } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, post } from '../core/api.js';
import { toast, emptyState } from '../core/ui.js';
import { state } from '../core/state.js';
import { stars, starInput } from '../core/trust.js';

const CATEGORIES = [
  ['Payment', 'wallet', 'Money not received, wrong amount, a payment dispute'],
  ['User behavior', 'users', 'Harassment, spam, fake profiles, no-shows'],
  ['Listing or request', 'briefcase', 'Misleading listing, item not as described'],
  ['Account', 'user', 'Login, verification, profile or privacy'],
  ['Technical issue', 'alert', 'Something on the site is broken'],
  ['Other', 'message', 'Anything else']
];
const URGENCY = [['Low', 'Whenever you can'], ['Normal', 'Within a few days'], ['High', 'It is affecting me now'], ['Urgent', 'Safety or money at risk']];
const STATUS_TONE = { Submitted: 'info', 'Under Review': 'warning', Resolved: 'success', Rejected: 'danger' };
const STEPS = [
  ['File a ticket', 'Tell us what happened. You get a reference number straight away.'],
  ['Acknowledged in 24 hours', 'A member of the Savant team picks it up and replies here.'],
  ['Resolved within 7 days', 'We explain what was done. Not satisfied? Escalate it, up to twice.']
];
const FAQ = [
  ['Someone has not paid me for a gig or item.', 'File a Payment ticket and link the payment from your accepted requests. Add a screenshot of your UPI app if you have one. Never share your UPI PIN or OTPs with anyone.'],
  ['A listing looks fake or misleading.', 'File a "Listing or request" ticket with the listing title and what is wrong. The team can remove listings that break the rules.'],
  ['Someone is harassing me.', 'Block them from their profile first, then file a "User behavior" ticket marked Urgent. Include dates and what was said.'],
  ['How long does it take?', 'Tickets are acknowledged within 24 hours and resolved within 7 days. You can see both deadlines on each ticket.'],
  ['What if I disagree with the outcome?', 'Open the ticket and press "Escalate". It goes back to the team for another review. You can escalate a ticket twice.']
];

const badge = s => `<span class="badge ${STATUS_TONE[s] || ''}">${esc(s)}</span>`;
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}-ticket`);

export async function renderSupport({ el, param, isCurrent }) {
  const admin = state.user.role === 'admin';
  // #/support/queue opens the staff queue (admins); #/support/<id> opens one ticket.
  const wantsQueue = param === 'queue' && admin;
  let tab = wantsQueue ? 'queue' : param ? 'mine' : 'new';
  let openId = param && param !== 'queue' ? param : null;
  let mine = [];
  let payments = [];

  el.innerHTML = `
    <div class="page-head"><div><span class="eyebrow"><span class="dot"></span>Customer redressal</span><h1>Help &amp; Redressal</h1>
      <p>Report a problem with a payment, a person, a listing or your account. Every ticket gets a reference number, a deadline and a reply from the Savant team.</p></div></div>
    <ol class="rd-steps">${STEPS.map(([t, d], i) => `<li><span class="rd-step-n">${i + 1}</span><div><b>${esc(t)}</b><p>${esc(d)}</p></div></li>`).join('')}</ol>
    <div class="tabs rd-tabs" role="tablist">
      <button role="tab" data-tab="new">${icon('plus', 'icon-sm')}New ticket</button>
      <button role="tab" data-tab="mine">${icon('list', 'icon-sm')}My tickets <span class="rd-count" id="rd-mine-count"></span></button>
      ${admin ? `<button role="tab" data-tab="queue">${icon('shield', 'icon-sm')}Staff queue <span class="rd-count" id="rd-queue-count"></span></button>` : ''}
    </div>
    <div id="rd-body"></div>
    <section class="rd-faq"><h2>Common questions</h2>${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}
      <p class="small muted">Grievance contact: <b>savant8wd@gmail.com</b>. For anything involving your safety, contact your institution or local emergency services first.</p></section>`;
  const body = $('#rd-body', el);

  const setTab = t => {
    tab = t;
    $$('[data-tab]', el).forEach(b => { b.classList.toggle('active', b.dataset.tab === t); b.setAttribute('aria-selected', String(b.dataset.tab === t)); });
    if (t === 'new') drawForm();
    else if (t === 'mine') (openId ? drawTicket(openId) : drawMine());
    else drawQueue();
  };

  async function loadMine() {
    try { mine = (await get('/api/support/tickets')).tickets; } catch { mine = []; }
    const n = mine.filter(t => !['Resolved', 'Rejected'].includes(t.status)).length;
    $('#rd-mine-count', el).textContent = n ? String(n) : '';
  }

  /* ------------------------------ New ticket ------------------------------ */
  function drawForm() {
    const key = newKey();
    body.innerHTML = `<form class="card pad-lg rd-form" id="rd-form" novalidate>
      <div class="form-error" role="alert"></div>
      <div class="field" data-field="category"><div class="label">What is it about?</div>
        <div class="rd-cats" role="radiogroup" aria-label="Category">${CATEGORIES.map(([c, ic, d]) => `<label class="rd-cat"><input type="radio" name="category" value="${esc(c)}"><span>${icon(ic)}<b>${esc(c)}</b><small>${esc(d)}</small></span></label>`).join('')}</div>
        <div class="field-error" role="alert"></div></div>
      <div class="field" data-field="subject"><label for="rd-subject">Short title</label>
        <input id="rd-subject" name="subject" maxlength="120" placeholder="e.g. Buyer has not paid for my calculator" autocomplete="off">
        <div class="field-error" role="alert"></div><div class="counter" data-count="subject"></div></div>
      <div class="field" data-field="description"><label for="rd-description">What happened?</label>
        <textarea id="rd-description" name="description" rows="6" maxlength="5000" placeholder="Include dates, names or @usernames, listing titles and what you would like us to do."></textarea>
        <div class="field-help">Do not include passwords, OTPs, UPI PINs or card numbers.</div>
        <div class="field-error" role="alert"></div><div class="counter" data-count="description"></div></div>
      <div class="field" data-field="urgency"><div class="label">How urgent is it?</div>
        <div class="rd-seg" role="radiogroup" aria-label="Urgency">${URGENCY.map(([u, d]) => `<label><input type="radio" name="urgency" value="${u}" ${u === 'Normal' ? 'checked' : ''}><span><b>${u}</b><small>${esc(d)}</small></span></label>`).join('')}</div>
        <div class="field-error" role="alert"></div></div>
      <div class="rd-row">
        <div class="field" data-field="paymentArrangementId"><label for="rd-payment">Related payment <span class="hint">Optional</span></label>
          <select id="rd-payment" name="paymentArrangementId"><option value="">None</option>${payments.map(p => `<option value="${esc(p.id)}">${esc(p.other_name)} · ${esc(p.kind)} · ${esc(p.status)}</option>`).join('')}</select>
          <div class="field-error" role="alert"></div></div>
        <div class="field" data-field="attachment"><label for="rd-file">Screenshot <span class="hint">Optional, PNG/JPEG/WebP up to 100 KB</span></label>
          <input id="rd-file" type="file" accept="image/png,image/jpeg,image/webp">
          <div class="field-error" role="alert"></div></div>
      </div>
      <div class="field" data-field="confirm"><label class="checkbox"><input type="checkbox" name="confirm"> The details above are accurate to the best of my knowledge.</label><div class="field-error" role="alert"></div></div>
      <button class="btn btn-primary" type="submit">${icon('send', 'icon-sm')}Submit ticket</button>
    </form>`;
    const form = $('#rd-form', body);
    const setErr = (name, msg) => {
      const wrap = form.querySelector(`[data-field="${name}"]`);
      if (!wrap) return;
      wrap.classList.toggle('invalid', Boolean(msg));
      wrap.querySelector('.field-error').innerHTML = msg ? `${icon('alert', 'icon-sm')}${esc(msg)}` : '';
      wrap.querySelectorAll('input, textarea, select').forEach(i => i.setAttribute('aria-invalid', msg ? 'true' : 'false'));
    };
    const values = () => ({
      category: form.querySelector('[name=category]:checked')?.value || '',
      subject: form.subject.value.trim(), description: form.description.value.trim(),
      urgency: form.querySelector('[name=urgency]:checked')?.value || '',
      paymentArrangementId: form.paymentArrangementId.value || null, confirm: form.confirm.checked
    });
    // Client-side validation (the server applies the same rules).
    const check = v => {
      const e = {};
      if (!v.category) e.category = 'Choose what your issue is about.';
      if (v.subject.length < 4) e.subject = 'Give your issue a short title (at least 4 characters).';
      if (v.description.length < 20) e.description = 'Describe what happened in at least 20 characters.';
      if (/\b(otp|pin|cvv|password)\b[^\n]{0,20}\d{4,}/i.test(v.description)) e.description = 'Please remove any OTP, PIN or password from the description.';
      if (!v.urgency) e.urgency = 'Choose how urgent this is.';
      if (!v.confirm) e.confirm = 'Please confirm the details are accurate.';
      return e;
    };
    const counters = () => {
      form.querySelector('[data-count="subject"]').textContent = `${form.subject.value.length} / 120`;
      form.querySelector('[data-count="description"]').textContent = `${form.description.value.length} / 5000`;
    };
    counters();
    form.addEventListener('input', e => { counters(); const name = e.target.name; if (name && form.dataset.tried) setErr(name, check(values())[name]); });
    form.addEventListener('change', e => { const name = e.target.name; if (name && form.dataset.tried) setErr(name, check(values())[name]); });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      form.dataset.tried = '1';
      const v = values();
      const errors = check(v);
      ['category', 'subject', 'description', 'urgency', 'confirm', 'attachment'].forEach(n => setErr(n, errors[n]));
      let attachmentData = null;
      const file = form.querySelector('#rd-file').files[0];
      if (file) {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 100 * 1024) errors.attachment = 'Use a PNG, JPEG or WebP image up to 100 KB.';
        else attachmentData = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
        setErr('attachment', errors.attachment);
      }
      if (Object.keys(errors).length) { form.querySelector('[aria-invalid="true"]')?.focus(); return; }
      const button = form.querySelector('[type=submit]');
      button.disabled = true; button.textContent = 'Submitting…';
      try {
        const { ticket } = await post('/api/support/tickets', { ...v, attachmentData, idempotencyKey: key });
        await loadMine();
        body.innerHTML = `<div class="card pad-lg rd-done">${icon('checkCircle')}<div><h3>Ticket ${esc(ticket.reference)} submitted</h3>
          <p>The Savant team has been notified. You will get a reply on this ticket within 24 hours, and a resolution within 7 days.</p>
          <div class="row wrap mt"><button class="btn btn-primary" data-open="${esc(ticket.id)}">View ticket</button><button class="btn" data-tab-go="new">File another</button></div></div></div>`;
      } catch (err) {
        if (err.fields) for (const [n, m] of Object.entries(err.fields)) setErr(n, m);
        form.querySelector('.form-error').innerHTML = `${icon('alert', 'icon-sm')}<span>${esc(err.message)}</span>`;
        button.disabled = false; button.innerHTML = `${icon('send', 'icon-sm')}Submit ticket`;
      }
    });
  }

  /* ------------------------------ My tickets ------------------------------ */
  function ticketRow(t, staff = false) {
    return `<button class="rd-ticket ${t.sla && t.sla.overdue ? 'overdue' : ''}" data-open="${esc(t.id)}">
      <span class="rd-ref">${esc(t.reference)}</span>
      <span class="rd-main"><b>${esc(t.subject)}</b><small>${esc(t.category)}${staff ? ` · ${esc(t.student)}` : ''} · ${esc(timeAgo(t.createdAt))}${t.escalations ? ` · escalated ${t.escalations}×` : ''}</small></span>
      <span class="rd-tags">${t.urgency !== 'Normal' ? `<span class="badge ${t.urgency === 'Urgent' ? 'danger' : t.urgency === 'High' ? 'warning' : ''}">${esc(t.urgency)}</span>` : ''}${t.sla && t.sla.overdue ? '<span class="badge danger">Overdue</span>' : ''}${badge(t.status)}</span>
    </button>`;
  }
  function drawMine() {
    body.innerHTML = mine.length
      ? `<div class="card flush rd-list">${mine.map(t => ticketRow(t)).join('')}</div>`
      : emptyState({ iconName: 'flag', title: 'No tickets yet', text: 'If something goes wrong on Savant, file a ticket and we will look into it.', action: '<button class="btn btn-primary" data-tab-go="new">File a ticket</button>' });
  }

  async function drawTicket(id) {
    openId = id;
    history.replaceState(null, '', `#/support/${id}`);
    body.innerHTML = '<div class="card pad-lg"><div class="skeleton" style="height:120px"></div></div>';
    let data;
    try { data = await get(`/api/support/tickets/${encodeURIComponent(id)}`); } catch (err) {
      body.innerHTML = `<div class="notice danger">${icon('alert')}<span>${esc(err.message)}</span></div>`; return;
    }
    const t = data.ticket;
    const staffView = admin && tab === 'queue';
    const closed = ['Resolved', 'Rejected'].includes(t.status);
    const events = [
      ...data.timeline.map(h => ({ at: h.at, html: `<b>${h.from ? `${esc(h.from)} → ${esc(h.to)}` : 'Ticket submitted'}</b>${h.byStaff ? ' <span class="small muted">by Savant Support</span>' : ''}${h.internalNote ? `<div class="rd-note">${icon('lock', 'icon-sm')} Internal: ${esc(h.internalNote)}</div>` : ''}` , kind: 'status' })),
      ...data.messages.map(m => ({ at: m.at, html: `<div class="rd-msg ${m.staff ? 'staff' : 'me'}"><div class="rd-msg-head"><b>${esc(m.author || 'Student')}</b><span class="small muted">${esc(formatDateTime(m.at))}</span></div><p>${esc(m.body)}</p></div>`, kind: 'msg' }))
    ].sort((a, b) => new Date(a.at) - new Date(b.at));
    body.innerHTML = `<div class="rd-detail">
      <button class="btn btn-ghost btn-sm" data-back>${icon('arrowLeft', 'icon-sm')}All tickets</button>
      <div class="card pad-lg">
        <div class="row between wrap"><div><span class="eyebrow">${esc(t.reference)} · ${esc(t.category)}</span><h2 class="mt-sm">${esc(t.subject)}</h2></div><div class="row wrap">${t.urgency !== 'Normal' ? `<span class="badge">${esc(t.urgency)}</span>` : ''}${badge(t.status)}</div></div>
        <p class="rd-desc">${esc(t.description)}</p>
        ${t.hasAttachment ? `<a class="btn btn-sm" href="/api/complaints/${esc(t.id)}/attachment" target="_blank" rel="noopener">${icon('download', 'icon-sm')}Screenshot</a>` : ''}
        <div class="rd-sla">
          <span class="${t.sla.acknowledged ? 'ok' : t.sla.overdue ? 'late' : ''}">${icon(t.sla.acknowledged ? 'checkCircle' : 'clock', 'icon-sm')}${t.sla.acknowledged ? 'Acknowledged' : `Acknowledge by ${esc(formatDateTime(t.sla.acknowledgeBy))}`}</span>
          <span class="${closed ? 'ok' : t.sla.overdue ? 'late' : ''}">${icon(closed ? 'checkCircle' : 'clock', 'icon-sm')}${closed ? `Closed ${esc(timeAgo(t.updatedAt))}` : `Resolve by ${esc(formatDateTime(t.sla.resolveBy))}`}</span>
        </div>
      </div>
      <div class="card pad-lg"><h3>Timeline</h3><ol class="rd-timeline">${events.map(e => `<li class="${e.kind}"><span class="rd-dot"></span><div><div class="small muted">${esc(formatDateTime(e.at))}</div>${e.html}</div></li>`).join('')}</ol>
        ${(!closed || staffView) ? `<form class="rd-reply" id="rd-reply"><div class="field" data-field="body"><label for="rd-reply-body">${staffView ? 'Reply to the student' : 'Add a reply'}</label><textarea id="rd-reply-body" name="body" rows="3" maxlength="2000" placeholder="${staffView ? 'Visible to the student.' : 'Add details or answer a question from the team.'}"></textarea><div class="field-error" role="alert"></div></div><button class="btn btn-primary btn-sm">${icon('send', 'icon-sm')}Send reply</button></form>` : ''}
      </div>
      ${staffView ? `<form class="card pad-lg rd-staff" id="rd-staff"><h3>Staff action</h3><div class="rd-row">
          <div class="field"><label for="rd-status">Status</label><select id="rd-status" name="status">${['Submitted', 'Under Review', 'Resolved', 'Rejected'].map(s => `<option ${s === t.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
          <div class="field"><label for="rd-note">Internal note <span class="hint">Only staff see this</span></label><input id="rd-note" name="internalNote" maxlength="3000"></div></div>
        <div class="field" data-field="reply"><label for="rd-staff-reply">Reply to the student <span class="hint">Required when resolving or rejecting</span></label><textarea id="rd-staff-reply" name="reply" rows="3" maxlength="2000"></textarea><div class="field-error" role="alert"></div></div>
        <button class="btn btn-primary">Save</button></form>` : ''}
      ${!staffView && closed ? `<div class="card pad-lg rd-close">
        ${t.satisfaction ? `<p>You rated this ${stars(t.satisfaction)}${t.feedback ? ` · “${esc(t.feedback)}”` : ''}</p>` : `<form id="rd-feedback"><h3>How did we do?</h3>${starInput('rd-rating')}<input class="input mt" name="comment" maxlength="600" placeholder="Anything we could do better? (optional)"><button class="btn btn-sm mt">Send feedback</button></form>`}
        ${t.canEscalate ? `<form id="rd-escalate" class="mt"><h3>Not satisfied?</h3><p class="small muted">Escalating sends the ticket back to the team for another review. You can do this ${2 - t.escalations} more time${2 - t.escalations === 1 ? '' : 's'}.</p><div class="field" data-field="reason"><textarea name="reason" rows="2" maxlength="2000" placeholder="What is still wrong?"></textarea><div class="field-error" role="alert"></div></div><button class="btn btn-sm btn-danger">Escalate</button></form>` : ''}
      </div>` : ''}
    </div>`;
    const err = (form, name, msg) => { const w = form.querySelector(`[data-field="${name}"]`); if (w) { w.classList.toggle('invalid', Boolean(msg)); w.querySelector('.field-error').innerHTML = msg ? `${icon('alert', 'icon-sm')}${esc(msg)}` : ''; } };
    $('#rd-reply', body)?.addEventListener('submit', async e => {
      e.preventDefault(); const f = e.currentTarget; const text = f.body.value.trim();
      if (!text) return err(f, 'body', 'Write a message first.');
      try { await post(`/api/support/tickets/${id}/messages`, { body: text }); toast('Reply sent.'); drawTicket(id); loadMine(); } catch (x) { err(f, 'body', x.message); }
    });
    $('#rd-staff', body)?.addEventListener('submit', async e => {
      e.preventDefault(); const f = e.currentTarget;
      const v = { status: f.status.value, internalNote: f.internalNote.value, reply: f.reply.value.trim() };
      if (['Resolved', 'Rejected'].includes(v.status) && v.reply.length < 5) return err(f, 'reply', 'Write a short reply to the student when closing a ticket.');
      try { await post(`/api/support/admin/tickets/${id}/status`, v); toast('Ticket updated.'); drawTicket(id); } catch (x) { err(f, 'reply', x.message); }
    });
    $('#rd-feedback', body)?.addEventListener('submit', async e => {
      e.preventDefault(); const f = e.currentTarget; const rating = Number(f.querySelector('[name="rd-rating"]:checked')?.value);
      if (!rating) return toast('Choose a star rating first.', 'error');
      try { await post(`/api/support/tickets/${id}/feedback`, { rating, comment: f.comment.value }); toast('Thanks for the feedback.'); drawTicket(id); } catch (x) { toast(x.message, 'error'); }
    });
    $('#rd-escalate', body)?.addEventListener('submit', async e => {
      e.preventDefault(); const f = e.currentTarget; const reason = f.reason.value.trim();
      if (reason.length < 10) return err(f, 'reason', 'Tell us what is still wrong (at least 10 characters).');
      try { await post(`/api/support/tickets/${id}/escalate`, { reason }); toast('Escalated. The team will review it again.'); drawTicket(id); loadMine(); } catch (x) { err(f, 'reason', x.message); }
    });
  }

  /* ------------------------------ Staff queue ------------------------------ */
  let queueFilter = '';
  async function drawQueue() {
    openId = null;
    history.replaceState(null, '', '#/support');
    body.innerHTML = '<div class="card pad-lg"><div class="skeleton" style="height:120px"></div></div>';
    let data;
    try { data = await get(`/api/support/admin/tickets${queueFilter ? `?status=${encodeURIComponent(queueFilter)}` : ''}`); } catch (err) {
      body.innerHTML = `<div class="notice danger">${icon('alert')}<span>${esc(err.message)}</span></div>`; return;
    }
    const c = data.counts;
    $('#rd-queue-count', el).textContent = (c.Submitted || 0) + (c['Under Review'] || 0) || '';
    const overdue = data.tickets.filter(t => t.sla.overdue).length;
    body.innerHTML = `<div class="rd-stats">
        ${['Submitted', 'Under Review', 'Resolved', 'Rejected'].map(s => `<button class="card stat rd-stat ${queueFilter === s ? 'active' : ''}" data-filter="${s}"><span class="stat-label">${esc(s)}</span><span class="value">${c[s] || 0}</span></button>`).join('')}
        <div class="card stat rd-stat"><span class="stat-label">Overdue</span><span class="value ${overdue ? 'late' : ''}">${overdue}</span></div>
        <div class="card stat rd-stat"><span class="stat-label">Satisfaction</span><span class="value">${data.satisfaction.avg ? `${data.satisfaction.avg}★` : '–'}</span><span class="sub">${data.satisfaction.n} rating${data.satisfaction.n === 1 ? '' : 's'}</span></div>
      </div>
      ${queueFilter ? `<button class="btn btn-ghost btn-sm" data-filter="">${icon('x', 'icon-sm')}Clear filter</button>` : ''}
      ${data.tickets.length ? `<div class="card flush rd-list">${data.tickets.map(t => ticketRow(t, true)).join('')}</div>` : emptyState({ iconName: 'checkCircle', title: 'Nothing here', text: 'No tickets match this filter.' })}`;
  }

  /* -------------------------------- Events -------------------------------- */
  el.addEventListener('click', e => {
    const t = e.target.closest('[data-tab]'); if (t) { openId = null; history.replaceState(null, '', '#/support'); return setTab(t.dataset.tab); }
    const go = e.target.closest('[data-tab-go]'); if (go) { openId = null; return setTab(go.dataset.tabGo); }
    const open = e.target.closest('[data-open]'); if (open) { if (tab === 'new') { tab = 'mine'; $$('[data-tab]', el).forEach(b => b.classList.toggle('active', b.dataset.tab === 'mine')); } return drawTicket(open.dataset.open); }
    if (e.target.closest('[data-back]')) { openId = null; history.replaceState(null, '', '#/support'); return tab === 'queue' ? drawQueue() : (loadMine().then(drawMine)); }
    const f = e.target.closest('[data-filter]'); if (f) { queueFilter = f.dataset.filter === queueFilter ? '' : f.dataset.filter; drawQueue(); }
  });

  try { payments = (await get('/api/payments')).arrangements || []; } catch { payments = []; }
  await loadMine();
  if (!isCurrent()) return;
  setTab(tab);
}
