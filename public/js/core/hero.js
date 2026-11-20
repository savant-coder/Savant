/**
 * Controller for the site-wide 3D background (see scene3d.js). The canvas is
 * created once at start-up and lives behind every page; pages only say where
 * the cluster should sit. Without WebGL the background is simply left empty.
 */
import { createBackground, webglAvailable } from './scene3d.js';

let bg = null;
let pendingLayout = 'auth';
let readyPromise = Promise.resolve();

export function initBackground() {
  const canvas = document.getElementById('bg3d');
  if (!canvas || !webglAvailable()) { if (canvas) canvas.remove(); return readyPromise; }
  const mounting = createBackground(canvas)
    .then(instance => {
      bg = instance;
      window.__savantBackground = { stats: () => instance.stats() };
      bg.setLayout(pendingLayout);
      applySchemeColors();
      return bg.ready;
    })
    .catch(error => { console.warn('3D background unavailable:', error.message); canvas.remove(); });
  // Never let a slow GPU hold up the loader for long.
  readyPromise = Promise.race([mounting, new Promise(r => setTimeout(r, 3500))]);
  return readyPromise;
}

export const heroReady = () => readyPromise;

/** 'auth' | 'dashboard' | 'page' */
export function setBackground(layout) {
  pendingLayout = layout;
  document.documentElement.dataset.bg = layout;
  if (bg) bg.setLayout(layout);
}

/** Read the active colour scheme from CSS variables and pass it to the 3D scene. */
export function applySchemeColors() {
  if (!bg) return;
  const css = getComputedStyle(document.documentElement);
  const v = name => css.getPropertyValue(name).trim() || undefined;
  const dark = document.documentElement.dataset.theme === 'dark';
  bg.setColors({ accent: v('--blue') || '#1a2ffb', highlight: v('--lime') || '#c1ff00', ink: dark ? (v('--surface-3') || '#2b2e3a') : (v('--ink') || '#0b0b12'), light: dark ? (v('--text') || '#f0f1fa') : '#ffffff' });
}
export const setBackgroundTheme = () => applySchemeColors();
