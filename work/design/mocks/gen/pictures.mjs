// The seven pictures. Each takes a theme and returns { w, h, body }. All coordinates are computed here.
import { txt, lines, lineW, mw, node, fit, zone, edge, label, badge, legend, title, R_, num, esc, doc } from './lib.mjs';

const P = (a, b) => [a, b];
const ctr = (n) => [n.x + n.w / 2, n.y + n.h / 2];

// ===================== 1. import graph of src/render =====================
export function importGraph(th) {
  const mono = th.mono, fs = th.body - 1;
  const spec = [
    ['custom', 'custom.ts', 0, 0, 'client'], ['worker', 'worker.ts', 0, 1, 'client'],
    ['index', 'index.ts', 1, 2, 'client'], ['pool', 'pool.ts', 2, 3, 'service'], ['jobs', 'jobs.ts', 3, 4, 'service'],
    ['style', 'style.ts', 3, 5, 'store'], ['cindex', 'custom/index.ts', 4, 6, 'gateway'], ['dot', 'dot.ts', 4, 7, 'gateway'],
    ['elk', 'elk.ts', 4, 8, 'gateway'], ['pack', 'pack.ts', 5, 9, 'store'], ['svg', 'svg.ts', 5, 10, 'store'],
    ['theme', 'theme.ts', 5, 11, 'store'], ['model', 'model.ts', 6, 12, 'store'], ['labels', 'labels.ts', 7, 13, 'store'], ['font', 'font.ts', 8, 14, 'store'],
  ];
  const ext = [['elkjs', 'elkjs', 8], ['viz', '@viz-js/viz', 4], ['resvg', '@resvg/resvg-wasm', 5]];
  const E0 = [
    ['custom', 'index'], ['custom', 'cindex'], ['custom', 'pool'], ['worker', 'jobs', 'dyn'],
    ['index', 'font'], ['index', 'jobs'], ['index', 'model'], ['index', 'pool', 1], ['index', 'style'], ['index', 'theme'],
    ['pool', 'style'], ['pool', 'jobs', 2],
    ['jobs', 'cindex'], ['jobs', 'dot'], ['jobs', 'elk', 3], ['jobs', 'pack'], ['jobs', 'model'], ['jobs', 'viz'], ['jobs', 'resvg'],
    ['dot', 'font'], ['dot', 'labels'], ['dot', 'model'],
    ['elk', 'font'], ['elk', 'labels'], ['elk', 'model', 4], ['elk', 'pack'], ['elk', 'svg'], ['elk', 'theme'], ['elk', 'elkjs'],
    ['labels', 'font'], ['model', 'labels'], ['pack', 'model'], ['style', 'theme'],
  ];
  const rowH = 54, top = 140, nh = 38;
  const N = {}; const colW = [];
  for (const [id, lb, c, r, role] of spec) { const l = { t: lb, size: fs, mono }; const f = fit(th, [l], 18, 8, 0, nh); N[id] = { id, c, r, role, w: f.w, h: nh, lines: [l], shape: 'box' }; colW[c] = Math.max(colW[c] ?? 0, f.w); }
  const cnt = {}; for (const e of E0) cnt[e[0]] = (cnt[e[0]] ?? 0) + 1;
  const colCnt = []; for (const [id, , c] of spec) colCnt[c] = (colCnt[c] ?? 0) + (cnt[id] ?? 0);
  const gapOf = (c) => Math.max(44, 34 + 8 * (colCnt[c] ?? 0));
  const colX = []; let x = 40;
  for (let c = 0; c <= 8; c++) { colX[c] = x; x += colW[c] + gapOf(c); }
  const extW = Math.max(...ext.map(([, t]) => mw(t, fs, mono))) + 44; const extX = x + 12;
  for (const n of Object.values(N)) { n.x = colX[n.c] + (colW[n.c] - n.w) / 2; n.y = top + n.r * rowH; }
  for (const [id, lb, r] of ext) { const l = { t: lb, size: fs, mono }; N[id] = { id, role: 'external', shape: 'cloud', x: extX, y: top + r * rowH - 4, w: extW, h: nh + 8, lines: [l], ext: true }; }
  const W = extX + extW + 50, H = top + 15 * rowH + 100;
  const perCol = {}; let body = '';
  // order channels within a gap by target row so lines nest
  const out = E0.map((e) => ({ s: N[e[0]], t: N[e[1]], k: e[2] })).filter((e) => e.s.c !== undefined);
  const slot = new Map(); const byCol = {};
  out.forEach((e, i) => { (byCol[e.s.c] ??= []).push(i); });
  for (const c of Object.keys(byCol)) { const ids = byCol[c].sort((a, b) => (out[b].t.y - out[b].s.y) - (out[a].t.y - out[a].s.y)); ids.forEach((id, k) => slot.set(id, k)); }
  const edgesSvg = [], accSvg = [], badges = [];
  out.forEach((e, i) => {
    const s = e.s, t = e.t, sy = s.y + s.h / 2, ty = t.y + t.h / 2, sr = s.x + s.w, tl = t.x;
    const n = byCol[s.c].length; const cx = colX[s.c] + colW[s.c] + 16 + slot.get(i) * 8;
    const pts = Math.abs(sy - ty) < 1 ? [[sr, sy], [tl, ty]] : [[sr, sy], [cx, sy], [cx, ty], [tl, ty]];
    const acc = typeof e.k === 'number';
    const eg = edge(th, { pts, accent: acc, dash: e.k === 'dyn' ? 'async' : null, w: acc ? th.edgeW + 0.75 : th.edgeW * 0.7, color: acc ? th.accent : th.soft, cornerR: 6 });
    (acc ? accSvg : edgesSvg).push(eg);
    if (acc) badges.push(badge(th, num(cx), num((sy + ty) / 2), e.k));
  });
  const grp = { x: extX - 20, y: top - 26, w: extW + 40, h: 15 * rowH + 4 };
  const outerZ = { x: extX - 18, y: top + 3 * rowH - 6 + 0, w: extW + 36, h: 6 * rowH - 4, label: 'npm packages' };
  body += title(th, 'Render modules: who imports whom');
  body += zone(th, { x: 22, y: top - 44, w: extX - 52, h: 15 * rowH + 24, label: 'src/render' });
  body += zone(th, { x: extX - 20, y: top + 3 * rowH - 22, w: extW + 40, h: 3 * rowH + 8, label: 'npm packages' }) + zone(th, { x: extX - 20, y: top + 8 * rowH - 22, w: extW + 40, h: rowH + 10, label: '' });
  body += edgesSvg.join('') + accSvg.join('');
  for (const n of Object.values(N)) body += node(th, n);
  body += badges.join('');
  body += txt(th, extX - 4, top + 3 * rowH - 6 - 6 + 4, '', {});
  body += legend(th, 40, H - 44, (th.name === 'blueprint' ? 'Dashed = loaded lazily (dynamic import); cloud outline = npm package outside src/render.' : th.name === 'studio' ? 'Tint = role (cream entry point, white runtime, peach engine adapters, stone shared helpers); dashed = loaded lazily.' : 'Colour = role (yellow entry point, blue runtime, orange engine adapters, grey shared helpers); dashed = loaded lazily.'));
  body += legend(th, 40, H - 20, `${th.accentWord[0].toUpperCase() + th.accentWord.slice(1)} numbers = path of one render job. Imports of ir/schema, sandbox, errors and node: built-ins are left out.`);
  return { w: Math.max(W, 1300), h: H, body };
}

