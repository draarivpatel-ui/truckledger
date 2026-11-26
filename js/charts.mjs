// Inline SVG charts as strings. No text is rotated (so getBBox in the browser audit measures what
// is drawn), labels are placed by a small collision-avoiding placer, and every chart carries a
// <title> and <desc> for screen readers and the tagged PDF.
import { fmtMoneyShort, fmtNum } from './numbers.mjs';

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// Conservative text box estimate (wider than real glyphs) so the placer keeps real text apart.
function textBox(x, y, str, size, anchor = 'start') {
  const w = Array.from(String(str)).length * size * 0.66 + 2;
  const h = size * 1.25;
  const left = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  return { x: left, y: y - size, w, h };
}
const hit = (a, b, pad = 2) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const inside = (a, area) => a.x >= area.x && a.y >= area.y && a.x + a.w <= area.x + area.w && a.y + a.h <= area.y + area.h;

function niceStep(span) {
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
}

// Kasavana-Smith matrix: x = menu mix share (%), y = contribution margin per item ($).
export function matrixChart({ points, popThreshold, avgCM, labels, id = 'matrix-svg' }) {
  const W = 640, H = 420;
  const P = { l: 62, r: 16, t: 40, b: 46 };
  const pw = W - P.l - P.r, ph = H - P.t - P.b;
  const parts = [];
  const boxes = [];
  const emitText = (x, y, str, cls, anchor = 'start', size = 13) => {
    boxes.push(textBox(x, y, str, size, anchor));
    parts.push(`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" class="${cls}" text-anchor="${anchor}">${esc(str)}</text>`);
  };
  parts.push(`<title>${esc(labels.title)}</title><desc>${esc(labels.desc)}</desc>`);
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" class="ch-bg"/>`);
  const usable = points.filter((p) => p.cls && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!usable.length || popThreshold === null || avgCM === null) {
    emitText(W / 2, H / 2, labels.empty, 'ch-empty', 'middle', 15);
    return `<svg id="${id}" class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t" xmlns="http://www.w3.org/2000/svg">${parts.join('').replace('<title>', `<title id="${id}-t">`)}</svg>`;
  }
  const xMax = Math.max(popThreshold * 2, ...usable.map((p) => p.x)) * 1.12;
  const yLo = Math.min(0, ...usable.map((p) => p.y), avgCM);
  const yHiRaw = Math.max(...usable.map((p) => p.y), avgCM, 0.01);
  const ySpan = yHiRaw - yLo || 1;
  const y0 = yLo - ySpan * 0.08;
  const y1 = yHiRaw + ySpan * 0.18;
  const sx = (v) => P.l + (v / xMax) * pw;
  const sy = (v) => P.t + ph - ((v - y0) / (y1 - y0)) * ph;
  const tx = sx(popThreshold), ty = sy(avgCM);
  // Quadrant shading
  parts.push(`<rect x="${tx.toFixed(1)}" y="${P.t}" width="${(P.l + pw - tx).toFixed(1)}" height="${(ty - P.t).toFixed(1)}" class="q-star"/>`);
  parts.push(`<rect x="${P.l}" y="${P.t}" width="${(tx - P.l).toFixed(1)}" height="${(ty - P.t).toFixed(1)}" class="q-puzzle"/>`);
  parts.push(`<rect x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" width="${(P.l + pw - tx).toFixed(1)}" height="${(P.t + ph - ty).toFixed(1)}" class="q-plow"/>`);
  parts.push(`<rect x="${P.l}" y="${ty.toFixed(1)}" width="${(tx - P.l).toFixed(1)}" height="${(P.t + ph - ty).toFixed(1)}" class="q-dog"/>`);
  parts.push(`<rect x="${P.l}" y="${P.t}" width="${pw}" height="${ph}" class="ch-frame"/>`);
  parts.push(`<line x1="${tx.toFixed(1)}" y1="${P.t}" x2="${tx.toFixed(1)}" y2="${P.t + ph}" class="ch-thr"/>`);
  parts.push(`<line x1="${P.l}" y1="${ty.toFixed(1)}" x2="${P.l + pw}" y2="${ty.toFixed(1)}" class="ch-thr"/>`);
  // Axis titles (horizontal) and end ticks
  emitText(P.l, 24, labels.y, 'ch-axis', 'start', 13);
  emitText(P.l + pw, H - 10, labels.x, 'ch-axis', 'end', 13);
  emitText(P.l - 6, P.t + 12, fmtMoneyShort(y1), 'ch-tick', 'end', 12);
  emitText(P.l - 6, P.t + ph, fmtMoneyShort(y0), 'ch-tick', 'end', 12);
  emitText(P.l, P.t + ph + 18, '0%', 'ch-tick', 'start', 12);
  // Quadrant names inside each corner
  emitText(P.l + pw - 8, P.t + 18, labels.star, 'ch-q', 'end', 13);
  emitText(P.l + 8, P.t + 18, labels.puzzle, 'ch-q', 'start', 13);
  emitText(P.l + pw - 8, P.t + ph - 8, labels.plowhorse, 'ch-q', 'end', 13);
  emitText(P.l + 8, P.t + ph - 8, labels.dog, 'ch-q', 'start', 13);
  const area = { x: P.l + 2, y: P.t + 2, w: pw - 4, h: ph - 4 };
  for (const p of usable) {
    const cx = sx(p.x), cy = sy(p.y);
    parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6" class="dot dot-${p.cls}"/>`);
  }
  const offsets = [[10, 5], [-10, 5, 'end'], [0, -11, 'middle'], [0, 21, 'middle'], [10, -8], [-10, -8, 'end'], [10, 18], [-10, 18, 'end'], [22, 5], [-22, 5, 'end'], [0, -26, 'middle'], [0, 36, 'middle'], [34, 5], [-34, 5, 'end'], [24, -20], [-24, -20, 'end'], [24, 30], [-24, 30, 'end']];
  for (const p of usable) {
    const cx = sx(p.x), cy = sy(p.y);
    const str = String(p.n);
    let placed = null;
    for (const [dx, dy, anchor = 'start'] of offsets) {
      const b = textBox(cx + dx, cy + dy, str, 13, anchor);
      if (inside(b, area) && !boxes.some((o) => hit(o, b))) { placed = [cx + dx, cy + dy, anchor]; break; }
    }
    if (!placed) {
      // Fall back to a free spot scanned along the plot, still never on top of other text.
      for (let yy = area.y + 16; yy < area.y + area.h && !placed; yy += 16) {
        for (let xx = area.x + 4; xx < area.x + area.w - 20 && !placed; xx += 14) {
          const b = textBox(xx, yy, str, 13);
          if (inside(b, area) && !boxes.some((o) => hit(o, b))) placed = [xx, yy, 'start'];
        }
      }
    }
    if (placed) emitText(placed[0], placed[1], str, 'ch-pt', placed[2], 13);
  }
  return `<svg id="${id}" class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t" xmlns="http://www.w3.org/2000/svg">${parts.join('').replace('<title>', `<title id="${id}-t">`)}</svg>`;
}

