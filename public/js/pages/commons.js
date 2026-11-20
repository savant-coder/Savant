/**
 * The Commons: student discussion board with real upvotes (one per user,
 * toggleable), comment threads, community filters, sorting and full CRUD on
 * your own posts.
 */
import { $, $$, esc, initials, timeAgo, plural } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, post, put, del } from '../core/api.js';
import { toast, openModal, confirmDialog, emptyState } from '../core/ui.js';
import { renderFields, bindForm } from '../core/forms.js';
import { photoPicker, avatar, gallery, bindGalleries } from '../core/images.js';
import { personLink } from '../core/trust.js';

const V = window.Validation;
const FIELDS = V.resources.posts.fields;

function postCard(p) {
  return `<article class="card item-card post-card" data-id="${p.id}" data-kind="posts">
    <div class="vote"><button data-act="vote" class="${p.voted ? 'on' : ''}" aria-pressed="${p.voted}" aria-label="Upvote">${icon('arrowUp')}</button><b data-votes>${p.vote_count}</b></div>
    <div class="post-main">
      <div class="row wrap" style="gap:6px"><span class="badge accent">${esc(p.community)}</span>${p.is_mine ? '<span class="badge">Yours</span>' : ''}</div>
      <h3><button class="link-btn" data-act="open" style="color:var(--text);text-align:left;font-weight:600">${esc(p.title)}</button></h3>
      <p class="desc">${esc(p.body)}</p>
      ${gallery(p.images)}
      <div class="foot">
        ${avatar(p.owner_name, p.owner_avatar, 'xs')}
        <span class="small">${personLink(p.owner_id, p.owner_name, p.owner_verification)} <span class="muted">· ${esc(timeAgo(p.created_at))}</span></span>
        <span class="spacer"></span>
        <button class="btn btn-ghost btn-sm" data-act="open">${icon('message', 'icon-sm')}${plural(p.comment_count, 'comment')}</button>
        ${p.is_mine ? `<button class="btn btn-ghost btn-icon btn-sm" data-act="edit" aria-label="Edit">${icon('edit')}</button>
        <button class="btn btn-ghost btn-icon btn-sm btn-danger" data-act="delete" aria-label="Delete">${icon('trash')}</button>` : ''}
      </div>
    </div>
  </article>`;
}

function openEditor(item, onSaved) {
  const mode = item ? 'edit' : 'create';
  openModal({
    title: item ? 'Edit post' : 'Start a discussion',
    subtitle: 'Ask a question, share advice or start a conversation.',
    wide: true,
    body: `<form id="post-form"><div class="form-error" role="alert"></div>${renderFields(FIELDS, item || {}, mode)}
      <div id="post-photos" class="field"></div>
      <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">${item ? 'Save changes' : 'Publish post'}</button></div></form>`,
    onMount(el, close) {
      const photos = photoPicker($('#post-photos', el), { initial: item ? item.images || [] : [], hint: 'Screenshots, notes or anything that helps.' });
      bindForm($('#post-form', el), FIELDS, {
        mode, original: item,
        async onSubmit(values) {
          if (photos.pending()) throw new Error('Wait for the photos to finish uploading.');
          values.images = photos.ids();
          item ? await put(`/api/posts/${item.id}`, values) : await post('/api/posts', values);
          close();
          toast(item ? 'Post updated.' : 'Post published.');
          onSaved();
        }
      });
    }
  });
}

function commentHtml(c) {
  return `<div class="comment" data-comment="${c.id}">${avatar(c.author, c.author_avatar)}
    <div style="flex:1;min-width:0"><div class="row"><b class="small">${esc(c.author)}</b><span class="tiny muted">${esc(timeAgo(c.created_at))}</span>
    ${c.is_mine ? `<button class="btn btn-ghost btn-icon btn-sm btn-danger" style="margin-left:auto;width:26px;height:26px" data-del-comment="${c.id}" aria-label="Delete comment">${icon('trash', 'icon-sm')}</button>` : ''}</div>
    <div class="body">${esc(c.body)}</div></div></div>`;
}

async function openThread(p, onChange) {
  const { items } = await get(`/api/posts/${p.id}/comments`);
  openModal({
    title: p.title,
    subtitle: `${p.community} · ${p.owner_name} · ${timeAgo(p.created_at)}`,
    wide: true,
    body: `<p style="white-space:pre-wrap">${esc(p.body)}</p>${gallery(p.images)}
      <h3 class="mt-lg" style="margin-bottom:4px" id="comment-heading">${plural(items.length, 'comment')}</h3>
      <div id="comments">${items.map(commentHtml).join('') || '<p class="muted small" id="no-comments">No comments yet. Start the conversation.</p>'}</div>
      <form id="comment-form" class="mt"><div class="form-error" role="alert"></div>${renderFields(V.forms.comment)}
      <div class="modal-foot"><button class="btn btn-primary" type="submit">${icon('send', 'icon-sm')}Post comment</button></div></form>`,
    onMount(el) {
      bindGalleries(el);
      const list = $('#comments', el);
      let count = items.length;
      const setCount = n => { count = n; $('#comment-heading', el).textContent = plural(n, 'comment'); onChange(); };
      const form = $('#comment-form', el);
      bindForm(form, V.forms.comment, {
        busyLabel: 'Posting…',
        async onSubmit(values) {
          const { item } = await post(`/api/posts/${p.id}/comments`, values);
          $('#no-comments', el)?.remove();
          list.insertAdjacentHTML('beforeend', commentHtml(item));
          form.reset();
          const counter = form.querySelector('[data-counter]');
          if (counter) counter.textContent = `0 / ${V.forms.comment[0].maxLength}`;
          form.querySelector('[data-field="body"]').classList.remove('valid', 'invalid');
          setCount(count + 1);
          toast('Comment posted.');
        }
      });
      list.addEventListener('click', async event => {
        const id = event.target.closest('[data-del-comment]')?.dataset.delComment;
        if (!id) return;
        try { await del(`/api/comments/${id}`); $(`[data-comment="${id}"]`, el).remove(); setCount(count - 1); toast('Comment deleted.'); }
        catch (error) { toast(error.message, 'error'); }
      });
    }
  });
}