// ===================== 2. class diagram: Graph IR types =====================
export function classDiagram(th) {
  const mono = th.mono, fs = th.member, rowH = fs + 12, hdrH = 54, pad = 16;
  const types = {
    Graph: { st: 'zod strictObject', role: 'service', m: [['version', '1'], ['directed', 'boolean'], ['nodes', 'Node[]'], ['edges', 'Edge[]'], ['groups', 'Group[]'], ['meta', 'Attrs'], ['provenance?', 'Provenance']] },
    Group: { st: 'zod strictObject', role: 'broker', m: [['id', 'Id'], ['label?', 'Label'], ['parent?', 'Id'], ['attrs', 'Attrs']] },
    Node: { st: 'zod strictObject', role: 'broker', m: [['id', 'Id'], ['label?', 'Label'], ['kind?', 'string'], ['group?', 'Id'], ['attrs', 'Attrs'], ['unresolved?', 'boolean', 1], ['reason?', 'string', 1]] },
    Edge: { st: 'zod strictObject', role: 'broker', m: [['id?', 'Id'], ['source', 'Id'], ['target', 'Id'], ['kind?', 'string'], ['label?', 'Label'], ['attrs', 'Attrs'], ['unresolved?', 'boolean', 1], ['reason?', 'string', 1]] },
    Provenance: { st: 'zod strictObject', role: 'store', m: [['analyzer?', 'string'], ['version?', 'string'], ['notes?', 'string']] },
    Attrs: { st: 'record', role: 'store', m: [['[name: string]', 'string | number | boolean | null']] },
  };
  const rowW = (m) => mw(`${m[0]}: ${m[1]}`, fs, mono) + 8;
  for (const [k, c] of Object.entries(types)) {
    c.w = Math.ceil(Math.max(mw(k, th.body + 2, false, true) + 40, mw('«' + c.st + '»', th.small) + 40, ...c.m.map((m) => rowW(m) + pad * 2)) / 2) * 2;
    c.h = hdrH + c.m.length * rowH + 12;
  }
  const gapX = 96; const y2 = 104 + (hdrH + 7 * rowH + 12) + 110, left = 50;
  const order = ['Provenance', 'Group', 'Node', 'Edge'];
  let x = left; types.Provenance.x = x; x += types.Provenance.w + 130; types.Group.x = x; x += types.Group.w + gapX; types.Node.x = x; x += types.Node.w + 100; types.Edge.x = x;
  for (const k of order) types[k].y = y2;
  const rowRight = types.Edge.x + types.Edge.w;
  const G = types.Graph; G.x = Math.round((types.Group.x + types.Group.w + types.Node.x) / 2 - G.w / 2); G.y = 104;
  const A = types.Attrs; A.w = rowRight - types.Group.x; A.x = types.Group.x; A.y = y2 + Math.max(types.Node.h, types.Edge.h) + 90; A.h = hdrH + rowH + 12;
  const W = rowRight + 150, H = A.y + A.h + 100;
  let body = title(th, 'Graph IR: the types behind every picture');
  const cls = (name) => {
    const c = types[name], r = th.roles[c.role]; let s = '';
    s += `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="${th.radius}" fill="${th.name === 'blueprint' ? r.fill : th.name === 'board' ? '#ffffff' : th.roles.plain.fill}" stroke="${r.stroke}" stroke-width="${th.sw}"${th.shadow ? ' filter="url(#sh)"' : ''}/>`;
    const hf = th.name === 'studio' ? '#efe6d6' : r.fill;
    s += `<path d="M${c.x} ${c.y + hdrH}V${c.y + th.radius}Q${c.x} ${c.y} ${c.x + th.radius} ${c.y}H${c.x + c.w - th.radius}Q${c.x + c.w} ${c.y} ${c.x + c.w} ${c.y + th.radius}V${c.y + hdrH}Z" fill="${hf}" stroke="none"/>`;
    s += `<line x1="${c.x}" y1="${c.y + hdrH}" x2="${c.x + c.w}" y2="${c.y + hdrH}" stroke="${r.stroke}" stroke-width="${th.sw}"/>`;
    s += `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="${th.radius}" fill="none" stroke="${r.stroke}" stroke-width="${th.sw}"/>`;
    s += txt(th, c.x + c.w / 2, c.y + 19, name, { size: th.body + 2, bold: true });
    s += txt(th, c.x + c.w / 2, c.y + 40, '«' + c.st + '»', { size: th.small - 1, fill: th.muted });
    c.m.forEach((m, i) => {
      const cy = c.y + hdrH + 6 + i * rowH + rowH / 2, hot = m[2];
      const fcol = hot ? th.accentInk : th.ink;
      const nameT = m[0], typeT = m[1];
      s += txt(th, c.x + pad, cy, nameT, { size: fs, mono, anchor: 'start', fill: fcol });
      s += txt(th, c.x + pad + mw(nameT, fs, mono), cy, ': ' + typeT, { size: fs, mono, anchor: 'start', fill: hot ? th.accentInk : th.muted });
    });
    return s;
  };
  const E = [];
  const lbls = [];
  // composition from Graph to the four parts: stagger channels
  const gb = G.y + G.h, chan = [gb + 28, gb + 46, gb + 46, gb + 28];
  const starts = [G.x + 28, G.x + G.w * 0.38, G.x + G.w * 0.62, G.x + G.w - 28];
  const mult = ['0..1', '0..20,000', '0..50,000', '0..200,000'];
  const names = ['provenance', 'groups', 'nodes', 'edges'];
  order.forEach((k, i) => {
    const t = types[k], tx = t.x + t.w / 2 + (k === 'Group' ? 20 : k === 'Node' ? -20 : 0);
    E.push(edge(th, { pts: [[starts[i], gb], [starts[i], chan[i]], [tx, chan[i]], [tx, t.y]], start: 'diamond', end: 'none', w: th.edgeW * 0.85, cornerR: 8 }));
    lbls.push(label(th, { t: `${names[i]} ${mult[i]}`, at: [tx + (i < 2 ? -0 : 0), t.y - 16], size: th.small - 1, mono: false }, th.muted));
  });
  // Edge <-> Node references, Node -> Group
  const nd = types.Node, ed = types.Edge, gr = types.Group;
  const ya = nd.y + hdrH + 30, yb = ya + 36;
  E.push(edge(th, { pts: [[ed.x, ya], [nd.x + nd.w, ya]], end: 'open', w: th.edgeW * 0.85 }));
  E.push(edge(th, { pts: [[ed.x, yb], [nd.x + nd.w, yb]], end: 'open', w: th.edgeW * 0.85 }));
  lbls.push(label(th, { t: 'source 1', at: [(ed.x + nd.x + nd.w) / 2, ya - 14], size: th.small - 1 }, th.muted));
  lbls.push(label(th, { t: 'target 1', at: [(ed.x + nd.x + nd.w) / 2, yb + 14], size: th.small - 1 }, th.muted));
  const yg = nd.y + hdrH + 6 + 3 * rowH + rowH / 2;
  E.push(edge(th, { pts: [[nd.x, yg], [gr.x + gr.w, yg]], end: 'open', w: th.edgeW * 0.85 }));
  lbls.push(label(th, { t: 'group 0..1', at: [(nd.x + gr.x + gr.w) / 2, yg - 14], size: th.small - 1 }, th.muted));
  // Group.parent self loop on the left
  const yp = gr.y + hdrH + 6 + 2 * rowH + rowH / 2;
  E.push(edge(th, { pts: [[gr.x, yp - 12], [gr.x - 44, yp - 12], [gr.x - 44, yp + 24], [gr.x, yp + 24]], end: 'open', w: th.edgeW * 0.85, cornerR: 8 }));
  lbls.push(label(th, { t: ['parent', '0..1'], at: [gr.x - 44, yp - 38], size: th.small - 1 }, th.muted));
  // Attrs references
  for (const k of ['Group', 'Node', 'Edge']) { const t = types[k]; const ax = t.x + t.w / 2; E.push(edge(th, { pts: [[ax, t.y + t.h], [ax, A.y]], end: 'open', dash: 'async', w: th.edgeW * 0.85 })); lbls.push(label(th, { t: 'attrs', at: [ax, (t.y + t.h + A.y) / 2 + (k === 'Group' ? 0 : 0)], size: th.small - 1 }, th.muted)); }
  // Graph.meta -> Attrs, around the right side
  const mx = rowRight + 70; const gm = G.y + hdrH + 6 + 5 * rowH + rowH / 2;
  E.push(edge(th, { pts: [[G.x + G.w, gm], [mx, gm], [mx, A.y + A.h / 2], [A.x + A.w, A.y + A.h / 2]], end: 'open', dash: 'async', w: th.edgeW * 0.85, cornerR: 10 }));
  lbls.push(label(th, { t: 'meta', at: [mx, (gm + A.y) / 2], size: th.small - 1 }, th.muted));
  body += E.join('') + ['Graph', 'Provenance', 'Group', 'Node', 'Edge', 'Attrs'].map(cls).join('') + lbls.join('');
  body += legend(th, 40, H - 52, 'Diamond = owns the list (counts are the hard schema caps); open arrow = refers by id; dashed = flat scalar map; ? = optional.');
  body += legend(th, 40, H - 26, `${th.accentWord[0].toUpperCase() + th.accentWord.slice(1)} fields = how anything the analyzer could not resolve stays visible in the picture.`);
  return { w: Math.max(W, 1280), h: H + 24, body };
}

