// Hand-laid redesign of the "order platform" picture (ours-today, picture 6) in two looks.
// Usage: node work/review/fable-trial/redesign/gen.mjs
// Writes order-platform-<look>.svg and .png (2x) beside this file. DejaVu Sans only, no copied assets, no network.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../../..');
const req = createRequire(join(root, 'package.json'));

const LOOKS = {
  board: {
    page: '#ffffff', ink: '#1e1e1e', muted: '#495057', edge: '#495057', halo: '#ffffff',
    accent: '#e03131', accentText: '#c92a2a', badge: '#c92a2a',
    zoneFill: 'none', zoneStroke: '#868e96', zoneDash: '10 8', zoneR: 18,
    nodeStroke: '#1e1e1e', nodeW: 2, r: 12, edgeW: 2, accentW: 3, shadow: false,
    fills: { client: '#ffec99', gateway: '#ffd8a8', service: '#a5d8ff', workflow: '#d0bfff', broker: '#b2f2bb', store: '#e9ecef', external: '#f8f9fa' },
    strokes: {},
  },
  studio: {
    page: '#f5f0e8', ink: '#2b2620', muted: '#6b6257', edge: '#6b6257', halo: '#f5f0e8',
    accent: '#d9480f', accentText: '#b53a08', badge: '#b53a08',
    zoneFill: '#efe8dc', zoneStroke: '#c9bfb0', zoneDash: null, zoneR: 16,
    nodeStroke: '#8c8070', nodeW: 1.5, r: 10, edgeW: 2.5, accentW: 3.25, shadow: true,
    fills: { client: '#f6ead3', gateway: '#f4e0cc', service: '#fffdf9', workflow: '#ebe4f1', broker: '#e5eedf', store: '#ece6dc', external: '#efebe4' },
    strokes: { client: '#a38b66', gateway: '#a38b66', broker: '#7d9275', workflow: '#8d7aa3' },
  },
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function picture(t, look) {
  const o = [];
  const W = 1890, H = 890;
  const haloOn = look === 'studio' ? null : t.halo; // studio labels sit on zone tint: halo uses zone colour there
  const text = (x, y, s, { size = 14, fill = t.ink, anchor = 'middle', bold = false, halo = null } = {}) => {
    const base = `x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}"`;
    if (halo) o.push(`<text ${base} fill="${halo}" stroke="${halo}" stroke-width="6" stroke-linejoin="round">${esc(s)}</text>`);
    const b = bold ? ` stroke="${fill}" stroke-width="${(size * 0.045).toFixed(2)}"` : '';
    o.push(`<text ${base} fill="${fill}"${b}>${esc(s)}</text>`);
  };
  const sh = t.shadow ? ' filter="url(#sh)"' : '';
  const zone = (x, y, w, h, label) => {
    o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${t.zoneR}" fill="${t.zoneFill}" stroke="${t.zoneStroke}" stroke-width="1.5"${t.zoneDash ? ` stroke-dasharray="${t.zoneDash}"` : ''}/>`);
    text(x + 18, y + 27, label, { size: 15, fill: t.muted, anchor: 'start', bold: true });
  };
  const lines3 = (cx, y, h, title, tech, desc) => {
    const n = 1 + (tech ? 1 : 0) + (desc ? 1 : 0);
    let ty = y + h / 2 - (n - 1) * 10 + 6;
    text(cx, ty, title, { size: 16 });
    if (tech) text(cx, (ty += 20), tech, { size: 13, fill: t.muted });
    if (desc) text(cx, (ty += 19), desc, { size: 13, fill: t.muted });
  };
  const box = (x, y, w, h, role, title, tech, desc) => {
    const dash = role === 'external' ? ' stroke-dasharray="7 5"' : '';
    o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${t.r}" fill="${t.fills[role]}" stroke="${t.strokes[role] ?? t.nodeStroke}" stroke-width="${t.nodeW}"${dash}${sh}/>`);
    lines3(x + w / 2, y, h, title, tech, desc);
  };
  const cyl = (x, y, w, h, title, tech) => {
    const ry = 11, st = `fill="${t.fills.store}" stroke="${t.nodeStroke}" stroke-width="${t.nodeW}"`;
    o.push(`<path d="M${x},${y + ry} v${h - 2 * ry} a${w / 2},${ry} 0 0 0 ${w},0 v${-(h - 2 * ry)} a${w / 2},${ry} 0 0 0 ${-w},0 z" ${st}${sh}/>`);
    o.push(`<path d="M${x},${y + ry} a${w / 2},${ry} 0 0 0 ${w},0" fill="none" stroke="${t.nodeStroke}" stroke-width="${t.nodeW}"/>`);
    lines3(x + w / 2, y + ry, h - ry, title, tech);
  };
  // edge: orthogonal polyline with rounded corners; head: 'sync' filled triangle, 'async' open chevron
  const edge = (pts, { dashed = false, accent = false, head = 'sync' } = {}) => {
    const col = accent ? t.accent : t.edge, w = accent ? t.accentW : t.edgeW;
    const [ax, ay] = pts[pts.length - 2], [bx, by] = pts[pts.length - 1];
    const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
    const hl = 13, hw = 6;
    const end = head === 'sync' ? [bx - ux * (hl - 1), by - uy * (hl - 1)] : [bx - ux * 1.5, by - uy * 1.5];
    const p = pts.slice(0, -1).concat([end]);
    let d = `M${p[0][0]},${p[0][1]}`;
    for (let i = 1; i < p.length; i++) {
      if (i < p.length - 1) {
        const [px, py] = p[i - 1], [cx, cy] = p[i], [nx, ny] = p[i + 1];
        const r = 10, l1 = Math.hypot(cx - px, cy - py), l2 = Math.hypot(nx - cx, ny - cy);
        d += ` L${cx - ((cx - px) / l1) * r},${cy - ((cy - py) / l1) * r} Q${cx},${cy} ${cx + ((nx - cx) / l2) * r},${cy + ((ny - cy) / l2) * r}`;
      } else d += ` L${p[i][0]},${p[i][1]}`;
    }
    o.push(`<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}"${dashed ? ' stroke-dasharray="9 7"' : ''} stroke-linecap="round" stroke-linejoin="round"/>`);
    const l = [bx - ux * hl - uy * hw, by - uy * hl + ux * hw], r2 = [bx - ux * hl + uy * hw, by - uy * hl - ux * hw];
    if (head === 'sync') o.push(`<polygon points="${bx},${by} ${l} ${r2}" fill="${col}"/>`);
    else o.push(`<polyline points="${l} ${bx - ux * 1.5},${by - uy * 1.5} ${r2}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`);
  };
  const badge = (x, y, n) => {
    o.push(`<circle cx="${x}" cy="${y}" r="12.5" fill="${t.badge}" stroke="${t.page}" stroke-width="2"/>`);
    text(x, y + 5, String(n), { size: 14, fill: '#ffffff', bold: true });
  };
  const lab = (x, y, s, { accent = false, anchor = 'middle', on = 'zone' } = {}) =>
    text(x, y, s, { size: 13.5, fill: accent ? t.accentText : t.ink, anchor, halo: on === 'page' ? t.page : look === 'studio' ? t.zoneFill : haloOn });

  // defs + page
  if (t.shadow) o.push(`<defs><filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="3" stdDeviation="5" flood-color="#5a4630" flood-opacity="0.16"/></filter></defs>`);
  o.push(`<rect width="${W}" height="${H}" fill="${t.page}"/>`);

  // title block
  text(40, 52, 'Order platform: container view', { size: 28, anchor: 'start', bold: true });
  text(40, 82, 'An order takes two synchronous hops in, then travels as events through the broker. The payment charge is the only step that calls an outside company.', { size: 15, fill: t.muted, anchor: 'start' });

  // zones, in flow order left to right
  const ZY = 140, ZH = 610;
  zone(40, ZY, 220, ZH, 'Public zone');
  zone(370, ZY, 220, ZH, 'DMZ');
  zone(700, ZY, 840, ZH, 'Internal network');
  zone(1620, ZY, 230, ZH, 'External');

  // login: around the top, outside every zone
  edge([[150, 300], [150, 116], [1735, 116], [1735, 200]], { head: 'sync' });
  lab(930, 121, 'login (OpenID Connect)', { on: 'page' });

  // edges (drawn before nodes so ends tuck under outlines)
  edge([[240, 342], [390, 342]], { accent: true });
  edge([[570, 342], [740, 342]], { accent: true });
  edge([[840, 300], [840, 254]]);
  edge([[840, 384], [840, 470]]);
  edge([[840, 554], [840, 636]]);
  edge([[940, 322], [1070, 322]], { accent: true, dashed: true, head: 'async' });
  edge([[1070, 360], [940, 360]], { dashed: true, head: 'async' });
  edge([[1180, 226], [1330, 226]], { accent: true, dashed: true, head: 'async' });
  edge([[1330, 262], [1180, 262]], { accent: true, dashed: true, head: 'async' });
  edge([[1425, 284], [1425, 380]]);
  edge([[1180, 584], [1330, 584]], { dashed: true, head: 'async' });
  edge([[1330, 620], [1180, 620]], { accent: true, dashed: true, head: 'async' });
  edge([[1520, 600], [1645, 600]], { accent: true });

  // nodes
  box(60, 300, 180, 84, 'client', 'Web shop', '[React SPA]', 'storefront and checkout');
  box(390, 300, 180, 84, 'gateway', 'API gateway', 'routing, auth');
  box(740, 180, 200, 74, 'workflow', 'Workflow engine', '[BPMN]', 'order approval process');
  box(740, 300, 200, 84, 'service', 'Order service', '[Spring Boot]', 'owns orders');
  cyl(740, 470, 200, 84, 'Order DB', '[PostgreSQL]');
  cyl(740, 636, 200, 84, 'Reporting warehouse');
  box(1070, 180, 110, 540, 'broker', '', '', '');
  text(1125, 432, 'Event', { size: 16 });
  text(1125, 452, 'broker', { size: 16 });
  text(1125, 476, '[topics,', { size: 13, fill: t.muted });
  text(1125, 494, 'guaranteed', { size: 13, fill: t.muted });
  text(1125, 512, 'delivery]', { size: 13, fill: t.muted });
  box(1330, 200, 190, 84, 'service', 'Inventory service', '[Spring Boot]', 'reserves stock');
  cyl(1330, 380, 190, 84, 'Inventory DB', '[PostgreSQL]');
  box(1330, 558, 190, 84, 'service', 'Payment service', '[Spring Boot]', 'captures payment');
  box(1645, 200, 180, 84, 'external', 'Identity provider', '[OpenID Connect]');
  box(1645, 558, 180, 84, 'external', 'Payment provider');

  // edge labels and step badges
  badge(282, 342, 1); lab(315, 322, 'HTTPS', { accent: true, on: 'page' }); lab(315, 368, 'place order', { accent: true, on: 'page' });
  badge(612, 342, 2); lab(645, 322, 'REST', { accent: true, on: 'page' });
  lab(854, 282, 'start process (REST)', { anchor: 'start' });
  lab(854, 432, 'owns', { anchor: 'start' });
  lab(854, 600, 'nightly batch', { anchor: 'start' });
  badge(964, 322, 3); lab(1020, 306, 'order.created', { accent: true });
  lab(1005, 382, 'payment.* /'); lab(1005, 400, 'stock.failed');
  badge(1204, 226, 4); lab(1268, 210, 'order.created', { accent: true });
  badge(1306, 262, 5); lab(1256, 284, 'stock.reserved /', { accent: true }); lab(1256, 302, 'stock.failed', { accent: true });
  lab(1439, 337, 'owns', { anchor: 'start' });
  lab(1255, 568, 'stock.reserved');
  badge(1306, 620, 7); lab(1258, 642, 'payment.captured /', { accent: true }); lab(1258, 660, 'payment.failed', { accent: true });
  badge(1580, 600, 6); lab(1580, 576, 'charge', { accent: true, on: 'page' });

  // legend: generated from what is drawn (roles, line styles, step badges)
  const LY = 800;
  text(40, LY + 5, 'Legend', { size: 14, fill: t.muted, anchor: 'start', bold: true });
  let x = 120;
  for (const [role, name] of [['client', 'Client'], ['gateway', 'Gateway'], ['service', 'Service'], ['workflow', 'Workflow'], ['broker', 'Broker'], ['store', 'Data store (cylinder)'], ['external', 'Outside company (dashed outline)']]) {
    o.push(`<rect x="${x}" y="${LY - 9}" width="26" height="18" rx="5" fill="${t.fills[role]}" stroke="${t.strokes[role] ?? t.nodeStroke}" stroke-width="${t.nodeW}"${role === 'external' ? ' stroke-dasharray="5 4"' : ''}/>`);
    text(x + 34, LY + 5, name, { size: 14, anchor: 'start' });
    x += 34 + name.length * 7.5 + 34;
  }
  const L2 = LY + 40;
  edge([[120, L2], [190, L2]]); text(200, L2 + 5, 'synchronous call (waits for the answer)', { size: 14, anchor: 'start' });
  edge([[540, L2], [610, L2]], { dashed: true, head: 'async' }); text(620, L2 + 5, 'asynchronous event through the broker', { size: 14, anchor: 'start' });
  edge([[950, L2], [1020, L2]], { accent: true }); badge(975, L2, 1);
  text(1030, L2 + 5, 'place-order flow, steps 1 to 7 in order (accent colour, numbered)', { size: 14, anchor: 'start' });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="DejaVu Sans">\n${o.join('\n')}\n</svg>\n`;
}

await initWasm(readFileSync(req.resolve('@resvg/resvg-wasm/index_bg.wasm')));
const fonts = [readFileSync(join(root, 'assets/fonts/DejaVuSans.ttf'))];
for (const look of Object.keys(LOOKS)) {
  const svg = picture(LOOKS[look], look);
  writeFileSync(join(here, `order-platform-${look}.svg`), svg);
  const r = new Resvg(svg, { font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: 'DejaVu Sans' }, fitTo: { mode: 'zoom', value: 2 } });
  writeFileSync(join(here, `order-platform-${look}.png`), r.render().asPng());
  const p = new Resvg(svg, { font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: 'DejaVu Sans' }, fitTo: { mode: 'width', value: 1500 } });
  writeFileSync(join(here, `preview-${look}.png`), p.render().asPng());
}
