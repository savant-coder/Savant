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
      bg.setLayout(pendingLayout);
      bg.setTheme(document.documentElement.dataset.theme === 'dark');
      return bg.ready;
    })
    .catch(error => { console.warn('3D background unavailable:', error.message); canvas.remove(); });
  // Never let a slow GPU hold up the loader for long.
  readyPromise = Promise.race([mounting, new Promise(r => setTimeout(r, 6000))]);
  return readyPromise;
}

export const heroReady = () => readyPromise;

/** 'auth' | 'dashboard' | 'page' */
export function setBackground(layout) {
  pendingLayout = layout;
  document.documentElement.dataset.bg = layout;
  if (bg) bg.setLayout(layout);
}

export function setBackgroundTheme(dark) { if (bg) bg.setTheme(dark); }
