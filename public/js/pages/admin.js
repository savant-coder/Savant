/**
 * Admin console (#/admin, admins only). One place for every administrator power:
 *   Overview     live counts, with shortcuts to anything that needs attention
 *   Moderation   approve or reject opportunities and competitions
 *   Users        search accounts; blue tick, admin rights, suspend or restore
 *   Tickets      Help & Redressal: settle complaints (staff queue)
 *   Payments     escrow: release, refund, record payouts, payout accounts
 *   System       send a test email
 * The server checks the admin role on every action; this page only arranges them.
 */
import { esc, money, formatDate, timeAgo } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, patch, post } from '../core/api.js';
import { toast, emptyState, busy, confirmDialog, openModal } from '../core/ui.js';
import { kindLabel, kindIcon } from '../modules.js';
import { state } from '../core/state.js';

const TABS = [['overview', 'Overview', 'grid'], ['moderation', 'Moderation', 'flag'], ['users', 'Users', 'users'], ['tickets', 'Tickets', 'message'], ['payments', 'Payments', 'wallet'], ['system', 'System', 'shield']];

export async function renderAdmin({ el, param, isCurrent }) {
  let tab = TABS.some(t => t[0] === param) ? param : 'overview';
  const users = { q: '', filter: '', page: 0 };

  el.innerHTML = `<div class="page-head"><div><span class="eyebrow"><span class="dot"></span>Administration</span><h1>Admin console</h1>
      <p>Signed in as ${esc(state.user.email)}. Every action here is checked on the server and recorded in the logs.</p></div></div>
    <div class="tabs adm-tabs" role="tablist">${TABS.map(([id, label, ic]) => `<button role="tab" data-tab="${id}">${icon(ic, 'icon-sm')}${label}<span class="adm-count" data-count="${id}"></span></button>`).join('')}</div>
    <div id="adm-body"></div>`;
  const body = el.querySelector('#adm-body');

  const setTab = t => {
    tab = t;
    history.replaceState(null, '', `#/admin/${t}`);
    el.querySelectorAll('[data-tab]').forEach(b => { b.classList.toggle('active', b.dataset.tab === t); b.setAttribute('aria-selected', String(b.dataset.tab === t)); });
    ({ overview: drawOverview, moderation: drawModeration, users: drawUsers, tickets: drawTickets, payments: drawPayments, system: drawSystem })[t]();
  };
  const loading = () => { body.innerHTML = '<div class="card pad-lg"><div class="skeleton" style="height:140px"></div></div>'; };
  const failed = e => { body.innerHTML = `<div class="notice danger">${icon('alert')}<span>${esc(e.message)}</span></div>`; };

  /* ------------------------------- Overview ------------------------------- */
  let overview = null;
  async function loadOverview() {
    overview = await get('/api/admin/overview');
    const set = (id, n) => { const c = el.querySelector(`[data-count="${id}"]`); if (c) c.textContent = n ? String(n) : ''; };
    set('moderation', overview.pendingModeration); set('tickets', overview.openTickets); set('payments', (overview.heldPayments || 0) + (overview.payoutsDue || 0));
    return overview;
  }
  async function drawOverview() {
    loading();
    try { await loadOverview(); } catch (e) { return failed(e); }
    if (!isCurrent()) return;
    const o = overview;
    const tile = (label, value, ic, go, tone = '') => `<button class="card stat adm-tile ${tone}" ${go ? `data-go="${go}"` : 'disabled'}><span class="stat-label">${icon(ic, 'icon-sm')}${label}</span><span class="value">${value ?? '–'}</span>${go ? `<span class="sub">Open ${icon('arrowRight', 'icon-sm')}</span>` : ''}</button>`;
    body.innerHTML = `
      <h3 class="adm-h">Needs attention</h3>
      <div class="adm-grid">
        ${tile('Submissions to review', o.pendingModeration, 'flag', 'moderation', o.pendingModeration ? 'attn' : '')}
        ${tile('Open tickets', o.openTickets, 'message', 'tickets', o.openTickets ? 'attn' : '')}
        ${tile('Tickets past 7 days', o.overdueTickets, 'clock', 'tickets', o.overdueTickets ? 'alarm' : '')}
        ${tile('Payments in escrow', o.heldPayments, 'wallet', 'payments')}
        ${tile('Payouts to make', o.payoutsDue, 'wallet', 'payments', o.payoutsDue ? 'attn' : '')}
        ${tile('Failed logins (24h)', o.failedLogins, 'shield', '', o.failedLogins > 20 ? 'alarm' : '')}
      </div>
      <h3 class="adm-h">Platform</h3>
      <div class="adm-grid">
        ${tile('Students', o.users, 'users', 'users')}
        ${tile('Joined this week', o.newUsers, 'sparkles', 'users')}
        ${tile('Verified (blue tick)', o.verified, 'checkCircle', 'users')}
        ${tile('Administrators', o.admins, 'shield', 'users')}
        ${tile('Suspended', o.suspended, 'alert', 'users')}
        ${tile('Listings', o.listings, 'layers', '')}
        ${tile('Discussions', o.posts, 'message', '')}
      </div>
      <div class="card pad-lg mt"><h3>What admins can do</h3><ul class="adm-powers">
        <li>${icon('flag', 'icon-sm')}Approve or reject opportunities and competitions before they go public.</li>
        <li>${icon('message', 'icon-sm')}Reply to, resolve or reject Help &amp; Redressal tickets, with internal notes students never see.</li>
        <li>${icon('wallet', 'icon-sm')}Release or refund escrowed payments, record manual payouts and set payout accounts.</li>
        <li>${icon('users', 'icon-sm')}Give or remove the blue tick, grant or remove admin rights, suspend or restore accounts.</li>
        <li>${icon('edit', 'icon-sm')}Edit or delete any listing or discussion, and delete any comment, from the normal pages.</li>
      </ul></div>`;
  }

  /* ------------------------------ Moderation ------------------------------ */
  async function drawModeration() {
    loading();
    let data;
    try { data = await get('/api/admin/queue'); } catch (e) { return failed(e); }
    if (!isCurrent()) return;
    body.innerHTML = data.items.length ? `<div class="stack">${data.items.map(x => `<article class="card" data-id="${x.id}" data-kind="${x.kind}">
        <div class="row between wrap"><div class="row" style="min-width:0"><span class="list-icon">${icon(kindIcon[x.kind])}</span><div>
          <h3>${esc(x.title)}</h3><div class="small muted">${esc(kindLabel[x.kind])} · ${esc(x.organization || x.organizer)} · by ${esc(x.owner_name)} · ${esc(timeAgo(x.created_at))}</div></div></div>
          <div class="row"><b>${money(x.stipend ?? x.prize)}</b><span class="badge info">Deadline ${esc(formatDate(x.deadline))}</span></div></div>
        <p class="muted mt" style="white-space:pre-wrap">${esc(x.description)}</p>
        <div class="row mt"><button class="btn btn-primary btn-sm" data-mod="Approved">${icon('check', 'icon-sm')}Approve</button><button class="btn btn-sm btn-danger" data-mod="Rejected">${icon('x', 'icon-sm')}Reject</button></div>
      </article>`).join('')}</div>` : emptyState({ iconName: 'checkCircle', title: 'All caught up', text: 'There are no submissions waiting for review.' });
  }

  /* --------------------------------- Users -------------------------------- */
  async function drawUsers() {
    body.innerHTML = `<div class="toolbar adm-user-bar">
        <div class="search-box">${icon('search')}<input class="input" id="adm-q" type="search" placeholder="Search by name, email or @username" value="${esc(users.q)}" aria-label="Search users"></div>
        <select class="input" id="adm-filter" aria-label="Filter">${[['', 'Everyone'], ['admins', 'Administrators'], ['verified', 'Blue tick'], ['unverified', 'No blue tick'], ['suspended', 'Suspended']].map(([v, l]) => `<option value="${v}" ${users.filter === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </div><div id="adm-users"><div class="skeleton" style="height:200px"></div></div>`;
    await listUsers();
  }
  async function listUsers() {
    const box = body.querySelector('#adm-users');
    if (!box) return;
    let data;
    try { data = await get(`/api/admin/users?q=${encodeURIComponent(users.q)}&filter=${users.filter}&page=${users.page}`); } catch (e) { box.innerHTML = `<div class="notice danger">${esc(e.message)}</div>`; return; }
    if (!isCurrent()) return;
    box.innerHTML = data.users.length ? `<div class="card flush"><div class="table-wrap"><table class="table adm-users"><thead><tr><th>Student</th><th>Status</th><th>Activity</th><th>Joined</th><th class="num">Actions</th></tr></thead><tbody>
        ${data.users.map(u => `<tr data-user="${esc(u.id)}" data-name="${esc(u.name)}">
          <td><a href="#/u/${esc(u.id)}" class="adm-name"><b>${esc(u.name)}</b></a>${u.isYou ? ' <span class="badge">You</span>' : ''}<div class="small muted">${esc(u.email)}${u.username ? ` · @${esc(u.username)}` : ''}</div></td>
          <td><div class="row wrap" style="gap:4px">${u.role === 'admin' ? `<span class="badge accent">Admin${u.fixedAdmin ? ' (fixed)' : ''}</span>` : ''}${u.blueTick ? '<span class="badge info">Blue tick</span>' : ''}${u.suspended ? `<span class="badge danger" title="${esc(u.suspendedReason)}">Suspended</span>` : ''}${!u.blueTick && u.role !== 'admin' && !u.suspended ? '<span class="small muted">Student</span>' : ''}</div></td>
          <td class="small">${u.listings} listing${u.listings === 1 ? '' : 's'} · ${u.posts} post${u.posts === 1 ? '' : 's'}<div class="muted">${u.lastLoginAt ? `Last seen ${esc(timeAgo(u.lastLoginAt))}` : 'Never signed in'}</div></td>
          <td class="small nowrap">${esc(formatDate(u.createdAt))}</td>
          <td class="num"><div class="row wrap adm-actions">
            <button class="btn btn-sm" data-act="tick" data-on="${u.blueTick ? '0' : '1'}">${u.blueTick ? 'Remove tick' : 'Blue tick'}</button>
            ${u.isYou ? '' : `<button class="btn btn-sm" data-act="role" data-role="${u.role === 'admin' ? 'student' : 'admin'}" ${u.role === 'admin' && u.fixedAdmin ? 'disabled title="Administrator by configuration"' : ''}>${u.role === 'admin' ? 'Remove admin' : 'Make admin'}</button>
            <button class="btn btn-sm ${u.suspended ? '' : 'btn-danger'}" data-act="suspend" data-on="${u.suspended ? '0' : '1'}" ${!u.suspended && u.role === 'admin' ? 'disabled title="Remove admin rights first"' : ''}>${u.suspended ? 'Restore' : 'Suspend'}</button>`}
          </div></td></tr>`).join('')}</tbody></table></div></div>
      <div class="row between mt"><button class="btn btn-sm" data-page="-1" ${users.page ? '' : 'disabled'}>${icon('arrowLeft', 'icon-sm')}Previous</button><span class="small muted">Page ${users.page + 1}</span><button class="btn btn-sm" data-page="1" ${data.hasMore ? '' : 'disabled'}>Next${icon('arrowRight', 'icon-sm')}</button></div>`
      : emptyState({ iconName: 'users', title: 'No one matches', text: 'Try another name, email or filter.' });
  }
  async function userAction(btn) {
    const row = btn.closest('[data-user]');
    const id = row.dataset.user, name = row.dataset.name;
    const act = btn.dataset.act;
    try {
      if (act === 'tick') {
        await patch(`/api/admin/users/${id}/verify`, { verified: btn.dataset.on === '1' });
        toast(btn.dataset.on === '1' ? `${name} now has the blue tick.` : `Blue tick removed from ${name}.`);
      } else if (act === 'role') {
        const toAdmin = btn.dataset.role === 'admin';
        if (!await confirmDialog({ title: toAdmin ? `Make ${name} an admin?` : `Remove admin rights from ${name}?`, message: toAdmin ? 'They will be able to moderate, settle tickets and payments, and manage users.' : 'They will become a regular student account.', confirmLabel: toAdmin ? 'Make admin' : 'Remove admin', danger: !toAdmin })) return;
        await patch(`/api/admin/users/${id}/role`, { role: btn.dataset.role });
        toast(toAdmin ? `${name} is now an admin.` : `${name} is no longer an admin.`);
      } else if (act === 'suspend') {
        if (btn.dataset.on === '1') {
          const reason = await askReason(name);
          if (!reason) return;
          await patch(`/api/admin/users/${id}/suspension`, { suspended: true, reason });
          toast(`${name} is suspended and has been signed out.`);
        } else {
          await patch(`/api/admin/users/${id}/suspension`, { suspended: false });
          toast(`${name} can sign in again.`);
        }
      }
      listUsers();
    } catch (e) { toast(e.message, 'error'); }
  }
  const askReason = name => new Promise(resolve => {
    let done = false;
    openModal({
      title: `Suspend ${name}?`, subtitle: 'They are signed out everywhere and cannot sign in until restored. Their listings stay up unless you remove them.',
      body: `<form id="adm-suspend"><div class="field"><label for="adm-reason">Reason (kept for the record)</label><textarea id="adm-reason" rows="3" maxlength="300" placeholder="e.g. Repeated spam listings after a warning"></textarea><div class="field-error" role="alert"></div></div>
        <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-danger-solid">Suspend</button></div></form>`,
      onMount(m, close) {
        m.querySelector('#adm-suspend').addEventListener('submit', e => {
          e.preventDefault();
          const v = m.querySelector('#adm-reason').value.trim();
          if (v.length < 5) { m.querySelector('.field-error').textContent = 'Give a short reason (at least 5 characters).'; return; }
          done = true; resolve(v); close();
        });
      },
      onClose() { if (!done) resolve(null); }
    });
  });

  /* ---------------------- Tickets and payments (summaries) ---------------------- */
  async function drawTickets() {
    loading();
    try { await loadOverview(); } catch (e) { return failed(e); }
    if (!isCurrent()) return;
    body.innerHTML = `<div class="adm-grid">
        <button class="card stat adm-tile ${overview.openTickets ? 'attn' : ''}" data-href="#/support/queue"><span class="stat-label">${icon('message', 'icon-sm')}Open tickets</span><span class="value">${overview.openTickets ?? 0}</span><span class="sub">Open staff queue ${icon('arrowRight', 'icon-sm')}</span></button>
        <button class="card stat adm-tile ${overview.overdueTickets ? 'alarm' : ''}" data-href="#/support/queue"><span class="stat-label">${icon('clock', 'icon-sm')}Past the 7-day target</span><span class="value">${overview.overdueTickets ?? 0}</span><span class="sub">Settle these first ${icon('arrowRight', 'icon-sm')}</span></button>
      </div>
      <div class="card pad-lg mt"><h3>Settling a ticket</h3><ol class="adm-steps">
        <li>Open the staff queue in Help &amp; Redressal. Tickets are sorted by status and urgency.</li>
        <li>Open a ticket, read the timeline, and reply to the student. Your first reply acknowledges it.</li>
        <li>Set the status to <b>Resolved</b> or <b>Rejected</b> with a short reply explaining what was done. Internal notes stay private to admins.</li>
        <li>If the student escalates, it comes back as Under Review.</li>
      </ol><a class="btn btn-primary mt" href="#/support/queue">${icon('message', 'icon-sm')}Open the staff queue</a></div>`;
  }
  async function drawPayments() {
    loading();
    try { await loadOverview(); } catch (e) { return failed(e); }
    if (!isCurrent()) return;
    body.innerHTML = `<div class="adm-grid">
        <button class="card stat adm-tile" data-href="#/payments"><span class="stat-label">${icon('wallet', 'icon-sm')}Held in escrow</span><span class="value">${overview.heldPayments ?? 0}</span><span class="sub">Release or refund ${icon('arrowRight', 'icon-sm')}</span></button>
        <button class="card stat adm-tile ${overview.payoutsDue ? 'attn' : ''}" data-href="#/payments"><span class="stat-label">${icon('wallet', 'icon-sm')}Payouts to make</span><span class="value">${overview.payoutsDue ?? 0}</span><span class="sub">Record payouts ${icon('arrowRight', 'icon-sm')}</span></button>
      </div>
      <div class="card pad-lg mt"><h3>Settling payments</h3><ol class="adm-steps">
        <li>Open Payments &amp; Support and scroll to <b>Admin: online payments and escrow</b>.</li>
        <li><b>Release</b> sends held money to the seller. <b>Refund</b> returns it to the payer (use this after a dispute).</li>
        <li>For sellers without a Razorpay payout account, pay them yourself and press <b>Mark paid out</b>.</li>
        <li>Paste a seller's Razorpay Route account (acc_…) next to their name to pay them automatically in future.</li>
      </ol><a class="btn btn-primary mt" href="#/payments">${icon('wallet', 'icon-sm')}Open payments</a></div>`;
  }

  /* -------------------------------- System -------------------------------- */
  function drawSystem() {
    body.innerHTML = `<div class="card pad-lg"><div class="card-head"><div><h3>Email delivery</h3><p>Send a test email to yourself to check that verification codes and ticket alerts can be delivered.</p></div>
      <button class="btn btn-sm" data-email-test>${icon('mail', 'icon-sm')}Send test email</button></div><div id="email-result"></div></div>
      <div class="card pad-lg mt"><h3>Savant AI</h3><p class="muted">Open Savant AI and press <b>Test connection to Gemini</b> under the welcome message to check the key and model.</p><a class="btn btn-sm mt" href="#/assistant">${icon('sparkles', 'icon-sm')}Open Savant AI</a></div>`;
  }

  /* -------------------------------- Events -------------------------------- */
  el.addEventListener('click', async event => {
    const t = event.target.closest('[data-tab]'); if (t) return setTab(t.dataset.tab);
    const go = event.target.closest('[data-go]'); if (go) return setTab(go.dataset.go);
    const href = event.target.closest('[data-href]'); if (href) { location.hash = href.dataset.href; return; }
    const pg = event.target.closest('[data-page]'); if (pg) { users.page = Math.max(0, users.page + Number(pg.dataset.page)); return listUsers(); }
    const act = event.target.closest('[data-act]'); if (act && act.closest('.adm-users')) return userAction(act);
    const testButton = event.target.closest('[data-email-test]');
    if (testButton) {
      const restore = busy(testButton, 'Sending…');
      const out = el.querySelector('#email-result');
      try {
        const r = await post('/api/admin/email-test');
        out.innerHTML = r.ok
          ? `<div class="notice success">${icon('checkCircle')}<span>Sent via <b>${esc(r.mode)}</b> to ${esc(r.to)}. Check that inbox (and spam).</span></div>`
          : `<div class="notice danger">${icon('alert')}<div>${(r.failures || []).map(f => `<div><b>${esc(f.mode || 'email')}</b> (${esc(f.code)}): ${esc(f.hint)}</div>`).join('') || 'No email provider is configured.'}</div></div>`;
      } catch (error) { out.innerHTML = `<div class="notice danger">${icon('alert')}<span>${esc(error.message)}</span></div>`; }
      restore();
      return;
    }
    const button = event.target.closest('[data-mod]');
    if (!button) return;
    const card = button.closest('[data-id]');
    const restore = busy(button);
    try {
      await patch(`/api/admin/${card.dataset.kind}/${card.dataset.id}`, { status: button.dataset.mod });
      toast(button.dataset.mod === 'Approved' ? 'Approved and now visible to everyone.' : 'Submission rejected.');
      if (isCurrent()) { drawModeration(); loadOverview().catch(() => {}); }
    } catch (error) { restore(); toast(error.message, 'error'); }
  });
  el.addEventListener('input', e => {
    if (e.target.id !== 'adm-q') return;
    clearTimeout(el._admT);
    el._admT = setTimeout(() => { users.q = e.target.value.trim(); users.page = 0; listUsers(); }, 250);
  });
  el.addEventListener('change', e => { if (e.target.id === 'adm-filter') { users.filter = e.target.value; users.page = 0; listUsers(); } });

  loadOverview().catch(() => {});
  setTab(tab);
}
