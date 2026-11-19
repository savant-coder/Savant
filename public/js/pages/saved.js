/**
 * Saved: everything you bookmarked across modules, grouped by module.
 */
import { $, esc, plural } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get } from '../core/api.js';
import { emptyState } from '../core/ui.js';
import { modules } from '../modules.js';
import { cardHtml, handleItemAction } from './listings.js';

export async function renderSaved({ el, isCurrent }) {
  let items = (await get('/api/bookmarks')).items;
  const draw = () => {
    const groups = Object.keys(modules).map(kind => ({ kind, list: items.filter(x => x.kind === kind) })).filter(g => g.list.length);
    el.innerHTML = `<div class="page-head"><div><h1>Saved</h1><p>${items.length ? `${plural(items.length, 'item')} you bookmarked for later.` : 'Bookmark listings to build your shortlist.'}</p></div></div>
      ${groups.length ? groups.map(g => `<section class="mt-lg"><h2 style="margin-bottom:12px" class="row">${icon(modules[g.kind].icon)} ${esc(modules[g.kind].title)} <span class="badge">${g.list.length}</span></h2>
        <div class="cards stagger">${g.list.map(x => cardHtml(g.kind, x)).join('')}</div></section>`).join('')
      : emptyState({ iconName: 'bookmark', title: 'Nothing saved yet', text: 'Tap the bookmark icon on any gig, item, tutor or opportunity.', action: '<a class="btn btn-primary" href="#/opportunities">Explore opportunities</a>' })}`;
  };
  const store = {
    get: (id, kind) => items.find(x => x.id === id && x.kind === kind),
    async refresh() { if (!isCurrent()) return; items = (await get('/api/bookmarks')).items; draw(); },
    onSaveToggle(item, saved) { if (!saved) { items = items.filter(x => x !== item); draw(); } }
  };
  el.addEventListener('click', event => handleItemAction(event, store));
  draw();
}
