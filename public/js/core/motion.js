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

/**
 * Loader in the spirit of studio sites: a black screen with giant percentage
 * digits that roll like an odometer. Progress follows real work (fonts, the
 * 3D engine, the session check, the first rendered frame) registered with
 * track(). When everything is in, the curtain lifts onto the page beneath.
 *
 *   const loader = startLoader();
 *   loader.track(somePromise);
 *   await loader.finish();
 */
export function startLoader() {
  const el = document.getElementById('preloader');
  if (!el) { document.documentElement.classList.add('is-ready'); return { track: p => p, finish: () => Promise.resolve() }; }
  const digitsEl = el.querySelector('.pl-digits');
  // Three odometer columns (hundreds, tens, ones). Each strip is 0-9 plus a
  // trailing 0 so a 9 -> 0 roll wraps seamlessly.
  const DIGITS = '01234567890'.split('');
  digitsEl.innerHTML = [0, 1, 2].map(i => `<span class="pl-col" data-col="${i}"><span class="pl-strip">${DIGITS.map(d => `<span>${d}</span>`).join('')}</span></span>`).join('');
  const cols = [...digitsEl.querySelectorAll('.pl-col')];
  const strips = cols.map(c => c.firstElementChild);
  const bar = el.querySelector('.pl-bar i');
  let total = 1, done = 0;       // one implicit task: the minimum display time
  let shown = 0;
  const started = performance.now();
  // Long enough for the odometer digits to visibly roll through the numbers.
  const MIN_MS = reducedMotion() ? 0 : 2600;

  // Continuous odometer: the ones column rolls smoothly with the value and the
  // higher columns only turn while the column below passes from 9 to 0.
  const place = (strip, pos) => { strip.style.transform = `translate3d(0, ${-(pos / DIGITS.length) * 100}%, 0)`; };
  const render = value => {
    const v = Math.max(0, Math.min(100, value));
    const ones = v % 10;
    const carry = ones > 9 ? ones - 9 : 0;
    const tens = (Math.floor(v / 10) % 10) + carry;
    const hundreds = v >= 99 ? Math.min(1, v - 99) : 0;
    cols[0].classList.toggle('hidden-col', v < 99.5);
    cols[1].classList.toggle('hidden-col', v < 9.5);
    place(strips[0], hundreds);
    place(strips[1], v >= 100 ? 0 : tens);
    place(strips[2], v >= 100 ? 0 : ones);
    bar.style.transform = `scaleX(${v / 100})`;
  };
  render(0);

  let resolveFinish;
  const finished = new Promise(r => { resolveFinish = r; });
  let finishing = false;
  let lastTick = performance.now();
  const tick = now => {
    const dt = Math.min(0.1, (now - lastTick) / 1000);
    lastTick = now;
    const elapsed = (now - started) / 1000;
    // Where the counter should be: real progress, but never ahead of a steady
    // time-based pace, and always drifting forward a little while waiting so it
    // never looks frozen. It only reaches 100 once everything has finished.
    const real = ((done + Math.min(1, (now - started) / Math.max(1, MIN_MS))) / (total + 1)) * 100;
    const pace = 100 * (1 - Math.exp(-elapsed / Math.max(0.6, MIN_MS / 1000 / 2.2)));
    const goal = finishing ? 100 : Math.min(95, Math.min(real, pace));
    // Velocity-limited approach: no sudden jumps, no dead stops.
    const gap = goal - shown;
    if (gap > 0) {
      const speed = Math.min(finishing ? 55 : 40, Math.max(finishing ? 28 : 6, gap * 2));
      shown = Math.min(goal, shown + speed * dt);
    } else if (!finishing) {
      // Still waiting on the server: keep creeping, slower the closer it gets to 95.
      shown += Math.max(0, 95 - shown) * 0.12 * dt;
    }
    render(shown);
    if (finishing && shown >= 100) {
      // At 100 the curtain goes quickly: no lingering on the final number.
      setTimeout(() => {
        document.documentElement.classList.add('is-ready');
        el.classList.add('done');
        setTimeout(() => el.remove(), 700);
        resolveFinish();
      }, 120);
      return;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  return {
    track(promise) {
      total += 1;
      Promise.resolve(promise).catch(() => {}).finally(() => { done += 1; });
      return promise;
    },
    finish() {
      // Wait for the minimum time, then let the counter reach 100.
      const wait = Math.max(0, MIN_MS - (performance.now() - started));
      setTimeout(() => { done = total; finishing = true; }, wait);
      return finished;
    }
  };
}

/**
 * Curtain transition between screens: a blue panel sweeps up over the page,
 * `swap()` renders the next screen underneath, then the panel continues off
 * the top. Used when logging in and out.
 */
export function pageTransition(swap) {
  if (reducedMotion()) { swap(); return Promise.resolve(); }
  const el = document.createElement('div');
  el.className = 'curtain';
  el.innerHTML = '<span class="eyebrow">Savant</span>';
  document.body.append(el);
  return new Promise(resolve => {
    requestAnimationFrame(() => el.classList.add('in'));
    setTimeout(async () => {
      await swap();
      el.classList.add('out');
      setTimeout(() => { el.remove(); resolve(); }, 750);
    }, 650);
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
