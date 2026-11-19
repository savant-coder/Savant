/**
 * Photos: compression, upload, the drag-and-drop picker used in forms,
 * avatars and a full-screen viewer.
 *
 * Every photo is redrawn onto a canvas before upload. That shrinks it to at
 * most 1600 px, converts it to WebP (JPEG where WebP is unsupported) and drops
 * all metadata, including GPS location.
 */
import { esc, initials } from './dom.js';
import { icon } from './icons.js';
import { toast } from './ui.js';

export const MAX_PHOTOS = 5;
const MAX_INPUT_BYTES = 5 * 1024 * 1024;
const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_EDGE = 1600;

/** Resize + re-encode in the browser. Returns { blob, width, height }. */
export async function compress(file, maxEdge = MAX_EDGE) {
  if (!ACCEPT.includes(file.type)) throw new Error(`${file.name}: only JPG, PNG or WebP images are allowed.`);
  if (file.size > MAX_INPUT_BYTES) throw new Error(`${file.name} is larger than 5 MB.`);
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error(`${file.name} could not be read as an image.`); });
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
  bitmap.close && bitmap.close();
  const encode = (type, q) => new Promise(resolve => canvas.toBlob(resolve, type, q));
  let blob = await encode('image/webp', 0.82);
  if (!blob || blob.type !== 'image/webp') blob = await encode('image/jpeg', 0.85);
  if (blob.size > 1500000) blob = await encode(blob.type, 0.65);
  return { blob, width, height };
}

