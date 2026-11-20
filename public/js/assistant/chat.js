/**
 * The Savant AI chat surface. One implementation, used by both the floating
 * widget and the full /assistant page:
 *
 *   const chat = createChat(container, { variant: 'widget' | 'page', onChange });
 *   chat.open(conversationId | null);   // null = a fresh conversation
 *   chat.destroy();
 *
 * It only talks to /api/assistant/*. Replies are rendered with formatMessage,
 * which escapes everything first. Complaint drafts appear as cards; only the
 * user's click on Confirm submits them.
 */
import { esc } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, post } from '../core/api.js';
import { toast } from '../core/ui.js';
import { formatMessage } from './format.js';
import { state } from '../core/state.js';

/** Shown in the introductory message. Each line is something the assistant really does. */
const CAPABILITIES = [
  ['search', 'Find listings', 'Gigs, internships, tutors, competitions and items for sale, from live Savant data.'],
  ['inbox', 'Check your activity', 'Your applications, requests, payments and tickets, and what to do next.'],
  ['wallet', 'Explain payments', 'Paying online, escrow for unverified sellers, UPI and refunds.'],
  ['flag', 'Raise a complaint', 'I draft a Help & Redressal ticket; nothing is sent until you press Confirm.'],
  ['graduation', 'Study and career tips', 'Resumes, interviews, budgeting and making the most of Savant.']
];

let statusPromise = null;
/** Cached /api/assistant/status (availability + suggested prompts). */
export function assistantStatus(refresh = false) {
  if (refresh || !statusPromise) statusPromise = get('/api/assistant/status').catch(error => { statusPromise = null; throw error; });
  return statusPromise;
}

const newClientId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

const ACTION_LABEL = { confirmed: 'Submitted', cancelled: 'Cancelled', expired: 'Expired', failed: 'Could not submit' };

function actionCard(a) {
  const p = a.payload || {};
  const done = a.status !== 'pending';
  return `<div class="ai-draft ${done ? `is-${esc(a.status)}` : ''}" data-action-id="${esc(a.id)}">
    <div class="ai-draft-head">${icon('flag', 'icon-sm')}<b>Complaint draft</b><span class="ai-draft-state">${done ? esc(ACTION_LABEL[a.status] || a.status) : 'Not submitted yet'}</span></div>
    <dl>
      <dt>Category</dt><dd>${esc(p.category)}</dd>
      <dt>Subject</dt><dd>${esc(p.subject)}</dd>
      <dt>Details</dt><dd class="ai-draft-desc">${esc(p.description)}</dd>
    </dl>
    ${a.status === 'confirmed' && a.result ? `<p class="ai-draft-ok">${icon('checkCircle', 'icon-sm')}Reference <b>${esc(a.result.reference)}</b>. Track it in <a href="#/payments">Payments &amp; Support</a>.</p>` : ''}
    ${a.status === 'failed' && a.result && a.result.error ? `<p class="ai-draft-err">${esc(a.result.error)}</p>` : ''}
    ${done ? '' : `<p class="tiny muted">Nothing is sent until you press Confirm. The Savant team will see this and your account name.</p>
    <div class="ai-draft-actions"><button class="btn btn-primary btn-sm" data-ai="confirm">${icon('check', 'icon-sm')}Confirm and submit</button><button class="btn btn-sm" data-ai="cancel">Cancel</button></div>`}
  </div>`;
}

function messageHtml(m) {
  if (m.role === 'user') {
    return `<div class="ai-msg user ${m.failed ? 'failed' : ''}" data-id="${esc(m.id || '')}">
      <div class="ai-bubble">${esc(m.content).replace(/\n/g, '<br>')}</div>
      ${m.notice ? `<div class="ai-notice">${icon('lock', 'icon-sm')}${esc(m.notice)}</div>` : ''}
    </div>`;
  }
  return `<div class="ai-msg assistant" data-id="${esc(m.id || '')}">
    <span class="ai-avatar" aria-hidden="true">${icon('sparkles', 'icon-sm')}</span>
    <div class="ai-body">
      <div class="ai-bubble">${formatMessage(m.content)}</div>
      ${(m.actions || []).map(actionCard).join('')}
      ${m.notice ? `<div class="ai-notice">${esc(m.notice)}</div>` : ''}
    </div>
  </div>`;
}

