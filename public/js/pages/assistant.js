/**
 * Savant AI full page (#/assistant, #/assistant/<conversation id>).
 * Conversation history on the left, the shared chat component on the right.
 */
import { esc, timeAgo } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, del } from '../core/api.js';
import { toast, confirmDialog } from '../core/ui.js';
import { createChat } from '../assistant/chat.js';

export async function renderAssistant({ el, param, isCurrent }) {
  el.innerHTML = `<div class="page-head"><div><span class="eyebrow">Assistant</span><h1>Savant AI</h1>
      <p>Ask about Savant, find listings, check your requests and payments, or get help raising a complaint.</p></div>
      <div class="actions"><button class="btn btn-primary" data-p="new">${icon('plus', 'icon-sm')}New conversation</button></div></div>
    <div class="ai-page">
      <aside class="card flush ai-history" aria-label="Your conversations">
        <button class="ai-history-toggle" type="button" data-p="toggle" aria-expanded="false">${icon('list', 'icon-sm')}<span>Conversations</span>${icon('chevronDown', 'icon-sm')}</button>
        <div class="ai-history-list" id="ai-history"><div class="ai-state" data-state="loading"><p class="tiny muted">Loading…</p></div></div>
      </aside>
      <section class="card flush ai-page-chat" id="ai-page-chat"></section>
    </div>`;

  const listEl = el.querySelector('#ai-history');
  const historyBox = el.querySelector('.ai-history');
  let conversations = [];
  let nextBefore = null;
  let activeId = param || null;

  const setUrl = id => { const want = id ? `#/assistant/${id}` : '#/assistant'; if (location.hash !== want) history.replaceState(null, '', want); };

  function drawList() {
    if (!conversations.length) {
      listEl.innerHTML = `<div class="ai-state" data-state="empty"><p class="small muted">No conversations yet. Your chats with Savant AI are saved here, and only you can see them.</p></div>`;
      return;
    }
    listEl.innerHTML = conversations.map(c => `<div class="ai-history-item ${c.id === activeId ? 'active' : ''}">
        <button type="button" class="ai-history-open" data-p="open" data-id="${esc(c.id)}" ${c.id === activeId ? 'aria-current="true"' : ''}>
          <span class="title">${esc(c.title)}</span><span class="tiny muted">${esc(timeAgo(c.updatedAt))}</span></button>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" data-p="delete" data-id="${esc(c.id)}" aria-label="Delete conversation" title="Delete">${icon('trash', 'icon-sm')}</button>
      </div>`).join('') + (nextBefore ? '<button type="button" class="btn btn-sm btn-block ai-more" data-p="more">Load older</button>' : '');
  }

  async function loadList(more = false) {
    try {
      const data = await get(`/api/assistant/conversations?limit=25${more && nextBefore ? `&before=${encodeURIComponent(nextBefore)}` : ''}`);
      conversations = more ? [...conversations, ...data.conversations] : data.conversations;
      nextBefore = data.nextBefore;
      drawList();
    } catch (error) {
      listEl.innerHTML = `<div class="ai-state ai-error" data-state="error">${icon('alert', 'icon-sm')}<span>${esc(error.message)}</span><button type="button" class="btn btn-sm" data-p="retry-list">Retry</button></div>`;
    }
  }

  const chat = createChat(el.querySelector('#ai-page-chat'), {
    variant: 'page',
    onChange({ id, missing }) {
      if (missing) { toast('That conversation no longer exists.', 'error'); activeId = null; setUrl(null); loadList(); return; }
      activeId = id; setUrl(id); loadList();
    }
  });

  function select(id) {
    activeId = id;
    setUrl(id);
    drawList();
    chat.open(id);
    historyBox.classList.remove('open');
    if (!id) chat.focus();
  }

  el.addEventListener('click', async event => {
    const b = event.target.closest('[data-p]');
    if (!b) return;
    const what = b.dataset.p;
    if (what === 'new') { if (!chat.busy) select(null); }
    else if (what === 'open') { if (!chat.busy) select(b.dataset.id); }
    else if (what === 'more') loadList(true);
    else if (what === 'retry-list') loadList();
    else if (what === 'toggle') { const open = historyBox.classList.toggle('open'); b.setAttribute('aria-expanded', String(open)); }
    else if (what === 'delete') {
      const ok = await confirmDialog({ title: 'Delete this conversation?', message: 'Its messages are removed for good. Complaints you already submitted are not affected.', confirmLabel: 'Delete', danger: true });
      if (!ok) return;
      try {
        await del(`/api/assistant/conversations/${encodeURIComponent(b.dataset.id)}`);
        conversations = conversations.filter(c => c.id !== b.dataset.id);
        if (activeId === b.dataset.id) select(null); else drawList();
        toast('Conversation deleted.');
      } catch (error) { toast(error.message, 'error'); }
    }
  });

  await Promise.all([loadList(), chat.open(activeId)]);
  if (!isCurrent()) { chat.destroy(); return; }
  return () => chat.destroy();
}