// ===================== 3. architecture container view =====================
export function architecture(th) {
  const mono = th.mono;
  const bw = th.monoAll ? 206 : 176, bh = 86, pitch = bw + 68, x0 = 330, y1 = 180;
  const mk = (id, l1, l2, role, shape = 'box', x, y, w = bw, h = bh) => ({ id, role, shape, x, y, w, h, lines: [{ t: l1, bold: true }, { t: l2, size: th.small, mono: false, fill: th.muted }] });
  const N = {
    agent: mk('agent', 'Agent', 'MCP client', 'client', 'person', 44, y1 - 14, 160, bh + 28),
    server: mk('server', 'MCP server', 'stdio, zod-checked', 'gateway', 'box', x0, y1),
    an: mk('an', 'Analyzers', 'read-only, names only', 'service', 'box', x0 + pitch, y1),
    ir: mk('ir', 'Graph IR', 'the only contract', 'workflow', 'box', x0 + pitch * 2, y1),
    rn: mk('rn', 'Renderers', 'DOT, ELK, SVG kits', 'service', 'box', x0 + pitch * 3, y1),
    en: mk('en', 'Engines', 'Graphviz, ELK, resvg', 'broker', 'box', x0 + pitch * 4, y1),
  };
  const sbX = N.an.x, sbW = N.rn.x + bw - sbX;
  N.sb = { id: 'sb', role: 'gateway', shape: 'box', x: sbX, y: 456, w: sbW, h: 76, lines: [{ t: 'Sandbox', bold: true }, { t: 'allowed roots, symlink and traversal checks, secrets skipped', size: th.small, fill: th.muted }] };
  N.repo = { id: 'repo', role: 'store', shape: 'cyl', x: 44, y: 440, w: 160, h: 108, lines: [{ t: 'Analyzed repo', bold: true }, { t: 'hostile input', size: th.small, fill: th.muted }] };
  const outX = N.en.x + bw + 120;
  N.out = { id: 'out', role: 'store', shape: 'cyl', x: outX + 24, y: 440, w: 168, h: 108, lines: [{ t: 'Output folder', bold: true }, { t: '.svg .png .dot .json', size: th.small, fill: th.muted, mono }] };
  const W = outX + 24 + 168 + 40, H = 690;
  let body = title(th, 'diagram-mcp: container view');
  body += zone(th, { x: 22, y: 96, w: 224, h: 540, label: 'Untrusted: caller and code' });
  body += zone(th, { x: 288, y: 96, w: N.en.x + bw + 30 - 288, h: 540, label: 'diagram-mcp process: local, zero network' });
  body += zone(th, { x: outX, y: 96, w: 216, h: 540, label: 'Only writable place' });
  const A = R_(N.agent), S = R_(N.server), An = R_(N.an), Ir = R_(N.ir), Rn = R_(N.rn), En = R_(N.en), Sb = R_(N.sb), Rp = R_(N.repo), Ou = R_(N.out);
  const yc = y1 + bh / 2;
  const main = (a, b, n, t) => ({ a, b, n, t });
  const es = [], bs = [], ls = [];
  const flow = [[A.r, S.l, 1, 'stdio'], [S.r, An.l, 2, 'analyze'], [An.r, Ir.l, 3, 'emit'], [Ir.r, Rn.l, 4, 'render'], [Rn.r, En.l, 5, 'layout']];
  for (const [p, q, n, t] of flow) {
    const py = n === 1 ? N.agent.y + N.agent.h / 2 : yc;
    es.push(edge(th, { pts: [[p[0], py], [q[0], yc]].length === 2 && py === yc ? [[p[0], yc], [q[0], yc]] : [[p[0], py], [p[0] + 40, py], [p[0] + 40, yc], [q[0], yc]], accent: true }));
    const mx = (p[0] + q[0]) / 2 + (n === 1 ? 6 : 0);
    bs.push(badge(th, mx, yc - 20, n)); ls.push(label(th, { t, at: [mx, yc + 22], size: th.small - 1, bg: true }, th.muted));
  }
  // 7 return: server top -> agent top
  es.push(edge(th, { pts: [[N.server.x + bw / 2, y1], [N.server.x + bw / 2, 150], [N.agent.x + 80, 150], [N.agent.x + 80, N.agent.y]], accent: true, dash: 'dot', cornerR: 12 }));
  bs.push(badge(th, N.server.x - 60, 150, 7)); ls.push(label(th, { t: 'path, stats, small PNG', at: [N.server.x + 150, 150], size: th.small - 1, bgOp: 1 }, th.accentInk));
  // data lines through the sandbox
  es.push(edge(th, { pts: [[Rp.r[0], Rp.r[1]], [Sb.l[0], Sb.l[1]]], dash: 'async', w: th.edgeW * 0.85 }));
  ls.push(label(th, { t: 'read-only', at: [(Rp.r[0] + Sb.l[0]) / 2, Rp.r[1] - 18], size: th.small - 1, bg: false }, th.muted));
  es.push(edge(th, { pts: [[N.an.x + 60, Sb.t[1]], [N.an.x + 60, y1 + bh]], dash: 'async', w: th.edgeW * 0.85 }));
  ls.push(label(th, { t: 'files', at: [N.an.x + 60, 336], size: th.small - 1 }, th.muted));
  es.push(edge(th, { pts: [[N.rn.x + bw / 2, y1 + bh], [N.rn.x + bw / 2, 456]], dash: 'async', accent: true, w: th.edgeW * 0.85 }));
  bs.push(badge(th, N.rn.x + bw / 2, 372, 6)); ls.push(label(th, { t: 'writeOutFile', at: [N.rn.x + bw / 2 + 20 + mw('writeOutFile', th.small - 1, mono) / 2, 408], size: th.small - 1, bg: false, mono }, th.muted));
  es.push(edge(th, { pts: [[Sb.r[0], Sb.r[1]], [Ou.l[0], Ou.l[1]]], dash: 'async', accent: true }));
  // Graph IR also saved to output folder? shown by file name in the Output node
  body += es.join('');
  for (const n of Object.values(N)) body += node(th, n);
  body += bs.join('') + ls.join('');
  body += legend(th, 40, H - 28, `Solid = call inside the process, dashed = file data through the sandbox, dotted = reply; ${th.accentWord} numbers follow one analyze-then-render request, 7 steps.`);
  return { w: W, h: H, body };
}