export async function renderCommons({ el, isCurrent }) {
  let items = (await get('/api/posts')).items;
  const communities = FIELDS.find(f => f.name === 'community').options;
  const view = { q: '', chip: 'All', sort: 'new', mine: false };

  el.innerHTML = `
    <div class="page-head"><div><span class="eyebrow"><span class="dot"></span>Community · ${plural(items.length, 'discussion')}</span><h1 style="margin-top:12px">The Commons</h1><p>Questions, advice and the occasional rant, from students around the world.</p></div>
      <div class="actions"><button class="btn btn-primary" data-new>${icon('plus', 'icon-sm')}Start a discussion</button></div></div>
    <div class="toolbar">
      <div class="search-box">${icon('search')}<input class="input" id="c-q" type="search" placeholder="Search discussions…" aria-label="Search"></div>
      <select class="input" id="c-sort" aria-label="Sort"><option value="new">Newest</option><option value="top">Most upvoted</option><option value="discussed">Most discussed</option></select>
      <label class="checkbox"><input type="checkbox" id="c-mine"> Only mine</label>
    </div>
    <div class="chips">${['All', ...communities].map(c => `<button class="chip ${c === 'All' ? 'active' : ''}" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <div class="result-count" id="c-count"></div>
    <div id="c-body"></div>`;

  const draw = () => {
    const q = view.q.toLowerCase();
    let list = items.filter(p => (!q || `${p.title} ${p.body} ${p.owner_name}`.toLowerCase().includes(q)) && (view.chip === 'All' || p.community === view.chip) && (!view.mine || p.is_mine));
    list = [...list].sort({
      new: (a, b) => new Date(b.created_at) - new Date(a.created_at),
      top: (a, b) => b.vote_count - a.vote_count,
      discussed: (a, b) => b.comment_count - a.comment_count
    }[view.sort]);
    $('#c-count', el).textContent = items.length ? `Showing ${list.length} of ${plural(items.length, 'discussion')}` : '';
    $('#c-body', el).innerHTML = !items.length
      ? emptyState({ iconName: 'message', title: 'No discussions yet', text: 'Start the first conversation.', action: `<button class="btn btn-primary" data-new>${icon('plus', 'icon-sm')}Start a discussion</button>` })
      : list.length ? `<div class="stack stagger">${list.map(postCard).join('')}</div>` : emptyState({ iconName: 'filter', title: 'No matches', text: 'Try another search or community.' });
  };
  const refresh = async () => { if (!isCurrent()) return; items = (await get('/api/posts')).items; draw(); };

  $('#c-q', el).addEventListener('input', e => { view.q = e.target.value; draw(); });
  $('#c-sort', el).addEventListener('change', e => { view.sort = e.target.value; draw(); });
  $('#c-mine', el).addEventListener('change', e => { view.mine = e.target.checked; draw(); });
  bindGalleries(el);
  el.addEventListener('click', async event => {
    if (event.target.closest('[data-open-photo]')) return;
    const chip = event.target.closest('[data-chip]');
    if (chip) { view.chip = chip.dataset.chip; $$('[data-chip]', el).forEach(c => c.classList.toggle('active', c === chip)); return draw(); }
    if (event.target.closest('[data-new]')) return openEditor(null, refresh);
    const button = event.target.closest('[data-act]');
    if (!button) return;
    const card = button.closest('[data-id]');
    const p = items.find(x => x.id === card.dataset.id);
    const act = button.dataset.act;
    if (act === 'vote') {
      try {
        const { voted, votes } = await post(`/api/posts/${p.id}/vote`);
        Object.assign(p, { voted, vote_count: votes });
        button.classList.toggle('on', voted);
        button.setAttribute('aria-pressed', voted);
        $('[data-votes]', card).textContent = votes;
        button.classList.add('pulse'); setTimeout(() => button.classList.remove('pulse'), 300);
      } catch (error) { toast(error.message, 'error'); }
    }
    if (act === 'open') openThread(p, refresh).catch(error => toast(error.message, 'error'));
    if (act === 'edit') openEditor(p, refresh);
    if (act === 'delete' && await confirmDialog({ title: 'Delete this post?', message: 'The post and all of its comments and votes will be removed.', confirmLabel: 'Delete', danger: true })) {
      try { await del(`/api/posts/${p.id}`); toast('Post deleted.'); refresh(); } catch (error) { toast(error.message, 'error'); }
    }
  });
  draw();
  if (sessionStorage.getItem('os-open-create') === 'posts') { sessionStorage.removeItem('os-open-create'); setTimeout(() => openEditor(null, refresh), 60); }
}
