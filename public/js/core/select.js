/**
 * Custom dropdown that replaces a native <select> visually while keeping it
 * as the source of truth: choosing an option updates the hidden select and
 * fires its normal "change" event, so existing listeners keep working.
 *
 * Keyboard: Enter / Space / ArrowDown open; arrows move; Enter picks;
 * Escape or Tab close. Works with screen readers via the listbox pattern.
 */
import { esc } from './dom.js';
import { icon } from './icons.js';

let uid = 0;

export function enhanceSelect(select) {
  if (!select || select.dataset.enhanced) return;
  select.dataset.enhanced = '1';
  const id = `sel-${++uid}`;
  const wrap = document.createElement('div');
  wrap.className = 'select';
  select.parentNode.insertBefore(wrap, select);
  wrap.append(select);
  select.classList.add('sr-only');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'select-btn';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', select.getAttribute('aria-label') || 'Choose an option');
  const menu = document.createElement('ul');
  menu.className = 'select-menu';
  menu.id = `${id}-menu`;
  menu.setAttribute('role', 'listbox');
  button.setAttribute('aria-controls', menu.id);
  wrap.append(button, menu);

  let active = select.selectedIndex;
  const options = () => [...select.options];

  const drawButton = () => {
    const current = select.options[select.selectedIndex];
    button.innerHTML = `<span class="select-label">${esc(current ? current.textContent : '')}</span>${icon('chevronDown', 'icon-sm')}`;
  };
  const drawMenu = () => {
    menu.innerHTML = options().map((o, i) => `<li role="option" id="${id}-o${i}" data-i="${i}" aria-selected="${i === select.selectedIndex}" class="${i === active ? 'active' : ''}">
      <span>${esc(o.textContent)}</span></li>`).join('');
    menu.setAttribute('aria-activedescendant', `${id}-o${active}`);
  };
  const open = () => {
    if (wrap.classList.contains('open')) return;
    active = select.selectedIndex;
    drawMenu();
    wrap.classList.add('open');
    button.setAttribute('aria-expanded', 'true');
    // Flip upwards if there is no room below.
    const rect = button.getBoundingClientRect();
    wrap.classList.toggle('up', window.innerHeight - rect.bottom < 280 && rect.top > 280);
    document.addEventListener('pointerdown', outside, true);
  };
  const close = () => {
    wrap.classList.remove('open');
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
  };
  const outside = event => { if (!wrap.contains(event.target)) close(); };
  const choose = i => {
    if (i !== select.selectedIndex) {
      select.selectedIndex = i;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    drawButton();
    close();
    button.focus();
  };

  button.addEventListener('click', () => (wrap.classList.contains('open') ? close() : open()));
  menu.addEventListener('click', event => {
    const li = event.target.closest('[data-i]');
    if (li) choose(Number(li.dataset.i));
  });
  menu.addEventListener('pointermove', event => {
    const li = event.target.closest('[data-i]');
    if (li && Number(li.dataset.i) !== active) { active = Number(li.dataset.i); drawMenu(); }
  });
  button.addEventListener('keydown', event => {
    const isOpen = wrap.classList.contains('open');
    const n = select.options.length;
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      if (!isOpen) return open();
      active = (active + (event.key === 'ArrowDown' ? 1 : -1) + n) % n;
      drawMenu();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      isOpen ? choose(active) : open();
    } else if (event.key === 'Escape' && isOpen) {
      event.preventDefault(); event.stopPropagation(); close();
    } else if (event.key === 'Tab') close();
  });
  // Keep the button in sync if code changes the select (e.g. "Clear filters").
  select.addEventListener('change', drawButton);
  new MutationObserver(drawButton).observe(select, { childList: true, subtree: true, attributes: true });
  const sync = () => drawButton();
  select.addEventListener('sv-sync', sync);
  drawButton();
}

/** Enhance every toolbar select inside root. */
export function enhanceSelects(root, selector = '.toolbar select') {
  root.querySelectorAll(selector).forEach(enhanceSelect);
}