// ===================== 4. sequence =====================
export function sequence(th) {
  const mono = th.mono, pitch = 300, c0 = 170;
  const parts = [
    { id: 'agent', t: ['Agent', 'MCP client'], role: 'client', shape: 'person' },
    { id: 'srv', t: ['MCP server', 'diagram-mcp'], role: 'gateway' },
    { id: 'sb', t: ['Sandbox', 'allowed roots'], role: 'service' },
    { id: 'wk', t: ['Render worker', 'Graphviz, ELK, resvg'], role: 'broker' },
    { id: 'out', t: ['Output folder', 'only writable place'], role: 'store', shape: 'cyl' },
  ];
  parts.forEach((p, i) => { p.x = c0 + i * pitch; });
  const X = Object.fromEntries(parts.map((p) => [p.id, p.x]));
  const hy = 92, hh = 74, bw = 190;
  const rowH = 52; let y = hy + hh + 62; const ev = [];
  const msg = (n, a, b, t, k = 'sync', o = {}) => { ev.push({ n, a, b, t, k, y, ...o }); y += rowH; };
  msg(1, 'agent', 'srv', 'analyze_imports(root)', 'sync', { mono: true });
  msg(2, 'srv', 'sb', 'check root, symlinks, .gitignore');
  msg(3, 'srv', 'srv', 'parse files, build Graph IR', 'self'); y += 14;
  msg(4, 'srv', 'out', 'write imports-graph.json', 'async');
  msg(5, 'srv', 'agent', 'graphFile + stats', 'reply');
  y += 10; msg(6, 'agent', 'srv', 'render_graph(graphFile)', 'sync', { mono: true });
  y += 14; const optTop = y - 30; y += 40;
  msg(null, 'srv', 'agent', 'error: over node limit, nothing written', 'reply', { plain: true });
  const optBot = y - 12; y += 12;
  msg(7, 'srv', 'wk', 'submit render job', 'async');
  msg(8, 'wk', 'wk', 'layout (ELK), rasterize (resvg)', 'self'); y += 14;
  msg(9, 'wk', 'out', 'write .svg, .png, source', 'async');
  msg(10, 'wk', 'srv', 'done', 'reply');
  msg(11, 'srv', 'agent', 'paths, stats, small PNG', 'reply');
  const bottom = y + 6, W = c0 + 4 * pitch + 190, H = bottom + 80;
  let body = title(th, 'Agent request: analyze_imports, then render_graph');
  // lifelines
  for (const p of parts) body += `<line x1="${p.x}" y1="${hy + hh}" x2="${p.x}" y2="${bottom}" stroke="${th.soft}" stroke-width="${th.name === 'blueprint' ? 1 : 1.5}" stroke-dasharray="${th.name === 'blueprint' ? '2 5' : '6 6'}"/>`;
  // opt frame
  const fx = X.agent - 70, fw = X.srv - X.agent + 140 + 80;
  body += `<rect x="${fx + 30}" y="${optTop}" width="${X.srv - X.agent + 150}" height="${optBot - optTop}" rx="${Math.min(th.radius, 8)}" fill="${th.name === 'blueprint' ? 'none' : th.zone.fill === 'none' ? 'none' : th.zone.fill}" fill-opacity="${th.name === 'studio' ? 0.65 : 1}" stroke="${th.zone.stroke}" stroke-width="${th.zone.w}"${th.zone.dash ? ` stroke-dasharray="${th.zone.dash}"` : ''}/>`;
  body += txt(th, fx + 44, optTop + 17, 'opt  graph over the configured limits', { size: th.small, anchor: 'start', fill: th.zone.label, bold: true });
  // activation bars
  const act = (id, y0, y1_) => `<rect x="${X[id] - 7}" y="${y0}" width="14" height="${y1_ - y0}" rx="3" fill="${th.roles.plain.fill}" stroke="${th.roles.plain.stroke}" stroke-width="${th.sw}"/>`;
  const e1 = ev.find((e) => e.n === 1), e5 = ev.find((e) => e.n === 5), e6 = ev.find((e) => e.n === 6), e11 = ev.find((e) => e.n === 11), e7 = ev.find((e) => e.n === 7);
  body += act('srv', e1.y - 18, e5.y + 14) + act('srv', e6.y - 18, e11.y + 14) + act('wk', e7.y - 4, ev.find((e) => e.n === 10).y + 12) + act('sb', ev[1].y - 12, ev[1].y + 12);
  for (const e of ev) {
    const xa = X[e.a], xb = X[e.b], acc = e.n != null, dir = Math.sign(xb - xa);
    const col = acc ? th.accent : th.soft;
    if (e.k === 'self') {
      body += edge(th, { pts: [[xa + 7, e.y - 6], [xa + 56, e.y - 6], [xa + 56, e.y + 18], [xa + 7, e.y + 18]], accent: true, cornerR: 8 });
      body += txt(th, xa + 68, e.y + 6, e.t, { size: th.small + 1, anchor: 'start', fill: th.ink });
      body += badge(th, xa - 30, e.y + 6, e.n); continue;
    }
    const x1 = xa + dir * 7, x2 = xb - dir * 7;
    body += edge(th, { pts: [[x1, e.y], [x2, e.y]], accent: acc, color: acc ? undefined : th.soft, dash: e.k === 'async' ? 'async' : e.k === 'reply' ? 'dot' : null, end: e.k === 'reply' ? 'open' : 'arrow', w: acc ? th.edgeW + 0.5 : th.edgeW });
    const mid = (x1 + x2) / 2;
    body += label(th, { t: e.t, at: [mid + dir * 12, e.y - 24], size: th.small + 1, mono: !!e.mono && mono, bg: false }, e.plain ? th.muted : th.ink);
    if (acc) body += badge(th, x1 + dir * 20, e.y, e.n);
  }
  for (const p of parts) body += node(th, { id: p.id, x: p.x - bw / 2, y: hy, w: bw, h: hh, role: p.role, shape: p.shape === 'person' ? 'box' : p.shape ?? 'box', lines: [{ t: p.t[0], bold: true }, { t: p.t[1], size: th.small, fill: th.muted }] });
  body += legend(th, 40, H - 28, `Solid = synchronous call, dashed = write to the output folder or hand-off to the worker, dotted = reply; ${th.accentWord} numbers follow one request from analyze_imports to the PNG.`);
  return { w: W, h: H, body };
}

