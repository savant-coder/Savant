/**
 * Messages: direct conversations between students.
 *
 * A thread exists per pair of people per listing (plus one general thread).
 * Threads start from a listing's "Message" button, from a profile, or
 * automatically when a poster accepts a request (so the hire and the
 * person hiring can talk). New messages arrive by polling every 3 seconds
 * while a conversation is open; opening it marks messages as read.
 */
import { $, esc, timeAgo, formatDate, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, post, del } from '../core/api.js';
import { toast, emptyState, confirmDialog, openModal, busy } from '../core/ui.js';
import { avatar } from '../core/images.js';
import { tick } from '../core/trust.js';
import { kindLabel, kindRoute } from '../modules.js';

const POLL_MS = 3000;
const LIST_MS = 12000;

function threadRow(t, active) {
  return `<a class="thread-row ${t.id === active ? 'active' : ''} ${t.unread ? 'unread' : ''}" href="#/messages/${t.id}">
    ${avatar(t.other.name, t.other.avatarUrl, 'sm')}
    <div class="grow"><div class="row between"><b class="title">${esc(t.other.name)}${tick(t.other.verification)}</b><span class="tiny muted nowrap">${esc(timeAgo(t.lastMessageAt))}</span></div>
      ${t.listingTitle ? `<div class="tiny thread-ctx">${esc(kindLabel[t.listingKind] || '')} · ${esc(t.listingTitle)}</div>` : t.other.username ? `<div class="tiny muted">@${esc(t.other.username)}</div>` : ''}
      <div class="small muted preview">${t.lastBody ? `${t.lastFromMe ? 'You: ' : ''}${esc(t.lastBody)}` : '<i>No messages yet</i>'}</div></div>
    ${t.unread ? `<span class="count">${t.unread}</span>` : ''}
  </a>`;
}