/** Compress and upload one file. Resolves to { id, url }. */
export async function upload(file, maxEdge) {
  const { blob, width, height } = await compress(file, maxEdge);
  const response = await fetch('/api/media', {
    method: 'POST', credentials: 'same-origin', body: blob,
    headers: { 'Content-Type': blob.type, 'X-Image-Width': String(width), 'X-Image-Height': String(height) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Upload failed. Please try again.');
  return data;
}

export const mediaId = url => String(url).split('/').pop();

/** Round avatar: photo when there is one, otherwise coloured initials. */
export function avatar(name, url, cls = '') {
  if (url) return `<span class="avatar ${cls}"><img src="${esc(url)}" alt="" loading="lazy" decoding="async"></span>`;
  const hue = [...String(name || '?')].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return `<span class="avatar ${cls}" style="--av:${hue}">${esc(initials(name))}</span>`;
}

/**
 * Drag-and-drop photo picker. Renders into `root`; returns an API:
 *   ids()     uploaded image ids in display order (first = cover)
 *   pending() true while an upload is still running
 */
export function photoPicker(root, { initial = [], max = MAX_PHOTOS, label = 'Photos', hint = 'The first photo becomes the cover.' } = {}) {
  let items = initial.map(url => ({ id: mediaId(url), url }));
  let uploading = 0;
  root.classList.add('photo-picker');

  const draw = () => {
    root.innerHTML = `<div class="label" style="margin-bottom:8px">${esc(label)} <span class="hint">${items.length}/${max} · ${esc(hint)}</span></div>
      <div class="photo-grid">
        ${items.map((it, i) => `<figure class="photo-thumb ${it.loading ? 'loading' : ''}" data-i="${i}" draggable="${it.loading ? 'false' : 'true'}">
          <img src="${esc(it.url)}" alt="Photo ${i + 1}">${i === 0 && !it.loading ? '<span class="badge cover-badge">Cover</span>' : ''}
          ${it.loading ? '<span class="spinner"></span>' : `<button type="button" class="photo-remove" data-remove="${i}" aria-label="Remove photo ${i + 1}">${icon('x', 'icon-sm')}</button>`}
        </figure>`).join('')}
        ${items.length < max ? `<label class="photo-drop" tabindex="0">
          <input type="file" accept="${ACCEPT.join(',')}" multiple hidden>
          ${icon('plus')}<span>Add photos</span><small>or drop them here</small></label>` : ''}
      </div>`;
  };

  async function addFiles(files) {
    const room = max - items.length;
    const list = [...files].slice(0, room);
    if (files.length > room) toast(`Only ${max} photos per post. Extra files were skipped.`, 'error');
    await Promise.all(list.map(async file => {
      const temp = { id: null, url: URL.createObjectURL(file), loading: true };
      items.push(temp); uploading += 1; draw();
      try {
        const { id, url } = await upload(file);
        URL.revokeObjectURL(temp.url);
        Object.assign(temp, { id, url, loading: false });
      } catch (error) {
        items = items.filter(x => x !== temp);
        toast(error.message, 'error');
      } finally { uploading -= 1; draw(); }
    }));
  }

  root.addEventListener('change', event => { if (event.target.type === 'file') addFiles(event.target.files); });
  root.addEventListener('click', event => {
    const remove = event.target.closest('[data-remove]');
    if (remove) { items.splice(Number(remove.dataset.remove), 1); draw(); }
  });
  root.addEventListener('keydown', event => {
    if (event.target.classList.contains('photo-drop') && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.target.querySelector('input').click(); }
  });
  // Drop files from the desktop, or drag thumbnails to reorder (drop onto another thumb).
  let dragFrom = null;
  root.addEventListener('dragstart', event => { const t = event.target.closest('.photo-thumb'); if (t) { dragFrom = Number(t.dataset.i); event.dataTransfer.effectAllowed = 'move'; } });
  root.addEventListener('dragover', event => { event.preventDefault(); root.classList.add('dragging'); });
  root.addEventListener('dragleave', event => { if (!root.contains(event.relatedTarget)) root.classList.remove('dragging'); });
  root.addEventListener('drop', event => {
    event.preventDefault();
    root.classList.remove('dragging');
    if (event.dataTransfer.files && event.dataTransfer.files.length) return addFiles(event.dataTransfer.files);
    const target = event.target.closest('.photo-thumb');
    if (dragFrom !== null && target) {
      const to = Number(target.dataset.i);
      const [moved] = items.splice(dragFrom, 1);
      items.splice(to, 0, moved);
      draw();
    }
    dragFrom = null;
  });
  draw();
  return { ids: () => items.filter(x => x.id).map(x => x.id), pending: () => uploading > 0 };
}

/** Full-screen viewer with arrow-key navigation. */
export function lightbox(urls, start = 0) {
  let i = start;
  const el = document.createElement('div');
  el.className = 'lightbox';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Photo viewer');
  const draw = () => {
    el.innerHTML = `<img src="${esc(urls[i])}" alt="Photo ${i + 1} of ${urls.length}">
      <button class="btn btn-icon lb-close" aria-label="Close">${icon('x')}</button>
      ${urls.length > 1 ? `<button class="btn btn-icon lb-prev" aria-label="Previous">${icon('arrowLeft')}</button>
      <button class="btn btn-icon lb-next" aria-label="Next">${icon('arrowRight')}</button>
      <span class="lb-count eyebrow">${i + 1} / ${urls.length}</span>` : ''}`;
  };
  const close = () => { document.removeEventListener('keydown', onKey, true); el.remove(); };
  const go = d => { i = (i + d + urls.length) % urls.length; draw(); };
  const onKey = e => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'ArrowRight') go(1);
    if (e.key === 'ArrowLeft') go(-1);
  };
  el.addEventListener('click', e => {
    if (e.target.closest('.lb-close') || e.target === el) return close();
    if (e.target.closest('.lb-prev')) go(-1);
    if (e.target.closest('.lb-next')) go(1);
  });
  document.addEventListener('keydown', onKey, true);
  draw();
  document.body.append(el);
  el.querySelector('.lb-close').focus();
}

/** Grid of photos inside a post or detail view; clicking one opens the viewer. */
export function gallery(urls) {
  if (!urls || !urls.length) return '';
  return `<div class="gallery g-${Math.min(urls.length, 5)}" data-gallery='${esc(JSON.stringify(urls))}'>
    ${urls.map((u, i) => `<button type="button" class="gallery-item" data-open-photo="${i}" aria-label="Open photo ${i + 1}"><img src="${esc(u)}" alt="" loading="lazy" decoding="async"></button>`).join('')}
  </div>`;
}

/** Delegate clicks on any gallery inside root to the viewer. */
export function bindGalleries(root) {
  root.addEventListener('click', event => {
    const btn = event.target.closest('[data-open-photo]');
    if (!btn) return;
    const urls = JSON.parse(btn.closest('[data-gallery]').dataset.gallery);
    lightbox(urls, Number(btn.dataset.openPhoto));
  });
}
