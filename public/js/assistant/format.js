/**
 * Safe "markdown-lite" for Savant AI replies. Everything is HTML-escaped first;
 * only a few constructs are then turned into markup: **bold**, *italic*,
 * `code`, bullet and numbered lists, paragraphs, and links to in-app routes
 * (#/...) or https URLs. Model output can never inject HTML or scripts.
 */
import { esc } from '../core/dom.js';

function inline(escaped) {
  return escaped
    .replace(/`([^`\n]{1,200})`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]{1,300})\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\n]{1,200})\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>')
    .replace(/\[([^\]\n]{1,120})\]\((#\/[\w\-/]{0,120}|https:\/\/[^\s()"'<>&]{1,300})\)/g, (m, label, href) => href.startsWith('#/')
      ? `<a href="${href}">${label}</a>`
      : `<a href="${href}" target="_blank" rel="noopener noreferrer nofollow">${label}</a>`);
}

export function formatMessage(text) {
  const lines = esc(String(text || '')).split('\n');
  const out = [];
  let list = null;
  let para = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`<${list.tag}>${list.items.map(i => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d{1,2}[.)]\s+(.*)$/.exec(line);
    const heading = /^\s*#{1,4}\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      flushPara();
      const tag = bullet ? 'ul' : 'ol';
      if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
      list.items.push((bullet || numbered)[1]);
    } else if (heading) {
      flushPara(); flushList();
      out.push(`<p><strong>${inline(heading[1])}</strong></p>`);
    } else if (!line.trim()) {
      flushPara(); flushList();
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara(); flushList();
  return out.join('');
}
