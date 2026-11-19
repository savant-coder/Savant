/**
 * Mount the decorative hero scene on a canvas: the three.js scene when WebGL
 * is available, otherwise the lightweight 2D glow. heroReady() resolves when
 * the first frame is on screen (the loader waits for it).
 */
import { heroCanvas } from './motion.js';
import { mountScene, webglAvailable } from './scene3d.js';

let lastReady = Promise.resolve();
export const heroReady = () => lastReady;

export function mountHero(canvas, options = {}) {
  let stopped = false;
  let stopFn = () => {};
  const fallback = () => { if (!stopped) stopFn = heroCanvas(canvas); };
  if (!webglAvailable()) {
    fallback();
    lastReady = Promise.resolve();
  } else {
    const mounting = mountScene(canvas, options)
      .then(scene => {
        if (stopped) { scene.stop(); return; }
        stopFn = scene.stop;
        return scene.ready;
      })
      .catch(error => { console.warn('3D scene unavailable, using 2D fallback:', error.message); fallback(); });
    // Never let a slow GPU hold the loader for long.
    lastReady = Promise.race([mounting, new Promise(r => setTimeout(r, 5000))]);
  }
  return () => { stopped = true; stopFn(); };
}