/** Group bubbles by day and show "Seen" under the last message the other person read. */
function bubbles(items, seenUpTo) {
  let lastDay = '';
  const lastSeenMine = seenUpTo ? [...items].reverse().find(m => m.mine && new Date(m.createdAt) <= new Date(seenUpTo)) : null;
  return items.map(m => {
    const day = formatDate(m.createdAt);
    const sep = day !== lastDay ? `<div class="day-sep"><span>${esc(day)}</span></div>` : '';
    lastDay = day;
    const time = new Date(m.createdAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    return `${sep}<div class="bubble ${m.mine ? 'mine' : 'theirs'}" data-mid="${m.id}"><div class="bubble-body">${esc(m.body)}</div>
      <div class="bubble-meta">${esc(time)}${m === lastSeenMine ? ' · Seen' : ''}</div></div>`;
  }).join('');
}

export async function renderMessages({ el, param, isCurrent, refreshBadges }) {
  let threads = (await get('/api/threads')).items;
  let activeId = param || null;
  let messages = [];
  let seenUpTo = null;
  let pollTimer = 0, listTimer = 0;

  el.innerHTML = `
    <div class="page-head"><div><span class="eyebrow"><span class="dot"></span>Direct messages</span><h1 style="margin-top:12px">Messages</h1>
      <p>Message anyone by their @username, talk to posters about a listing, or chat with the person you are working with.</p></div>
      <div class="actions"><button class="btn btn-primary" data-new-chat>${icon('edit', 'icon-sm')}New message</button></div></div>
    <div class="chat ${activeId ? 'has-active' : ''}">
      <aside class="chat-list card flush">
        <div class="segmented chat-tabs" role="tablist"><button data-pane="chats" class="active">Chats</button><button data-pane="friends">Friends <span class="pill-count" id="fr-count"></span></button></div>
        <div class="chat-search">${icon('search', 'icon-sm')}<input class="input" id="thread-q" type="search" placeholder="Search people or listings" aria-label="Search conversations"></div>
        <div id="thread-list"></div>
        <div id="friends-pane" class="hidden"></div>
      </aside>
      <section class="chat-pane card flush" id="chat-pane"></section>
    </div>`;

  const drawList = () => {
    const q = ($('#thread-q', el).value || '').toLowerCase();
    const list = threads.filter(t => !q || `${t.other.name} ${t.listingTitle || ''}`.toLowerCase().includes(q));
    $('#thread-list', el).innerHTML = list.length ? list.map(t => threadRow(t, activeId)).join('')
      : `<div style="padding:20px">${emptyState({ iconName: 'message', title: threads.length ? 'No matches' : 'No conversations yet', text: threads.length ? '' : 'Use the Message button on any listing to start one.' })}</div>`;
  };

  const drawPane = () => {
    const pane = $('#chat-pane', el);
    const t = threads.find(x => x.id === activeId);
    if (!t) {
      pane.innerHTML = `<div class="chat-empty">${icon('message', 'icon-lg')}<h3>Pick a conversation</h3><p class="muted small">Your chats with posters and the people you hire show up here.</p></div>`;
      return;
    }
    pane.innerHTML = `
      <header class="chat-head">
        <a class="btn btn-ghost btn-icon btn-sm chat-back" href="#/messages" aria-label="Back to conversations">${icon('arrowLeft')}</a>
        <a class="row" href="#/u/${t.other.id}" style="color:inherit;text-decoration:none">${avatar(t.other.name, t.other.avatarUrl, 'sm')}
          <div><b>${esc(t.other.name)}</b>${tick(t.other.verification)}<div class="tiny muted">View profile</div></div></a>
        <span class="spacer"></span>
        <button class="btn btn-ghost btn-sm" data-block>${icon('x', 'icon-sm')}Block</button>
      </header>
      ${t.listingTitle ? `<a class="chat-pin" data-kind="${t.listingKind}" href="#/${kindRoute[t.listingKind]}"><span class="badge accent">${esc(kindLabel[t.listingKind])}</span><b>${esc(t.listingTitle)}</b>${icon('arrowRight', 'icon-sm')}</a>` : ''}
      <div class="chat-scroll" id="chat-scroll" aria-live="polite"><div id="chat-bubbles">${bubbles(messages, seenUpTo)}</div></div>
      <form class="chat-compose" id="chat-form">
        <textarea name="body" rows="1" maxlength="2000" placeholder="Write a message" aria-label="Message" required></textarea>
        <button class="btn btn-primary btn-icon" type="submit" aria-label="Send">${icon('send', 'icon-sm')}</button>
      </form>`;
    const scroll = $('#chat-scroll', el);
    scroll.scrollTop = scroll.scrollHeight;
    const form = $('#chat-form', el);
    const box = form.elements.body;
    const autosize = () => { box.style.height = 'auto'; box.style.height = `${Math.min(160, box.scrollHeight)}px`; };
    box.addEventListener('input', autosize);
    // Enter sends, Shift+Enter adds a new line.
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const body = box.value.trim();
      if (!body) return;
      box.value = ''; autosize();
      // Show it straight away; confirm when the server replies.
      const temp = { id: `tmp-${Date.now()}`, mine: true, body, createdAt: new Date().toISOString(), pending: true };
      messages.push(temp);
      redrawBubbles();
      try {
        const { item } = await post(`/api/threads/${t.id}/messages`, { body });
        Object.assign(temp, item, { pending: false });
        t.lastBody = body; t.lastFromMe = true; t.lastMessageAt = item.createdAt;
        threads = [t, ...threads.filter(x => x !== t)];
        drawList();
      } catch (error) {
        messages = messages.filter(m => m !== temp);
        redrawBubbles();
        box.value = body;
        toast(error.message, 'error');
      }
    });
    box.focus();
  };

  const redrawBubbles = () => {
    const scroll = $('#chat-scroll', el);
    if (!scroll) return;
    const nearBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 120;
    $('#chat-bubbles', el).innerHTML = bubbles(messages, seenUpTo);
    if (nearBottom) scroll.scrollTop = scroll.scrollHeight;
  };

  async function openThread(id) {
    activeId = id;
    el.querySelector('.chat').classList.toggle('has-active', Boolean(id));
    messages = []; seenUpTo = null;
    if (id) {
      try {
        const data = await get(`/api/threads/${id}/messages`);
        messages = data.items; seenUpTo = data.seenUpTo;
        const t = threads.find(x => x.id === id);
        if (t) t.unread = 0;
        refreshBadges();
      } catch (error) { toast(error.message, 'error'); activeId = null; }
    }
    drawList();
    drawPane();
  }

  async function poll() {
    if (!isCurrent()) return;
    if (activeId && !document.hidden) {
      try {
        const last = messages.filter(m => !m.pending).at(-1);
        const data = await get(`/api/threads/${activeId}/messages${last ? `?after=${encodeURIComponent(last.createdAt)}` : ''}`);
        const known = new Set(messages.map(m => m.id));
        const fresh = data.items.filter(m => !known.has(m.id));
        if (fresh.length || data.seenUpTo !== seenUpTo) {
          messages.push(...fresh);
          seenUpTo = data.seenUpTo;
          redrawBubbles();
        }
      } catch { /* keep trying */ }
    }
    pollTimer = setTimeout(poll, POLL_MS);
  }
  async function pollList() {
    if (!isCurrent()) return;
    try { threads = (await get('/api/threads')).items; if (activeId) { const t = threads.find(x => x.id === activeId); if (t) t.unread = 0; } drawList(); } catch { /* ignore */ }
    listTimer = setTimeout(pollList, LIST_MS);
  }

  $('#thread-q', el).addEventListener('input', drawList);
  el.addEventListener('click', async event => {
    if (event.target.closest('[data-new-chat]')) return openNewChat();
    const pane = event.target.closest('[data-pane]');
    if (pane) {
      el.querySelectorAll('[data-pane]').forEach(b => b.classList.toggle('active', b === pane));
      const friends = pane.dataset.pane === 'friends';
      $('#thread-list', el).classList.toggle('hidden', friends);
      $('.chat-search', el).classList.toggle('hidden', friends);
      $('#friends-pane', el).classList.toggle('hidden', !friends);
      if (friends) drawFriends();
      return;
    }
    const fa = event.target.closest('[data-friend-act]');
    if (fa) {
      const id = fa.dataset.user, act = fa.dataset.friendAct;
      const restore = busy(fa);
      try {
        if (act === 'accept') { await post(`/api/friends/${id}`); toast('You are now friends.'); }
        if (act === 'decline' || act === 'cancel') await del(`/api/friends/${id}`);
        if (act === 'remove' && await confirmDialog({ title: 'Remove friend?', message: 'You can add each other again later.', confirmLabel: 'Remove', danger: true })) { await del(`/api/friends/${id}`); toast('Removed.'); }
        if (act === 'message') { await startChat(id); return; }
        await drawFriends(); refreshBadges();
      } catch (error) { restore(); toast(error.message, 'error'); }
      return;
    }
    const row = event.target.closest('.thread-row');
    if (row) { event.preventDefault(); history.replaceState(null, '', row.getAttribute('href')); return openThread(row.getAttribute('href').split('/').pop()); }
    if (event.target.closest('.chat-back')) { event.preventDefault(); history.replaceState(null, '', '#/messages'); return openThread(null); }
    if (event.target.closest('[data-block]')) {
      const t = threads.find(x => x.id === activeId);
      if (t && await confirmDialog({ title: `Block ${t.other.name}?`, message: 'They will not be able to message you or send requests to your listings. You can unblock them from their profile.', confirmLabel: 'Block', danger: true })) {
        try { await post(`/api/blocks/${t.other.id}`); toast(`${t.other.name} is blocked.`); } catch (error) { toast(error.message, 'error'); }
      }
    }
  });

  async function drawFriends() {
    const slot = $('#friends-pane', el);
    try {
      const f = await get('/api/friends');
      $('#fr-count', el).textContent = f.incoming.length ? f.incoming.length : '';
      const person = (p, actions) => `<div class="friend-row">${avatar(p.name, p.avatarUrl, 'sm')}
        <a class="grow" href="#/u/${p.id}" style="color:inherit;text-decoration:none;min-width:0"><b class="title">${esc(p.name)}${tick(p.verification)}</b><div class="tiny muted">@${esc(p.username || '')}${p.college ? ` · ${esc(p.college)}` : ''}</div></a>
        <div class="row">${actions}</div></div>`;
      slot.innerHTML = `
        <form class="add-friend" id="add-friend"><span class="at">@</span><input name="username" placeholder="Add a friend by username" autocomplete="off" aria-label="Username"><button class="btn btn-sm" type="submit">Add</button></form>
        ${f.incoming.length ? `<div class="pane-label">Requests · ${f.incoming.length}</div>${f.incoming.map(p => person(p, `<button class="btn btn-primary btn-sm" data-friend-act="accept" data-user="${p.id}">Accept</button><button class="btn btn-ghost btn-sm" data-friend-act="decline" data-user="${p.id}">Decline</button>`)).join('')}` : ''}
        <div class="pane-label">Friends · ${f.friends.length}</div>
        ${f.friends.map(p => person(p, `<button class="btn btn-ghost btn-icon btn-sm" data-friend-act="message" data-user="${p.id}" aria-label="Message">${icon('message', 'icon-sm')}</button><button class="btn btn-ghost btn-icon btn-sm" data-friend-act="remove" data-user="${p.id}" aria-label="Remove friend">${icon('x', 'icon-sm')}</button>`)).join('') || '<p class="small muted" style="padding:0 12px">No friends yet. Add someone by their username.</p>'}
        ${f.outgoing.length ? `<div class="pane-label">Sent · ${f.outgoing.length}</div>${f.outgoing.map(p => person(p, `<button class="btn btn-ghost btn-sm" data-friend-act="cancel" data-user="${p.id}">Cancel</button>`)).join('')}` : ''}`;
      $('#add-friend', el).addEventListener('submit', async e => {
        e.preventDefault();
        const name = e.target.elements.username.value.trim().replace(/^@/, '');
        if (!name) return;
        try {
          const { user } = await get(`/api/users/lookup?username=${encodeURIComponent(name)}`);
          const r = await post(`/api/friends/${user.id}`);
          toast(r.status === 'friends' ? `You and ${user.name} are now friends.` : `Friend request sent to ${user.name}.`);
          drawFriends();
        } catch (error) { toast(error.message, 'error'); }
      });
    } catch (error) { slot.innerHTML = `<p class="small muted" style="padding:12px">${esc(error.message)}</p>`; }
  }
  get('/api/friends').then(f => { const n = f.incoming.length; const c = $('#fr-count', el); if (c) c.textContent = n || ''; }).catch(() => {});

  await openThread(activeId);
  pollTimer = setTimeout(poll, POLL_MS);
  listTimer = setTimeout(pollList, LIST_MS);
  return () => { clearTimeout(pollTimer); clearTimeout(listTimer); };
}

