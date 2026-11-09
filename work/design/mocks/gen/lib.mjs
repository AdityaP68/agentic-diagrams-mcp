// Shared primitives and themes for the diagram mocks (design research, not product code).
// Pure SVG strings; fonts are DejaVu Sans / DejaVu Sans Mono only. Text is measured with the product's own font reader.
import { measureText } from '../../../../src/render/font.ts';

export const SANS = 'DejaVu Sans';
export const MONO = 'DejaVu Sans Mono';
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const num = (n) => Math.round(n * 100) / 100;
export const mw = (s, size, mono = false, bold = false) => measureText(s, size, mono) * (bold ? 1.04 : 1);

// ---------- themes ----------
const roles = (o) => o;
export const THEMES = {
  board: {
    name: 'board', bg: '#ffffff', ink: '#1e1e1e', muted: '#495057', soft: '#868e96',
    body: 16, title: 28, small: 14, tiny: 14, member: 15, sw: 2, edgeW: 2, radius: 12, shadow: null,
    roles: roles({
      client: { fill: '#ffec99', stroke: '#1e1e1e' }, gateway: { fill: '#ffd8a8', stroke: '#1e1e1e' },
      service: { fill: '#a5d8ff', stroke: '#1e1e1e' }, broker: { fill: '#b2f2bb', stroke: '#1e1e1e' },
      store: { fill: '#e9ecef', stroke: '#1e1e1e' }, workflow: { fill: '#d0bfff', stroke: '#1e1e1e' },
      external: { fill: '#e9ecef', stroke: '#1e1e1e' }, plain: { fill: '#ffffff', stroke: '#1e1e1e' },
    }),
    accentWord: 'red', accent: '#e03131', accentInk: '#e03131', onAccent: '#ffffff',
    zone: { stroke: '#868e96', fill: 'none', dash: '10 8', label: '#495057', w: 2 },
    arrow: 'open', mono: false, cornerR: 0, labelBg: '#ffffff', hdr: 'tint', boldText: false,
  },
  studio: {
    name: 'studio', bg: '#f5f0e8', ink: '#2b2620', muted: '#6b6257', soft: '#9a9084',
    body: 16, title: 28, small: 14, tiny: 14, member: 15, sw: 1.5, edgeW: 3, radius: 10,
    shadow: { dy: 3, blur: 5, color: '#5a4630', op: 0.16 },
    roles: roles({
      client: { fill: '#f6ead3', stroke: '#a38b66' }, gateway: { fill: '#f4e0cc', stroke: '#b08968' },
      service: { fill: '#fffdf9', stroke: '#8c8070' }, broker: { fill: '#e5eedf', stroke: '#7d9275' },
      store: { fill: '#ece6dc', stroke: '#8c8070' }, workflow: { fill: '#ebe4f1', stroke: '#8d7aa3' },
      external: { fill: '#efebe4', stroke: '#9a9084' }, plain: { fill: '#fffdf9', stroke: '#8c8070' },
    }),
    accentWord: 'orange', accent: '#d9480f', accentInk: '#b53a08', onAccent: '#ffffff',
    zone: { stroke: '#c9bfb0', fill: '#efe8dc', dash: null, label: '#6b6257', w: 1.5 },
    arrow: 'filled', mono: false, cornerR: 14, labelBg: '#f5f0e8', hdr: 'tint', boldText: true,
  },
  blueprint: {
    name: 'blueprint', bg: '#0b1b33', ink: '#d6e4f5', muted: '#8fa8c8', soft: '#5f7ba0',
    body: 15, title: 26, small: 13, tiny: 13, member: 14, sw: 1.25, edgeW: 1.25, radius: 3, shadow: null,
    roles: roles({
      client: { fill: '#102746', stroke: '#6ea8e8' }, gateway: { fill: '#102746', stroke: '#6ea8e8' },
      service: { fill: '#102746', stroke: '#6ea8e8' }, broker: { fill: '#102746', stroke: '#6ea8e8' },
      store: { fill: '#0d2038', stroke: '#6ea8e8' }, workflow: { fill: '#102746', stroke: '#6ea8e8' },
      external: { fill: '#0b1b33', stroke: '#6ea8e8' }, plain: { fill: '#102746', stroke: '#6ea8e8' },
    }),
    accentWord: 'green', accent: '#2ee6a6', accentInk: '#2ee6a6', onAccent: '#04210f',
    zone: { stroke: '#3f628f', fill: 'none', dash: '3 5', label: '#8fa8c8', w: 1 },
    arrow: 'filled', mono: true, cornerR: 0, labelBg: '#0b1b33', hdr: 'line', boldText: false, grid: true, monoAll: true,
  },
};