// ===================== 5. bar chart =====================
export function barChart(th) {
  const data = [['Excalidraw (agent)', 91, '86 of 95'], ['Mermaid (agent)', 86, '82 of 95'], ['D2 (agent)', 82, '78 of 95'], ['diagram-mcp today', 64, '61 of 95']];
  const W = 1280, H = 620, lx = 330, rx = 1080, top = 190, bh = 54, gapY = 26;
  const sx = (v) => lx + ((rx - lx) * v) / 100;
  let body = title(th, 'Questions answered correctly from the picture');
  body += txt(th, 40, 88, 'Same 95 questions and blind judge for every picture set', { size: th.small + 2, anchor: 'start', fill: th.muted });
  // faint gridlines and ticks
  for (const v of [0, 25, 50, 75, 100]) {
    body += `<line x1="${sx(v)}" y1="${top - 20}" x2="${sx(v)}" y2="${top + 4 * bh + 3 * gapY + 10}" stroke="${th.name === 'blueprint' ? '#16335a' : th.name === 'studio' ? '#e2d9ca' : '#e9ecef'}" stroke-width="${v === 0 ? 2 : 1.25}"/>`;
    body += txt(th, sx(v), top + 4 * bh + 3 * gapY + 34, v + '%', { size: th.small, fill: th.soft });
  }
  data.forEach(([nm, v, c], i) => {
    const y = top + i * (bh + gapY), ours = i === 3;
    const r = ours ? { fill: th.accent, stroke: th.name === 'board' ? '#1e1e1e' : th.accent } : th.name === 'board' ? { fill: '#a5d8ff', stroke: '#1e1e1e' } : th.name === 'studio' ? { fill: '#d8cfc0', stroke: '#8c8070' } : { fill: '#16335a', stroke: '#6ea8e8' };
    body += `<rect x="${lx}" y="${y}" width="${sx(v) - lx}" height="${bh}" rx="${Math.min(th.radius, 10)}" fill="${r.fill}" stroke="${r.stroke}" stroke-width="${th.sw}"${th.shadow ? ' filter="url(#sh)"' : ''}/>`;
    body += txt(th, lx - 18, y + bh / 2, nm, { size: th.body + 1, anchor: 'end', fill: ours ? th.accentInk : th.ink, bold: ours });
    body += txt(th, lx + 18, y + bh / 2, v + '%', { size: th.body + 8, anchor: 'start', fill: ours ? th.onAccent : th.ink, bold: true });
    body += txt(th, lx + 18 + mw(v + '%', th.body + 8, false, true) + 14, y + bh / 2 + 1, c, { size: th.small, anchor: 'start', fill: ours ? th.onAccent : th.muted });
  });
  const ty = top - 34, tb = top + 4 * bh + 3 * gapY + 8;
  body += `<line x1="${sx(85)}" y1="${ty}" x2="${sx(85)}" y2="${tb}" stroke="${th.accent}" stroke-width="${th.edgeW}" stroke-dasharray="${th.name === 'blueprint' ? '6 4' : '10 7'}"/>`;
  body += label(th, { t: 'target 85%', at: [sx(85), ty - 12], size: th.small + 1, bold: true, bg: false }, th.accentInk);
  // gap bracket for ours
  const y4 = top + 3 * (bh + gapY);
  body += edge(th, { pts: [[sx(64) + 12, y4 + bh / 2], [sx(85) - 10, y4 + bh / 2]], accent: true, end: 'arrow', cornerR: 0 });
  body += txt(th, (sx(64) + sx(85)) / 2, y4 + bh / 2 - 20, '21 points to go', { size: th.small, fill: th.accentInk, bold: true });
  body += legend(th, 40, H - 30, 'Rival pictures were drawn by an agent; ours came from diagram-mcp. Bars show questions answered fully correct from the picture alone.');
  return { w: W, h: H, body };
}

