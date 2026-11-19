/**
 * Motion and decoration helpers for the studio-style look:
 *   revealWords()   split headings into words that rise into place
 *   preloader()     big 0 to 100 counter shown once per session
 *   scrollIndicator() thin progress bar on the right edge
 *   heroCanvas()    soft, cursor-reactive light orbs for the auth stage
 *   marquee(), crosses(), roll()  small HTML builders
 * Everything respects prefers-reduced-motion.
 */
import { esc } from './dom.js';

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** "Label" -> markup whose text rolls upward on hover (CSS .roll). */
export const roll = text => `<span class="roll" data-text="${esc(text)}"><span>${esc(text)}</span></span>`;

/** A row of "+" crosses joined by a dashed line. */
export const crosses = (n = 5) => `<div class="crosses" aria-hidden="true">${'<i></i>'.repeat(n)}</div>`;

/** Infinite horizontal band of words separated by a glyph. */
export function marquee(words, { dark = false, glyph = '✦' } = {}) {
  const run = words.map(w => `${esc(w)} <b>${glyph}</b>`).join(' ');
  return `<div class="marquee ${dark ? 'dark' : ''}" aria-hidden="true"><div class="marquee-track"><span>${run}</span><span>${run}</span></div></div>`;
}

/**
 * Wrap every word of the matching headings in masks, then trigger the rise.
 * Safe to call repeatedly: already-split headings are skipped.
 */
export function revealWords(root = document, selector = '[data-reveal]') {
  const nodes = root.querySelectorAll(selector);
  let index = 0;
  nodes.forEach(node => {
    if (node.dataset.split) return;
    node.dataset.split = '1';
    // Walk text nodes so inline markup such as <em> or <br> is preserved.
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    texts.forEach(text => {
      const parts = text.textContent.split(/(\s+)/);
      const frag = document.createDocumentFragment();
      parts.forEach(part => {
        if (!part) return;
        if (/^\s+$/.test(part)) { frag.append(document.createTextNode(' ')); return; }
        const line = document.createElement('span');
        line.className = 'reveal-line';
        const word = document.createElement('span');
        word.className = 'reveal-word';
        word.style.setProperty('--i', index++);
        word.textContent = part;
        line.append(word);
        frag.append(line);
      });
      text.replaceWith(frag);
    });
    node.setAttribute('aria-label', node.textContent.replace(/\s+/g, ' ').trim());
    if (reducedMotion()) node.classList.add('revealed');
    else requestAnimationFrame(() => requestAnimationFrame(() => node.classList.add('revealed')));
  });
}

/** Full-screen counter on the first visit of a session. Resolves when done. */
export function preloader() {
  let seen = false;
  try { seen = sessionStorage.getItem('sv-loaded') === '1'; sessionStorage.setItem('sv-loaded', '1'); } catch { /* ignore */ }
  if (seen || reducedMotion()) return Promise.resolve();
  const el = document.createElement('div');
  el.id = 'preloader';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<div class="digits">0</div><div class="label eyebrow">Savant · loading your campus</div>';
  document.body.append(el);
  const digits = el.querySelector('.digits');
  const start = performance.now();
  const duration = 1100;
  return new Promise(resolve => {
    const tick = now => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      digits.textContent = String(Math.round(eased * 100));
      if (t < 1) return requestAnimationFrame(tick);
      el.classList.add('done');
      setTimeout(() => { el.remove(); }, 950);
      resolve();
    };
    requestAnimationFrame(tick);
  });
}

/** Thin bar on the right edge showing how far the page is scrolled. */
export function scrollIndicator() {
  if (document.getElementById('scroll-indicator')) return;
  const bar = document.createElement('div');
  bar.id = 'scroll-indicator';
  bar.innerHTML = '<i></i>';
  document.body.append(bar);
  const fill = bar.firstElementChild;
  let queued = false;
  const update = () => {
    queued = false;
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.opacity = max > 40 ? '1' : '0';
    fill.style.transform = `scaleY(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
  };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener('resize', update);
  new ResizeObserver(update).observe(document.body);
  update();
}

/**
 * Soft glowing orbs drifting on the blue auth stage. They lean towards the
 * pointer, which gives first-time visitors something alive to play with.
 * Returns a stop() function.
 */
export function heroCanvas(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const colours = ['#c1ff00', '#8832f7', '#ffffff', '#00e0ff', '#0016ec'];
  const orbs = Array.from({ length: 7 }, (_, i) => ({
    x: Math.random(), y: Math.random(), r: 0.18 + Math.random() * 0.22,
    vx: (Math.random() - 0.5) * 0.0006, vy: (Math.random() - 0.5) * 0.0006,
    c: colours[i % colours.length], a: i === 2 ? 0.18 : 0.42
  }));
  const pointer = { x: 0.6, y: 0.45, active: false };
  let w = 0, h = 0, raf = 0, dpr = 1;
  const resize = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const onMove = event => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = (event.clientX - rect.left) / rect.width;
    pointer.y = (event.clientY - rect.top) / rect.height;
    pointer.active = true;
  };
  const draw = () => {
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (const o of orbs) {
      // Drift, gently attracted to the pointer, bouncing off the edges.
      o.vx += (pointer.x - o.x) * (pointer.active ? 0.00004 : 0.00001);
      o.vy += (pointer.y - o.y) * (pointer.active ? 0.00004 : 0.00001);
      o.vx *= 0.992; o.vy *= 0.992;
      o.x += o.vx; o.y += o.vy;
      if (o.x < -0.1 || o.x > 1.1) o.vx *= -1;
      if (o.y < -0.1 || o.y > 1.1) o.vy *= -1;
      const radius = o.r * Math.max(w, h);
      const g = ctx.createRadialGradient(o.x * w, o.y * h, 0, o.x * w, o.y * h, radius);
      g.addColorStop(0, `${o.c}${Math.round(o.a * 255).toString(16).padStart(2, '0')}`);
      g.addColorStop(1, `${o.c}00`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = 'source-over';
    raf = requestAnimationFrame(draw);
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  canvas.parentElement.addEventListener('pointermove', onMove);
  if (reducedMotion()) { draw(); cancelAnimationFrame(raf); }
  else raf = requestAnimationFrame(draw);
  return () => { cancelAnimationFrame(raf); ro.disconnect(); canvas.parentElement?.removeEventListener('pointermove', onMove); };
}