// ---------- text ----------
// DejaVu Sans Bold is not bundled: "bold" is faked with a thin text stroke in the same colour (resvg draws it).
export function txt(th, x, y, s, o = {}) {
  const size = o.size ?? th.body, mono = o.mono ?? false, fill = o.fill ?? th.ink, anchor = o.anchor ?? 'middle';
  const bold = o.bold && th.boldText !== false;
  const stroke = o.bold ? ` stroke="${fill}" stroke-width="${num(size * (th.boldText ? 0.045 : 0.02))}" stroke-linejoin="round"` : '';
  return `<text x="${num(x)}" y="${num(y + size * 0.36)}" font-family="${mono ? MONO : SANS}" font-size="${size}" text-anchor="${anchor}" fill="${fill}"${o.op ? ` opacity="${o.op}"` : ''}${stroke}>${esc(s)}</text>`;
}
// lines: [{t,size?,mono?,fill?,bold?}] centred on cy with line height 1.35*size
export function lines(th, cx, cy, ls, anchor = 'middle', x0 = null) {
  const hs = ls.map((l) => (l.size ?? th.body) * 1.32);
  const total = hs.reduce((a, b) => a + b, 0);
  let y = cy - total / 2, out = '';
  ls.forEach((l, i) => { out += txt(th, anchor === 'middle' ? cx : x0, y + hs[i] / 2, l.t, { ...l, anchor }); y += hs[i]; });
  return out;
}
export const lineW = (th, l) => mw(l.t, l.size ?? th.body, l.mono, l.bold);

// ---------- shapes ----------
const filt = (th) => (th.shadow ? ' filter="url(#sh)"' : '');
export function defs(th) {
  let d = '';
  if (th.shadow) d += `<filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="${th.shadow.dy}" stdDeviation="${th.shadow.blur / 2}" flood-color="${th.shadow.color}" flood-opacity="${th.shadow.op}"/></filter>`;
  if (th.grid) d += `<pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#16335a" stroke-width="0.8"/></pattern>`;
  if (th.glow) d += `<filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter>`;
  return d ? `<defs>${d}</defs>` : '';
}
export function doc(th, w, h, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs(th)}<rect width="${w}" height="${h}" fill="${th.bg}"/>${th.grid ? `<rect width="${w}" height="${h}" fill="url(#grid)"/>` : ''}${body}</svg>\n`;
}
const sty = (th, r, extra = '') => `fill="${r.fill}" stroke="${r.stroke}" stroke-width="${th.sw}"${extra}`;

function scallop(x, y, w, h, bump = 7) {
  const seg = (x1, y1, x2, y2) => { const len = Math.hypot(x2 - x1, y2 - y1), n = Math.max(2, Math.round(len / 30)); let d = ''; for (let i = 1; i <= n; i++) { const px = x1 + ((x2 - x1) * i) / n, py = y1 + ((y2 - y1) * i) / n; d += `A ${num(len / n * 0.62)} ${num(len / n * 0.62)} 0 0 1 ${num(px)} ${num(py)} `; } return d; };
  const i = bump; const X1 = x + i, Y1 = y + i, X2 = x + w - i, Y2 = y + h - i;
  return `M ${X1} ${Y1} ${seg(X1, Y1, X2, Y1)}${seg(X2, Y1, X2, Y2)}${seg(X2, Y2, X1, Y2)}${seg(X1, Y2, X1, Y1)}Z`;
}

// node: {x,y,w,h, role, shape: box|cyl|queue|person|cloud|hub, lines:[...]}
export function node(th, n) {
  const r = th.roles[n.role ?? 'plain'], { x, y, w, h } = n; let s = '';
  const rad = th.radius, ry = Math.min(13, h * 0.15);
  const op = n.op ? ` opacity="${n.op}"` : '';
  switch (n.shape) {
    case 'cyl':
      s = `<g${filt(th)}${op}><path d="M${x} ${y + ry}A${w / 2} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${w / 2} ${ry} 0 0 1 ${x} ${y + h - ry}Z" ${sty(th, r)}/><path d="M${x} ${y + ry}A${w / 2} ${ry} 0 0 0 ${x + w} ${y + ry}" fill="none" stroke="${r.stroke}" stroke-width="${th.sw}"/></g>`;
      n.cy = y + h / 2 + ry / 2; break;
    case 'cloud':
      s = `<path d="${scallop(x, y, w, h)}" ${sty(th, r, ' stroke-linejoin="round"')}${op}/>`; break;
    case 'queue':
      s = `<g${filt(th)}${op}><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2 > rad * 2 ? rad : h / 2}" ${sty(th, r)}/>${[0.8, 0.86, 0.92].map((f) => `<line x1="${x + w * f}" y1="${y + h * 0.28}" x2="${x + w * f}" y2="${y + h * 0.72}" stroke="${r.stroke}" stroke-width="${th.sw * 0.8}"/>`).join('')}</g>`; break;
    case 'hub':
      s = `<g${filt(th)}${op}><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rad + 6}" ${sty(th, r)}/></g>`; break;
    case 'person': {
      const cx = x + w / 2, hy = y + 20;
      s = `<g${filt(th)}${op}><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rad}" ${sty(th, r)}/><circle cx="${cx}" cy="${hy}" r="8" fill="none" stroke="${r.stroke}" stroke-width="${th.sw}"/><path d="M${cx - 15} ${hy + 25}Q${cx - 15} ${hy + 11} ${cx} ${hy + 11}Q${cx + 15} ${hy + 11} ${cx + 15} ${hy + 25}" fill="none" stroke="${r.stroke}" stroke-width="${th.sw}"/></g>`;
      n.cy = y + h / 2 + 22; break; }
    default:
      s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rad}" ${sty(th, r, filt(th) + op)}/>`;
  }
  const cy = n.cy ?? y + h / 2;
  if (n.lines) s += lines(th, x + w / 2, cy - (n.shape === 'person' ? 0 : 0), n.lines.map((l) => ({ mono: th.monoAll, ...l })));
  return s;
}
// size a node from its text lines
export function fit(th, ls, padX = 26, padY = 20, minW = 0, minH = 0) {
  const w = Math.max(minW, Math.max(...ls.map((l) => lineW(th, { mono: th.monoAll, ...l }))) + padX * 2);
  const h = Math.max(minH, ls.reduce((a, l) => a + (l.size ?? th.body) * 1.32, 0) + padY * 2);
  return { w: Math.ceil(w / 2) * 2, h: Math.ceil(h / 2) * 2 };
}
export function zone(th, z) {
  const c = th.zone, r = Math.min(th.radius + 6, 22);
  let s = `<rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="${r}" fill="${z.fill ?? c.fill}" stroke="${c.stroke}" stroke-width="${c.w}"${c.dash ? ` stroke-dasharray="${c.dash}"` : ''}/>`;
  if (z.label) s += txt(th, z.x + 16, z.y + 22, z.label, { size: th.tiny + 1, anchor: 'start', fill: c.label, bold: th.name !== 'board', mono: false });
  return s;
}