export function createChat(root, { variant = 'widget', onChange = () => {} } = {}) {
  let conversationId = null;
  let messages = [];
  let sending = false;
  let failed = null; // { clientId, content, error, retryable }
  let status = null;
  let destroyed = false;
  let loadToken = 0;

  root.classList.add('ai-chat', `ai-chat-${variant}`);
  root.innerHTML = `<div class="ai-log" role="log" aria-live="polite" aria-relevant="additions" tabindex="0"></div>
    <form class="ai-composer" novalidate>
      <label class="sr-only" for="ai-input-${variant}">Message Savant AI</label>
      <textarea id="ai-input-${variant}" rows="1" maxlength="2000" placeholder="Ask Savant AI…" autocomplete="off"></textarea>
      <button class="btn btn-primary btn-icon ai-send" type="submit" aria-label="Send">${icon('send')}</button>
      <div class="ai-composer-foot"><span>Enter to send · Shift+Enter for a new line</span><span class="ai-count"></span></div>
    </form>`;
  const log = root.querySelector('.ai-log');
  const form = root.querySelector('.ai-composer');
  const input = form.querySelector('textarea');
  const sendBtn = form.querySelector('.ai-send');
  const count = form.querySelector('.ai-count');

  const scrollDown = () => requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, variant === 'page' ? 220 : 140)}px`; };
  const updateCount = () => { const n = input.value.length; count.textContent = n > 1600 ? `${n}/2000` : ''; };
  const setBusy = on => { sending = on; sendBtn.disabled = on; root.classList.toggle('is-busy', on); };

  function suggestionsHtml() {
    const list = (status && status.suggestions) || [];
    return `<div class="ai-suggest">${list.map(s => `<button type="button" class="ai-chip" data-ai="suggest">${esc(s)}</button>`).join('')}</div>`;
  }

  function render() {
    if (destroyed) return;
    if (status && !status.available) {
      const isAdmin = state.user && state.user.role === 'admin';
      log.innerHTML = `<div class="ai-state" data-state="unavailable">${icon('info')}<h3>Savant AI is not available right now</h3>
        <p>The assistant has not been switched on for this server, or it is temporarily offline. Everything else on Savant works as usual.</p>
        ${isAdmin ? `<div class="ai-admin-diag"><b>Admin details</b>
          <ul>${(status.problems || []).map(p => `<li>${esc(p)}</li>`).join('') || '<li>The configuration looks complete.</li>'}</ul>
          <p class="tiny muted">Set these in Render, under the web service's Environment tab, then redeploy.</p>
          <button type="button" class="btn btn-sm" data-ai="test">${icon('refresh', 'icon-sm')}Test connection</button>
          <p class="ai-diag-result tiny" aria-live="polite"></p></div>` : ''}</div>`;
      input.disabled = true; sendBtn.disabled = true;
      return;
    }
    input.disabled = false; if (!sending) sendBtn.disabled = false;
    if (!messages.length && !sending && !failed) {
      // Introductory message: who Savant AI is and what it can do, then one-tap suggestions.
      const first = esc(((state.user && state.user.name) || '').split(' ')[0] || 'there');
      log.innerHTML = `<div class="ai-intro" data-state="empty">
        <div class="ai-msg assistant">
          <span class="ai-avatar" aria-hidden="true">${icon('sparkles', 'icon-sm')}</span>
          <div class="ai-body"><div class="ai-bubble">
            <p><strong>Hi ${first}, I'm Savant AI.</strong> I know my way around Savant and can look things up for you. Here is what I can do:</p>
            <ul class="ai-caps">
              ${CAPABILITIES.map(([ic, title, text]) => `<li><span class="ai-cap-icon">${icon(ic, 'icon-sm')}</span><span><b>${title}</b><small>${text}</small></span></li>`).join('')}
            </ul>
            <p class="ai-intro-note">${icon('lock', 'icon-sm')} I only see your own account, and I never ask for passwords, OTPs, UPI PINs or card details.</p>
            ${state.user && state.user.role === 'admin' ? '<p class="ai-intro-note"><button type="button" class="link-btn" data-ai="test">Test connection to Gemini (admin)</button> <span class="ai-diag-result"></span></p>' : ''}
          </div></div>
        </div>
        <p class="ai-try">Try one of these</p>
        ${suggestionsHtml()}
      </div>`;
      return;
    }
    log.innerHTML = messages.map(messageHtml).join('')
      + (sending ? `<div class="ai-msg assistant" data-state="loading"><span class="ai-avatar" aria-hidden="true">${icon('sparkles', 'icon-sm')}</span><div class="ai-typing" aria-label="Savant AI is typing"><i></i><i></i><i></i></div></div>` : '')
      + (failed ? `<div class="ai-state ai-error" data-state="error" role="alert">${icon('alert', 'icon-sm')}<span>${esc(failed.error)}${failed.detail ? `<small class="ai-err-detail">${esc(failed.detail)}</small>` : ''}</span>${failed.retryable ? '<button type="button" class="btn btn-sm" data-ai="retry">Try again</button>' : ''}</div>` : '');
    scrollDown();
  }

  async function open(id) {
    const token = ++loadToken;
    failed = null;
    conversationId = id || null;
    messages = [];
    log.innerHTML = `<div class="ai-state" data-state="loading"><div class="ai-typing"><i></i><i></i><i></i></div><p class="tiny muted">Loading…</p></div>`;
    try {
      status = await assistantStatus();
      if (id) {
        const data = await get(`/api/assistant/conversations/${encodeURIComponent(id)}`);
        if (token !== loadToken) return;
        messages = data.messages;
      }
    } catch (error) {
      if (token !== loadToken) return;
      if (error.status === 404) { conversationId = null; messages = []; onChange({ id: null, missing: true }); }
      else { log.innerHTML = `<div class="ai-state ai-error" data-state="error" role="alert">${icon('alert')}<p>${esc(error.message)}</p><button type="button" class="btn btn-sm" data-ai="reload">Try again</button></div>`; return; }
    }
    if (token !== loadToken) return;
    render();
  }

  async function send(content, clientId = newClientId()) {
    if (sending || !content.trim()) return;
    if (content.length > 2000) { toast('Messages can be up to 2000 characters.', 'error'); return; }
    failed = null;
    const optimistic = { role: 'user', content, pending: true, clientId };
    if (!messages.some(m => m.clientId === clientId)) messages.push(optimistic);
    setBusy(true);
    render();
    try {
      if (!conversationId) {
        const { conversation } = await post('/api/assistant/conversations');
        conversationId = conversation.id;
        onChange({ id: conversationId, created: true });
      }
      const data = await post(`/api/assistant/conversations/${conversationId}/messages`, { content, clientId });
      messages = messages.filter(m => m.clientId !== clientId);
      messages.push(data.message, data.reply);
      onChange({ id: conversationId, updated: true });
    } catch (error) {
      const m = messages.find(x => x.clientId === clientId);
      if (error.data && error.data.message && m) Object.assign(m, error.data.message, { clientId, failed: false });
      if (error.data && error.data.code === 'not_configured') { status = await assistantStatus(true).catch(() => status); }
      const d = error.data && error.data.detail;
      failed = { clientId, content, error: error.message || 'Something went wrong.', retryable: error.status !== 400 && error.status !== 404 && !(error.data && error.data.retryable === false),
        detail: d ? `Admin detail: ${d.category}${d.status ? `, HTTP ${d.status}` : ''}, ${d.error}${d.detail ? `: ${d.detail}` : ''}` : '' };
      if (error.status === 404) { conversationId = null; onChange({ id: null, missing: true }); }
    } finally {
      setBusy(false);
      render();
    }
  }

  async function decide(actionId, verb, button) {
    button.disabled = true;
    const card = button.closest('.ai-draft');
    card.querySelectorAll('button').forEach(b => { b.disabled = true; });
    try {
      await post(`/api/assistant/actions/${encodeURIComponent(actionId)}/${verb}`);
      if (verb === 'confirm') toast('Complaint submitted.');
      const data = await get(`/api/assistant/conversations/${conversationId}`);
      messages = data.messages;
      render();
      onChange({ id: conversationId, updated: true });
    } catch (error) {
      toast(error.message, 'error');
      card.querySelectorAll('button').forEach(b => { b.disabled = false; });
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || sending) return;
    input.value = ''; grow(); updateCount();
    send(text);
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); form.requestSubmit(); }
  });
  input.addEventListener('input', () => { grow(); updateCount(); });
  root.addEventListener('click', event => {
    const el = event.target.closest('[data-ai]');
    if (!el) return;
    const what = el.dataset.ai;
    if (what === 'suggest') send(el.textContent.trim());
    else if (what === 'retry' && failed) send(failed.content, failed.clientId);
    else if (what === 'reload') open(conversationId);
    else if (what === 'test') testConnection(el);
    else if (what === 'confirm' || what === 'cancel') decide(el.closest('[data-action-id]').dataset.actionId, what, el);
  });

  /** Admin: one tiny request to Gemini, then show whether the key and model work. */
  async function testConnection(button) {
    const out = button.parentElement.querySelector('.ai-diag-result') || button.closest('[data-state]').querySelector('.ai-diag-result');
    button.disabled = true;
    if (out) out.textContent = 'Testing…';
    try {
      const r = await post('/api/assistant/test-connection');
      if (out) { out.textContent = r.message; out.className = `ai-diag-result tiny ${r.ok ? 'ok' : 'bad'}`; }
      if (r.ok) { status = await assistantStatus(true); if (status.available) setTimeout(render, 1200); }
    } catch (error) {
      if (out) { out.textContent = error.message; out.className = 'ai-diag-result tiny bad'; }
    } finally { button.disabled = false; }
  }

  return {
    open,
    focus: () => { if (!input.disabled) input.focus(); },
    get conversationId() { return conversationId; },
    get busy() { return sending; },
    destroy() { destroyed = true; loadToken += 1; root.innerHTML = ''; }
  };
}