// ===================== 6. SWOT =====================
export function wrap(th, s, width, size, mono = false) {
  const out = []; let cur = '';
  for (const w of s.split(' ')) { const t = cur ? cur + ' ' + w : w; if (mw(t, size, mono) > width && cur) { out.push(cur); cur = w; } else cur = t; }
  if (cur) out.push(cur); return out;
}
export function swot(th) {
  const q = [
    ['Strengths', 'broker', ['Runs fully local: zero network, no account', 'Same input gives the same bytes', 'Reads real code: imports, calls, types, infra, schema, git', 'Sandboxed, read-only analyzers; one Graph IR contract']],
    ['Weaknesses', 'gateway', ['Comprehension 64% against 82 to 91% for rivals', 'Class boxes show names only: 0 of 5 answered', 'No title, legend, line styles or step numbers yet', 'Small text and zones stacked with long empty runs']],
    ['Opportunities', 'service', ['Board style, legend and members: target 85% or more', 'One spec, one picture per audience', 'Repository-scale pictures built from the code', 'Optional .excalidraw export; swimlanes and BPMN']],
    ['Threats', 'workflow', ['Agents hand-write Excalidraw or Mermaid at 86 to 91%', 'Agent time goes to drawing, not to analysis', 'Every font or icon is a new dependency to vet', 'Rivals are free, familiar and editable as text']],
  ];
  const cw = 590, ch = 330, gx = 28, W = 40 * 2 + cw * 2 + gx, top = 150, H = top + ch * 2 + gx + 90;
  let body = title(th, 'diagram-mcp: SWOT');
  body += `<rect x="40" y="82" width="8" height="38" rx="4" fill="${th.accent}"/>` + txt(th, 62, 101, 'Strongest where rivals cannot go: local, deterministic, built from the code. Weakest on looks and legibility.', { size: th.body, anchor: 'start', fill: th.ink });
  q.forEach(([h, role, bl], i) => {
    const x = 40 + (i % 2) * (cw + gx), y = top + Math.floor(i / 2) * (ch + gx), r = th.roles[role];
    const body_ = th.name === 'board' ? r.fill : th.name === 'studio' ? '#fffdf9' : '#102746';
    body += `<rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="${th.radius + 2}" fill="${body_}" stroke="${r.stroke}" stroke-width="${th.sw}"${th.shadow ? ' filter="url(#sh)"' : ''}/>`;
    if (th.name === 'studio') body += `<rect x="${x}" y="${y}" width="9" height="${ch}" rx="4.5" fill="${['#7d9275', '#d9480f', '#8c8070', '#8d7aa3'][i]}"/>`;
    body += txt(th, x + 28, y + 36, h, { size: th.title - 4, anchor: 'start', bold: true, fill: th.name === 'studio' ? th.ink : th.ink });
    let cy = y + 86;
    for (const b of bl) {
      const ls = wrap(th, b, cw - 90, th.body + 1);
      body += `<circle cx="${x + 36}" cy="${cy + 1}" r="${th.name === 'blueprint' ? 3 : 4.5}" fill="${th.name === 'blueprint' ? th.accent : th.ink}"/>`;
      ls.forEach((l, k) => { body += txt(th, x + 56, cy + k * 25, l, { size: th.body + 1, anchor: 'start' }); });
      cy += ls.length * 25 + 17;
    }
  });
  body += legend(th, 40, H - 26, 'Sources: bake-off scores and gap list (docs/plans/match-the-rivals.md); strengths are project constraints, proven by tests.');
  return { w: W, h: H, body };
}