/**
 * "New message": type someone's exact @username. Shows who it is before you
 * write, and explains if they only accept messages from friends.
 */
function openNewChat() {
  let found = null;
  openModal({
    title: 'New message',
    subtitle: 'Type their exact username. There is no directory, so only people who share their username can be found.',
    body: `<form id="new-chat"><div class="field"><label for="nc-user">Username</label>
        <div class="at-input"><span>@</span><input id="nc-user" name="username" autocomplete="off" spellcheck="false" placeholder="e.g. priya_3fa2c" autofocus></div></div>
      <div id="nc-result" class="nc-result"></div>
      <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit" disabled>${icon('message', 'icon-sm')}Message</button></div></form>`,
    onMount(modal, close) {
      const form = $('#new-chat', modal);
      const out = $('#nc-result', modal);
      const submit = form.querySelector('[type=submit]');
      const lookup = debounce(async value => {
        const name = value.trim().replace(/^@/, '');
        found = null; submit.disabled = true;
        if (name.length < 3) { out.innerHTML = ''; return; }
        out.innerHTML = '<span class="small muted">Looking…</span>';
        try {
          const r = await get(`/api/users/lookup?username=${encodeURIComponent(name)}`);
          found = r;
          out.innerHTML = `<div class="friend-row">${avatar(r.user.name, r.user.avatarUrl, 'sm')}<div class="grow"><b>${esc(r.user.name)}${tick(r.user.verification)}</b><div class="tiny muted">@${esc(r.user.username)}${r.user.college ? ` · ${esc(r.user.college)}` : ''}</div></div>
            ${r.friend === 'friends' ? '<span class="badge success">Friends</span>' : ''}</div>
            ${r.canMessage ? '' : `<div class="notice">${icon('lock')}<span>${r.user.id === state_user_id() ? 'That is you.' : `@${esc(r.user.username)} only accepts messages from friends.`}</span>
              ${r.user.id !== state_user_id() && r.friend === 'none' ? `<button type="button" class="btn btn-sm" data-add-friend="${r.user.id}" style="margin-left:auto">Add friend</button>` : r.friend === 'outgoing' ? '<span class="small" style="margin-left:auto">Request sent</span>' : ''}</div>`}`;
          submit.disabled = !r.canMessage;
        } catch (error) { out.innerHTML = `<span class="small" style="color:var(--danger)">${esc(error.message)}</span>`; }
      }, 300);
      form.elements.username.addEventListener('input', e => lookup(e.target.value));
      out.addEventListener('click', async e => {
        const btn = e.target.closest('[data-add-friend]');
        if (!btn) return;
        try { await post(`/api/friends/${btn.dataset.addFriend}`); btn.replaceWith(Object.assign(document.createElement('span'), { className: 'small', textContent: 'Request sent', style: 'margin-left:auto' })); toast('Friend request sent.'); }
        catch (error) { toast(error.message, 'error'); }
      });
      form.addEventListener('submit', async e => {
        e.preventDefault();
        if (!found || !found.canMessage) return;
        const restore = busy(submit);
        try { close(); await startChat(found.user.id); } catch (error) { restore(); toast(error.message, 'error'); }
      });
    }
  });
}
const state_user_id = () => (window.__svUserId || '');

/** Start (or reopen) a conversation and go to it. Used by listings and profiles. */
export async function startChat(userId, { kind, listingId } = {}) {
  const { id } = await post('/api/threads', { userId, kind, listingId });
  location.hash = `#/messages/${id}`;
}