// Running cash after each shift (bar) with the shift's low point (tick), and the zero line.
export function cashChart({ shifts, start, labels, id = 'cash-svg' }) {
  const W = 640, H = 300;
  const P = { l: 86, r: 16, t: 36, b: 40 };
  const pw = W - P.l - P.r, ph = H - P.t - P.b;
  const parts = [`<title id="${id}-t">${esc(labels.title)}</title><desc>${esc(labels.desc)}</desc>`, `<rect x="0" y="0" width="${W}" height="${H}" class="ch-bg"/>`];
  if (!shifts.length) {
    parts.push(`<text x="${W / 2}" y="${H / 2}" class="ch-empty" text-anchor="middle">${esc(labels.empty)}</text>`);
    return `<svg id="${id}" class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
  }
  const vals = [start, ...shifts.flatMap((s) => [s.low, s.close]), 0];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi === lo) hi = lo + 1;
  const step = niceStep(hi - lo);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const sy = (v) => P.t + ph - ((v - lo) / (hi - lo)) * ph;
  const band = pw / shifts.length;
  parts.push(`<rect x="${P.l}" y="${P.t}" width="${pw}" height="${ph}" class="ch-frame"/>`);
  for (let v = lo, i = 0; v <= hi + step / 2 && i < 12; v += step, i += 1) {
    const y = sy(v);
    parts.push(`<line x1="${P.l}" y1="${y.toFixed(1)}" x2="${P.l + pw}" y2="${y.toFixed(1)}" class="ch-grid"/>`);
    parts.push(`<text x="${P.l - 6}" y="${(y + 4).toFixed(1)}" class="ch-tick" text-anchor="end">${esc(fmtMoneyShort(v))}</text>`);
  }
  const zy = sy(0);
  parts.push(`<line x1="${P.l}" y1="${zy.toFixed(1)}" x2="${P.l + pw}" y2="${zy.toFixed(1)}" class="ch-zero"/>`);
  shifts.forEach((s, i) => {
    const x = P.l + band * i + band * 0.2;
    const w = band * 0.6;
    const yc = sy(s.close);
    const top = Math.min(yc, zy), h = Math.max(1, Math.abs(yc - zy));
    parts.push(`<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" class="${s.close < 0 ? 'bar-neg' : 'bar-pos'}"/>`);
    const yl = sy(s.low);
    parts.push(`<line x1="${(x - 3).toFixed(1)}" y1="${yl.toFixed(1)}" x2="${(x + w + 3).toFixed(1)}" y2="${yl.toFixed(1)}" class="${s.low < 0 ? 'low-neg' : 'low-pos'}"/>`);
    parts.push(`<text x="${(x + w / 2).toFixed(1)}" y="${H - 18}" class="ch-tick" text-anchor="middle">${i + 1}</text>`);
  });
  parts.push(`<text x="${P.l}" y="22" class="ch-axis">${esc(labels.y)}</text>`);
  parts.push(`<text x="${P.l + pw}" y="${H - 2}" class="ch-axis" text-anchor="end">${esc(labels.x)}</text>`);
  return `<svg id="${id}" class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}

// Leftover pounds per perishable line: single batch versus two waves.
export function wasteChart({ lines, labels, id = 'waste-svg' }) {
  const W = 640;
  const rowH = 46;
  const P = { l: 40, r: 110, t: 40, b: 16 };
  const H = P.t + P.b + Math.max(1, lines.length) * rowH;
  const pw = W - P.l - P.r;
  const parts = [`<title id="${id}-t">${esc(labels.title)}</title><desc>${esc(labels.desc)}</desc>`, `<rect x="0" y="0" width="${W}" height="${H}" class="ch-bg"/>`];
  parts.push(`<text x="${P.l}" y="22" class="ch-axis">${esc(labels.x)}</text>`);
  if (!lines.length) {
    parts.push(`<text x="${W / 2}" y="${P.t + 26}" class="ch-empty" text-anchor="middle">${esc(labels.empty)}</text>`);
    return `<svg id="${id}" class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
  }
  const max = Math.max(0.001, ...lines.flatMap((l) => [l.single, l.two]));
  lines.forEach((l, i) => {
    const y = P.t + i * rowH;
    parts.push(`<text x="${P.l - 10}" y="${(y + 24).toFixed(1)}" class="ch-tick" text-anchor="end">${i + 1}</text>`);
    [['single', l.single, 'bar-single'], ['two', l.two, 'bar-two']].forEach(([, v, cls], j) => {
      const by = y + 4 + j * 19;
      const w = Math.max(1, (v / max) * pw);
      parts.push(`<rect x="${P.l}" y="${by.toFixed(1)}" width="${w.toFixed(1)}" height="15" class="${cls}"/>`);
      parts.push(`<text x="${(P.l + w + 6).toFixed(1)}" y="${(by + 12).toFixed(1)}" class="ch-val">${esc(`${fmtNum(v, 1)} lb`)}</text>`);
    });
  });
  return `<svg id="${id}" class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}