// ===================== 7. Order platform (board comparison) =====================
export function orderPlatform(th) {
  const W = 1710, H = 900;
  const mk = (id, l1, l2, role, shape, x, y, w, h, l3) => ({ id, role, shape, x, y, w, h, lines: [{ t: l1 }, ...(l2 ? [{ t: l2, size: th.small + 1, fill: th.name === 'board' ? '#343a40' : th.muted }] : []), ...(l3 ? [{ t: l3, size: th.small + 1, fill: th.muted }] : [])] });
  const N = {
    web: mk('web', 'Web shop', '[React SPA]', 'client', 'box', 34, 210, 156, 84),
    api: mk('api', 'API gateway', null, 'gateway', 'box', 272, 210, 176, 84),
    wf: mk('wf', 'Workflow engine', '[BPMN, order approval]', 'workflow', 'box', 550, 150, 220, 84),
    ord: mk('ord', 'Order service', '[Spring Boot]', 'service', 'box', 550, 330, 220, 84),
    odb: mk('odb', 'Order DB', '[PostgreSQL]', 'store', 'cyl', 550, 510, 220, 90),
    rep: mk('rep', 'Reporting warehouse', null, 'store', 'cyl', 550, 674, 220, 84),
    hub: mk('hub', 'Event broker', '[topic-based,', 'broker', 'hub', 900, 170, 150, 560),
    inv: mk('inv', 'Inventory service', '[Spring Boot]', 'service', 'box', 1170, 170, 180, 84),
    idb: mk('idb', 'Inventory DB', '[PostgreSQL]', 'store', 'cyl', 1170, 320, 180, 90),
    pay: mk('pay', 'Payment service', '[Spring Boot]', 'service', 'box', 1170, 520, 180, 84),
    idp: mk('idp', 'Identity provider', '[OpenID Connect]', 'external', 'cloud', 1450, 160, 220, 100),
    ppr: mk('ppr', 'Payment provider', null, 'external', 'cloud', 1450, 510, 220, 100),
  };
  N.hub.lines = [{ t: 'Event broker' }, { t: '[topic-based,', size: th.small + 1, fill: th.muted }, { t: 'guaranteed', size: th.small + 1, fill: th.muted }, { t: 'messaging]', size: th.small + 1, fill: th.muted }];
  let body = title(th, 'Order platform: container view');
  body += zone(th, { x: 14, y: 150, w: 196, h: 240, label: 'Public zone' });
  body += zone(th, { x: 250, y: 150, w: 220, h: 240, label: 'DMZ' });
  body += zone(th, { x: 520, y: 108, w: 868, h: 692, label: 'Internal network' });
  body += zone(th, { x: 1420, y: 120, w: 270, h: 680, label: 'External' });
  const es = [], bs = [], ls = [];
  const acc = (pts, o = {}) => es.push(edge(th, { pts, accent: true, ...o }));
  const plain = (pts, o = {}) => es.push(edge(th, { pts, w: th.edgeW * 0.9, ...o }));
  const B = (x, y, n) => bs.push(badge(th, x, y, n));
  const L = (t, x, y, o = {}) => ls.push(label(th, { t, at: [x, y], size: th.small + 0, bg: false, ...o }, o.fill ? undefined : th.ink));
  // 1 HTTPS, 2 REST, 3 start process
  acc([[190, 252], [272, 252]]); B(231, 252, 1); L('HTTPS', 231, 282, { bg: true, fill: th.accentInk });
  acc([[448, 252], [495, 252], [495, 372], [550, 372]]); B(495, 296, 2); L('REST', 495, 326, { bg: true, fill: th.accentInk });
  acc([[655, 330], [655, 234]]); B(655, 282, 3); L(['start process', '(REST)'], 745, 282, { bg: true, fill: th.accentInk });
  // 4 publish order.created, 7 payment.captured back to order
  acc([[760, 366], [900, 366]], { dash: 'async' }); B(786, 366, 4); L(['publish', 'order.created'], 834, 330, { fill: th.accentInk });
  acc([[900, 402], [760, 402]], { dash: 'async' }); B(874, 402, 7); L(['payment.captured /', 'stock.failed'], 826, 442, { fill: th.accentInk });
  // inventory
  plain([[1050, 200], [1170, 200]], { dash: 'async', color: th.ink }); L(['consumes', 'order.created'], 1110, 166, {});
  acc([[1170, 236], [1050, 236]], { dash: 'async' }); B(1146, 236, 5); L(['publish', 'stock.reserved /', 'failed'], 1110, 288, { fill: th.accentInk });
  plain([[1260, 254], [1260, 320]], { color: th.ink }); L('owns', 1290, 288, {});
  // payment
  acc([[1050, 556], [1170, 556]], { dash: 'async' }); B(1076, 556, 6); L(['consumes', 'stock.reserved'], 1110, 518, { fill: th.accentInk });
  acc([[1170, 590], [1050, 590]], { dash: 'async' }); L(['publish', 'payment.captured /', 'failed'], 1110, 640, { fill: th.accentInk });
  plain([[1350, 562], [1450, 562]], { color: th.ink }); L(['charge', '(sync)'], 1400, 526, {});
  // owns and nightly batch
  plain([[655, 414], [655, 510]], { color: th.ink }); L('owns', 690, 462, {});
  plain([[655, 600], [655, 674]], { dash: 'async', color: th.ink }); L('nightly batch', 724, 637, {});
  // identity token validation, over the top
  plain([[360, 210], [360, 92], [1560, 92], [1560, 160]], { dash: 'async', color: th.ink }); L(['validates tokens', '(OIDC)'], 960, 92, { bg: true });
  body += es.join('');
  for (const n of Object.values(N)) body += node(th, n);
  body += bs.join('') + ls.join('');
  body += legend(th, 40, H - 28, 'Solid = synchronous call. Dashed = asynchronous event (via broker) or batch. Red numbers = place order to payment captured (7 steps).', th.small + 2);
  return { w: W, h: H, body };
}

export const PICTURES = [
  ['01-import-graph', importGraph], ['02-class-diagram', classDiagram], ['03-architecture', architecture],
  ['04-sequence', sequence], ['05-bar-chart', barChart], ['06-swot', swot], ['07-order-platform', orderPlatform],
];
