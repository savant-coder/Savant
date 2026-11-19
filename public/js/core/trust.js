/**
 * Trust signals shown next to people: verification tick, star rating and
 * earned badges. Kept in one place so every page shows them the same way.
 */
import { esc } from './dom.js';
import { icon } from './icons.js';

const TICK = '<svg class="tick-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.8l2.6 1.9 3.2-.2 1 3 2.6 1.9-1 3.1 1 3.1-2.6 1.9-1 3-3.2-.2L12 22.2l-2.6-1.9-3.2.2-1-3-2.6-1.9 1-3.1-1-3.1 2.6-1.9 1-3 3.2.2z" fill="currentColor"/><path d="M8 12.3l2.7 2.7L16.2 9.4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** Blue tick for verified students, nothing for email-only accounts (keeps the tick meaningful). */
export function tick(verification, { withLabel = false } = {}) {
  if (verification !== 'verified') return '';
  return `<span class="tick" title="Verified student">${TICK}${withLabel ? '<span>Verified</span>' : ''}</span>`;
}

/** "★ 4.6 (12)" compact rating, or nothing when there are no reviews. */
export function ratingChip(avg, count) {
  if (!count) return '';
  return `<span class="rating-chip" title="${Number(avg).toFixed(1)} from ${count} review${count === 1 ? '' : 's'}">${icon('star', 'icon-sm')}${Number(avg).toFixed(1)}<span class="muted">(${count})</span></span>`;
}

/** Full 5-star display. */
export function stars(value) {
  const v = Math.round(Number(value) || 0);
  return `<span class="stars" aria-label="${v} out of 5">${[1, 2, 3, 4, 5].map(i => `<span class="${i <= v ? 'on' : ''}">★</span>`).join('')}</span>`;
}

/** Interactive 1-5 star input for review forms. */
export function starInput(name = 'rating') {
  return `<div class="star-input" role="radiogroup" aria-label="Rating">${[5, 4, 3, 2, 1].map(i => `<input type="radio" id="${name}-${i}" name="${name}" value="${i}"><label for="${name}-${i}" title="${i} star${i === 1 ? '' : 's'}">★</label>`).join('')}</div>`;
}

const BADGE_ICON = { verified: 'shield', gigs: 'briefcase', seller: 'bag', tutor: 'graduation', client: 'users', rated: 'star', founder: 'rocket', helpful: 'message', profile: 'user' };
export function badgeList(badges, { compact = false } = {}) {
  if (!badges || !badges.length) return compact ? '' : '<p class="small muted">No badges yet. They come from completed gigs, sales, sessions and good reviews.</p>';
  return `<div class="badge-list ${compact ? 'compact' : ''}">${badges.map(b => `<span class="earned ${b.tier}" title="${esc(b.description)}">
    <span class="earned-icon">${icon(BADGE_ICON[b.id] || 'star', 'icon-sm')}</span><span><b>${esc(b.label)}</b>${compact ? '' : `<small>${esc(b.description)}</small>`}</span></span>`).join('')}</div>`;
}

/** Name linking to the public profile, with tick. */
export function personLink(id, name, verification) {
  return `<a class="person-link" href="#/u/${esc(id)}">${esc(name || 'Student')}</a>${tick(verification)}`;
}
