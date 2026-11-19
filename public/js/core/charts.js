/**
 * Lightweight SVG charts (no library): grouped bar chart and donut chart,
 * both with hover tooltips. Colours come from CSS variables so they follow
 * the light / dark theme automatically.
 */
import { esc, money, compactMoney } from './dom.js';

export const PALETTE = ['#1a2ffb', '#c1ff00', '#ff4c41', '#8832f7', '#19c2b0', '#ff8a3d', '#ffc93c', '#2b2e3a'];

/** Attach a floating tooltip to every element in `root` that has data-tip. */
export function bindTooltips(root) {
  let tip;
  root.addEventListener('pointermove', event => {
    const target = event.target.closest('[data-tip]');
    if (!target) { tip?.remove(); tip = null; return; }
    if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; document.body.append(tip); }
    tip.textContent = target.dataset.tip;
    tip.style.left = `${Math.min(window.innerWidth - tip.offsetWidth - 8, event.clientX + 12)}px`;
    tip.style.top = `${event.clientY - 36}px`;
  });
  root.addEventListener('pointerleave', () => { tip?.remove(); tip = null; });
}

/**
 * Grouped bars. series = [{ name, color, values: [] }], labels = ['Jan', ...]
 */
export function barChart({ labels, series, height = 220 }) {
  // No data: show a friendly empty state instead of a flat chart with repeated ₹0 ticks.
  if (!series.some(s => s.values.some(v => v > 0))) {
    return `<div class="empty" style="padding:44px 20px"><h3>No transactions yet</h3><p>Add income or expenses and your 6-month trend appears here.</p></div>`;
  }
  const width = 560;
  const pad = { top: 12, right: 8, bottom: 26, left: 48 };
  const max = Math.max(1, ...series.flatMap(s => s.values));
  const nice = niceMax(max);
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const group = innerW / labels.length;
  const barW = Math.min(22, (group * 0.7) / series.length);
  const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1].map(t => t * nice);
  const y = v => pad.top + innerH - (v / nice) * innerH;

  const grid = ticks.map(t => `<line class="grid-line" x1="${pad.left}" x2="${width - pad.right}" y1="${y(t)}" y2="${y(t)}"/>
    <text x="${pad.left - 8}" y="${y(t) + 4}" text-anchor="end">${compactMoney(t)}</text>`).join('');
  const bars = labels.map((label, i) => {
    const x0 = pad.left + i * group + (group - barW * series.length - 4 * (series.length - 1)) / 2;
    return series.map((s, j) => {
      const v = s.values[i] || 0;
      const h = Math.max(v ? 2 : 0, (v / nice) * innerH);
      return `<rect x="${x0 + j * (barW + 4)}" y="${pad.top + innerH - h}" width="${barW}" height="${h}" rx="4" fill="${s.color}" data-tip="${esc(`${label} · ${s.name}: ${money(v)}`)}">
        <animate attributeName="height" from="0" to="${h}" dur=".5s" fill="freeze"/><animate attributeName="y" from="${pad.top + innerH}" to="${pad.top + innerH - h}" dur=".5s" fill="freeze"/></rect>`;
    }).join('') + `<text x="${pad.left + i * group + group / 2}" y="${height - 6}" text-anchor="middle">${esc(label)}</text>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Bar chart">${grid}${bars}</svg>
    <div class="legend" style="margin-top:8px">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;
}

function niceMax(v) {
  if (v <= 5) return 5; // keeps every tick a distinct whole rupee value
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

/** Donut chart. items = [{ label, value }] */
export function donutChart(items, { size = 150, centerLabel = 'Total' } = {}) {
  const total = items.reduce((a, b) => a + b.value, 0);
  const r = 54, c = 2 * Math.PI * r;
  let offset = 0;
  const arcs = items.map((item, i) => {
    const len = total ? (item.value / total) * c : 0;
    const arc = `<circle r="${r}" cx="70" cy="70" fill="none" stroke="${PALETTE[i % PALETTE.length]}" stroke-width="18"
      stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-offset}" data-tip="${esc(`${item.label}: ${money(item.value)} (${Math.round(item.value / total * 100)}%)`)}"/>`;
    offset += len;
    return arc;
  }).join('');
  return `<div class="donut-wrap">
    <svg width="${size}" height="${size}" viewBox="0 0 140 140" style="transform:rotate(-90deg)" role="img" aria-label="Donut chart">
      <circle r="${r}" cx="70" cy="70" fill="none" stroke="var(--surface-3)" stroke-width="18"/>${arcs}
      <g style="transform:rotate(90deg);transform-origin:70px 70px"><text x="70" y="66" text-anchor="middle" style="font-size:10px;fill:var(--muted)">${esc(centerLabel)}</text>
      <text x="70" y="84" text-anchor="middle" style="font-size:15px;font-weight:700;fill:var(--text)">${compactMoney(total)}</text></g>
    </svg>
    <div class="donut-legend">${items.map((item, i) => `<div><i style="width:10px;height:10px;border-radius:3px;background:${PALETTE[i % PALETTE.length]}"></i>${esc(item.label)}<b>${money(item.value)}</b></div>`).join('')}</div>
  </div>`;
}

/** Circular progress ring used for profile completeness. */
export function ring(percent, size = 86) {
  const r = 36, c = 2 * Math.PI * r;
  return `<div class="ring" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 84 84">
    <circle r="${r}" cx="42" cy="42" fill="none" stroke="var(--surface-3)" stroke-width="8"/>
    <circle r="${r}" cx="42" cy="42" fill="none" stroke="var(--accent)" stroke-width="8" stroke-linecap="round" stroke-dasharray="${c * percent / 100} ${c}"/></svg><b style="font-size:${Math.round(size * 0.21)}px">${percent}%</b></div>`;
}