// ---------- edges ----------
export function pathD(pts, R) {
  let d = `M${num(pts[0][0])} ${num(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = pts[i];
    if (i < pts.length - 1 && R > 0) {
      const [px, py] = pts[i - 1], [nx, ny] = pts[i + 1];
      const l1 = Math.hypot(x - px, y - py), l2 = Math.hypot(nx - x, ny - y), r = Math.min(R, l1 / 2, l2 / 2);
      const ax = x - ((x - px) / l1) * r, ay = y - ((y - py) / l1) * r, bx = x + ((nx - x) / l2) * r, by = y + ((ny - y) / l2) * r;
      d += `L${num(ax)} ${num(ay)}Q${num(x)} ${num(y)} ${num(bx)} ${num(by)}`;
    } else d += `L${num(x)} ${num(y)}`;
  }
  return d;
}
function head(th, tip, from, color, w, kind) {
  const dx = tip[0] - from[0], dy = tip[1] - from[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
  const len = kind === 'hollow' ? 14 : th.arrow === 'filled' ? 9 + w * 2 : 11 + w * 1.5, wd = len * 0.5;
  const bx = tip[0] - ux * len, by = tip[1] - uy * len, nx = -uy, ny = ux;
  const p1 = [bx + nx * wd, by + ny * wd], p2 = [bx - nx * wd, by - ny * wd];
  if (kind === 'diamond') { const m = [tip[0] - ux * len * 2, tip[1] - uy * len * 2]; return `<polygon points="${num(tip[0])},${num(tip[1])} ${num(bx + nx * wd)},${num(by + ny * wd)} ${num(m[0])},${num(m[1])} ${num(bx - nx * wd)},${num(by - ny * wd)}" fill="${color}" stroke="${color}" stroke-width="1"/>`; }
  if (kind === 'hollow') return `<polygon points="${num(tip[0])},${num(tip[1])} ${num(p1[0])},${num(p1[1])} ${num(p2[0])},${num(p2[1])}" fill="${th.bg}" stroke="${color}" stroke-width="${th.sw}" stroke-linejoin="round"/>`;
  if (kind === 'open' || (kind !== 'filled' && th.arrow === 'open'))
    return `<path d="M${num(p1[0])} ${num(p1[1])}L${num(tip[0])} ${num(tip[1])}L${num(p2[0])} ${num(p2[1])}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  return `<polygon points="${num(tip[0])},${num(tip[1])} ${num(p1[0])},${num(p1[1])} ${num(p2[0])},${num(p2[1])}" fill="${color}" stroke="${color}" stroke-width="1" stroke-linejoin="round"/>`;
}
// e: {pts, dash:'async'|'dot'|null, accent, w, end:'arrow'|'none'|'open'|'hollow'|'filled', start:'none'|'diamond'|'arrow', label:{t,at:[x,y],size}, color}
export function edge(th, e) {
  const color = e.color ?? (e.accent ? th.accent : th.muted), w = e.w ?? (e.accent ? th.edgeW + (th.name === 'studio' ? 0.5 : 0.75) : th.edgeW);
  const dash = e.dash === 'async' ? ` stroke-dasharray="${th.name === 'blueprint' ? '6 4' : w * 3.2} ${th.name === 'blueprint' ? '' : w * 2.4}"` : e.dash === 'dot' ? ` stroke-dasharray="${w * 0.1} ${w * 2.4}" stroke-linecap="round"` : '';
  const pts = e.pts.map((p) => [...p]);
  const endKind = e.end ?? 'arrow';
  const shorten = (a, b, by) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [b[0] - (dx / l) * by, b[1] - (dy / l) * by]; };
  const useFill = (k) => k === 'filled' || k === 'hollow' || k === 'diamond' || (k === 'arrow' && th.arrow === 'filled');
  const last = pts.length - 1; let endLen = 0, startLen = 0;
  const lenOf = (k) => (k === 'diamond' ? 2 * 14 * 0.6 : k === 'hollow' ? 14 : 9 + w * 2);
  const tip = [...pts[last]], tail = [...pts[0]];
  if (endKind !== 'none' && useFill(endKind)) { endLen = endKind === 'diamond' ? 20 : lenOf(endKind); pts[last] = shorten(pts[last - 1], pts[last], endLen * 0.9); }
  if (e.start && e.start !== 'none') { startLen = e.start === 'diamond' ? 20 : 9 + w * 2; pts[0] = shorten(pts[1], pts[0], -startLen * 0.9 * -1); const a = pts[1], b = tail; const dx = a[0] - b[0], dy = a[1] - b[1], l = Math.hypot(dx, dy) || 1; pts[0] = [b[0] + (dx / l) * startLen * 0.9, b[1] + (dy / l) * startLen * 0.9]; }
  let s = `<path d="${pathD(pts, e.cornerR ?? th.cornerR)}" fill="none" stroke="${color}" stroke-width="${w}"${dash} stroke-linejoin="round"${e.dash === 'dot' ? '' : ' stroke-linecap="butt"'}/>`;
  const nearTip = pts[last - 1];
  if (endKind !== 'none') s += head(th, tip, endLen ? nearTip : pts[last - 1], color, w, endKind === 'arrow' ? th.arrow : endKind);
  if (e.start === 'diamond') s += head(th, tail, [tail[0] + (pts[1][0] - tail[0]), tail[1] + (pts[1][1] - tail[1])], color, w, 'diamond');
  if (e.start === 'arrow') s += head(th, tail, pts[1], color, w, th.arrow);
  return s;
}
export function label(th, l, color) {
  const size = l.size ?? th.small, ls = Array.isArray(l.t) ? l.t : [l.t];
  const w = Math.max(...ls.map((t) => mw(t, size, l.mono, l.bold))) + 12, h = ls.length * size * 1.3 + 6;
  const [x, y] = l.at;
  const fg = color ?? th.ink;
  let s = '';
  if (l.bg !== false) s += `<rect x="${num(x - w / 2)}" y="${num(y - h / 2)}" width="${num(w)}" height="${num(h)}" rx="3" fill="${l.bgFill ?? th.labelBg}"${l.bgOp ? ` opacity="${l.bgOp}"` : ''}/>`;
  s += lines(th, x, y, ls.map((t) => ({ t, size, fill: l.fill ?? fg, mono: l.mono, bold: l.bold })));
  return s;
}
export function badge(th, x, y, n) {
  const r = 12.5;
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="${th.accent}"${th.shadow ? filt(th) : ''}/>${txt(th, x, y, String(n), { size: 14, fill: th.onAccent, bold: true })}`;
}
export function legend(th, x, y, s, size) { return txt(th, x, y, s, { size: size ?? th.small + 1, anchor: 'start', fill: th.muted }); }
export function title(th, s, x = 40, y = 52) { return txt(th, x, y, s, { size: th.title, anchor: 'start', bold: true }); }
// orthogonal route helpers
export const R_ = (n) => ({ l: [n.x, n.y + n.h / 2], r: [n.x + n.w, n.y + n.h / 2], t: [n.x + n.w / 2, n.y], b: [n.x + n.w / 2, n.y + n.h] });
