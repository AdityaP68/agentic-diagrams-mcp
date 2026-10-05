// Graph (circle layout), adjacency list, adjacency matrix, union-find. Pure; worker-safe.
import type { GraphModel, UnionFindModel } from '../../ds/model.ts';
import { measureText } from '../font.ts';
import { n } from '../svg.ts';
import {
  Doc,
  FONT,
  MARGIN,
  SMALL,
  boxWidth,
  fit,
  labelOf,
  layoutExtent,
  rectEdge,
  textOf,
  type Frag,
  type Pal,
} from './kit.ts';

export interface CircleLayout {
  cx: number[];
  cy: number[];
  radius: number;
}

/** Vertices on a circle (first at the top, clockwise); the radius keeps neighboring boxes apart. */
export function circleLayout(count: number, w: number, h: number): CircleLayout {
  if (count === 0) return { cx: [], cy: [], radius: 0 };
  const d = Math.hypot(w, h) + 16;
  const radius = count === 1 ? 0 : Math.max(48, d / (2 * Math.sin(Math.PI / count)));
  const cx: number[] = [];
  const cy: number[] = [];
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / count;
    cx.push(radius * Math.cos(a));
    cy.push(radius * Math.sin(a));
  }
  return { cx, cy, radius };
}

export interface GraphDraw {
  names: string[];
  edges: { from: number; to: number; weight?: number | undefined }[];
  directed: boolean;
  w: number;
  h: number;
  /** Absolute box centers. */
  cx: number[];
  cy: number[];
  node: (i: number) => {
    fill?: string | undefined;
    stroke?: string | undefined;
    dash?: string | undefined;
    sw?: number | undefined;
    data?: Record<string, string | number | boolean | undefined>;
    textFill?: string | undefined;
  };
  edge?: (k: number) => { color?: string; sw?: number; dash?: string };
}

/** Does the quadratic curve (x1,y1) (qx,qy) (x2,y2) pass through a vertex box other than its two ends? */
function hitsBox(
  g: GraphDraw,
  a: number,
  b: number,
  x1: number,
  y1: number,
  qx: number,
  qy: number,
  x2: number,
  y2: number,
): boolean {
  for (let k = 0; k < g.cx.length; k++) {
    if (k === a || k === b) continue;
    for (let i = 1; i < 32; i++) {
      const t = i / 32;
      const u = 1 - t;
      const x = u * u * x1 + 2 * u * t * qx + t * t * x2;
      const y = u * u * y1 + 2 * u * t * qy + t * t * y2;
      if (Math.abs(x - g.cx[k]!) < g.w / 2 + 3 && Math.abs(y - g.cy[k]!) < g.h / 2 + 3) return true;
    }
  }
  return false;
}

/** Edges first (so boxes hide chords that pass behind them), then the vertex boxes. */
export function drawGraphBody(doc: Doc, g: GraphDraw): string[] {
  const ids = g.names.map(() => doc.id('n'));
  const dirs = new Set(g.edges.map((e) => `${e.from}>${e.to}`));
  const gx = g.cx.reduce((p, q) => p + q, 0) / (g.cx.length || 1);
  const gy = g.cy.reduce((p, q) => p + q, 0) / (g.cy.length || 1);
  g.edges.forEach((e, k) => {
    const st = g.edge?.(k) ?? {};
    const a = e.from;
    const b = e.to;
    const common = {
      ...(st.color ? { color: st.color } : {}),
      ...(st.sw ? { sw: st.sw } : {}),
      ...(st.dash ? { dash: st.dash } : {}),
      data: e.weight !== undefined ? { weight: e.weight } : undefined,
    };
    let lx: number;
    let ly: number;
    if (a === b) {
      const x = g.cx[a]!;
      const top = g.cy[a]! - g.h / 2;
      doc.edge({
        from: ids[a]!,
        to: ids[b]!,
        d: `M${n(x - 8)} ${n(top)}C${n(x - 22)} ${n(top - 34)} ${n(x + 22)} ${n(top - 34)} ${n(x + 8)} ${n(top)}`,
        ...(g.directed ? { head: { x: x + 8, y: top, dx: 0, dy: 1 } } : {}),
        ...common,
      });
      lx = x;
      ly = top - 27;
    } else {
      const [x1, y1] = rectEdge(g.cx[a]!, g.cy[a]!, g.w, g.h, g.cx[b]!, g.cy[b]!);
      const [x2, y2] = rectEdge(g.cx[b]!, g.cy[b]!, g.w, g.h, g.cx[a]!, g.cy[a]!);
      const len = Math.hypot(x2 - x1, y2 - y1) || 1;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const px = -(y2 - y1) / len;
      const py = (x2 - x1) / len;
      // bow toward the middle of the circle: the inside is empty, so a bowed edge can always clear other boxes
      const inward = px * (gx - mx) + py * (gy - my) >= 0 ? 1 : -1;
      const paired = g.directed && dirs.has(`${b}>${a}`);
      const start = paired ? (a < b ? 18 : 36) : 0;
      const step = paired ? 36 : 24;
      let sag = start;
      for (let k = 0; k < 16; k++, sag += step) {
        if (
          !hitsBox(g, a, b, x1, y1, mx + px * inward * sag * 2, my + py * inward * sag * 2, x2, y2)
        )
          break;
      }
      if (sag === 0) {
        doc.edge({
          from: ids[a]!,
          to: ids[b]!,
          d: `M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}`,
          ...(g.directed
            ? { head: { x: x2, y: y2, dx: (x2 - x1) / len, dy: (y2 - y1) / len } }
            : {}),
          ...common,
        });
        lx = mx;
        ly = my;
      } else {
        const qx = mx + px * inward * sag * 2;
        const qy = my + py * inward * sag * 2;
        const tl = Math.hypot(x2 - qx, y2 - qy) || 1;
        doc.edge({
          from: ids[a]!,
          to: ids[b]!,
          d: `M${n(x1)} ${n(y1)}Q${n(qx)} ${n(qy)} ${n(x2)} ${n(y2)}`,
          ...(g.directed ? { head: { x: x2, y: y2, dx: (x2 - qx) / tl, dy: (y2 - qy) / tl } } : {}),
          ...common,
        });
        lx = 0.25 * x1 + 0.5 * qx + 0.25 * x2;
        ly = 0.25 * y1 + 0.5 * qy + 0.25 * y2;
      }
      doc.ext(Math.max(x1, x2), Math.max(y1, y2));
    }
    if (e.weight !== undefined) {
      const s = String(e.weight);
      const tw = measureText(s, SMALL) + 6;
      doc.raw(
        `<g class="label"><rect x="${n(lx - tw / 2)}" y="${n(ly - 8)}" width="${n(tw)}" height="14" fill="${doc.p.t.bg}" stroke="none"/><text x="${n(lx)}" y="${n(ly + 3)}" font-size="${SMALL}" text-anchor="middle" fill="${doc.p.t.text}">${s.replace(/&/g, '&amp;')}</text></g>`,
        lx + tw / 2,
        ly + 8,
      );
    }
  });
  g.names.forEach((nm, i) => {
    const st = g.node(i);
    doc.box({
      id: ids[i]!,
      x: g.cx[i]! - g.w / 2,
      y: g.cy[i]! - g.h / 2,
      w: g.w,
      h: g.h,
      text: nm,
      fill: st.fill,
      stroke: st.stroke,
      dash: st.dash,
      sw: st.sw,
      textFill: st.textFill,
      rx: 15,
      title: nm,
      data: { key: nm, index: i, ...(st.data ?? {}) },
    });
  });
  return ids;
}

export function drawGraph(m: GraphModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  if (m.nodes.length === 0) {
    doc.label(MARGIN, MARGIN + 14, '(empty graph)', { size: FONT });
    return doc.frag();
  }
  const names = m.nodes.map(textOf);
  const w = boxWidth(names, FONT, 12, 40, 140);
  const h = 30;
  const lay = circleLayout(names.length, w, h);
  const ox = MARGIN + lay.radius + w / 2;
  const oy = MARGIN + 36 + lay.radius + h / 2;
  drawGraphBody(doc, {
    names,
    edges: m.edges,
    directed: m.directed,
    w,
    h,
    cx: lay.cx.map((x) => ox + x),
    cy: lay.cy.map((y) => oy + y),
    node: () => ({}),
  });
  return doc.frag();
}

export function drawAdjList(m: GraphModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  const names = m.nodes.map(textOf);
  if (names.length === 0) {
    doc.label(MARGIN, MARGIN + 14, '(empty graph)', { size: FONT });
    return doc.frag();
  }
  const adj: { to: number; weight?: number | undefined }[][] = names.map(() => []);
  for (const e of m.edges) {
    adj[e.from]!.push({ to: e.to, weight: e.weight });
    if (!m.directed && e.from !== e.to) adj[e.to]!.push({ to: e.from, weight: e.weight });
  }
  const nbText = (a: { to: number; weight?: number | undefined }) =>
    a.weight !== undefined ? `${names[a.to]} (${a.weight})` : names[a.to]!;
  const vw = boxWidth(names, FONT, 10, 40, 140);
  const nw = boxWidth(
    adj.flatMap((l) => l.map(nbText)),
    FONT,
    10,
    40,
    160,
  );
  const h = 30;
  const rowH = h + 12;
  const gap = 34;
  names.forEach((nm, i) => {
    const y = MARGIN + i * rowH;
    const vid = doc.box({
      extra: 'vertex',
      x: MARGIN,
      y,
      w: vw,
      h,
      text: nm,
      fill: p.t.clusterFill,
      title: nm,
      data: { key: nm, index: i },
    });
    let prevId = vid;
    let px = MARGIN + vw;
    adj[i]!.forEach((a, k) => {
      const x = MARGIN + vw + gap + k * (nw + gap);
      const id = doc.box({
        extra: 'neighbor',
        x,
        y,
        w: nw,
        h,
        text: nbText(a),
        title: nbText(a),
        data: { owner: nm, key: names[a.to], index: a.to, weight: a.weight },
      });
      doc.line(prevId, id, px, y + h / 2, x, y + h / 2);
      prevId = id;
      px = x + nw;
    });
    if (adj[i]!.length === 0)
      doc.label(MARGIN + vw + 10, y + h / 2 + 4, '∅', { size: FONT, fill: p.t.mutedText });
  });
  return doc.frag();
}

export function drawAdjMatrix(m: GraphModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  const names = m.nodes.map(textOf);
  const count = names.length;
  if (count === 0) {
    doc.label(MARGIN, MARGIN + 14, '(empty graph)', { size: FONT });
    return doc.frag();
  }
  const val: string[][] = names.map(() => names.map(() => '0'));
  for (const e of m.edges) {
    const v = e.weight !== undefined ? String(e.weight) : '1';
    val[e.from]![e.to] = v;
    if (!m.directed) val[e.to]![e.from] = v;
  }
  const maxName = Math.max(...names.map((s) => measureText(s, SMALL)));
  const cw = boxWidth(
    [...val.flat(), 'x'.repeat(Math.min(8, Math.ceil(maxName / 7)))],
    FONT,
    8,
    30,
    100,
  );
  const ch = 28;
  const rowLabelW = Math.min(140, Math.ceil(maxName) + 8);
  const x0 = MARGIN + rowLabelW + 8;
  const y0 = MARGIN + 24;
  names.forEach((nm, j) =>
    doc.label(x0 + j * cw + cw / 2, y0 - 8, fit(nm, SMALL, cw - 4), {
      anchor: 'middle',
      fill: p.t.text,
    }),
  );
  names.forEach((nm, i) => {
    doc.label(x0 - 8, y0 + i * ch + ch / 2 + 4, fit(nm, SMALL, rowLabelW), {
      anchor: 'end',
      fill: p.t.text,
    });
    names.forEach((_, j) => {
      const v = val[i]![j]!;
      doc.box({
        cls: 'cell',
        x: x0 + j * cw,
        y: y0 + i * ch,
        w: cw,
        h: ch,
        text: v,
        rx: 0,
        fill: v === '0' ? undefined : p.range,
        textFill: v === '0' ? p.t.mutedText : undefined,
        title: `${nm} to ${names[j]}: ${v}`,
        data: { row: i, col: j, key: v },
      });
    });
  });
  return doc.frag();
}

export function drawUnionFind(m: UnionFindModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  const count = m.elements.length;
  const texts = m.elements.map(labelOf);
  const w = boxWidth(texts, FONT, 10, 36, 120);
  const h = 30;
  const children: number[][] = texts.map(() => []);
  const roots: number[] = [];
  m.parent.forEach((par, i) => (par === i ? roots.push(i) : children[par]!.push(i)));
  const lay = layoutExtent(children, new Array<number>(count).fill(w), roots, 14, h + 30);
  const ids = texts.map(() => doc.id('n'));
  const X = (i: number) => MARGIN + lay.cx[i]!;
  const Y = (i: number) => MARGIN + lay.cy[i]!;
  m.parent.forEach((par, i) => {
    if (par !== i) doc.line(ids[i]!, ids[par]!, X(i), Y(i), X(par), Y(par) + h, { rel: 'parent' });
  });
  texts.forEach((t, i) => {
    const root = m.parent[i] === i;
    doc.box({
      id: ids[i]!,
      x: X(i) - w / 2,
      y: Y(i),
      w,
      h,
      text: t,
      fill: root ? p.range : undefined,
      title: `${t} (rank ${m.rank[i]})`,
      data: {
        key: t,
        index: i,
        parent: root ? undefined : ids[m.parent[i]!],
        rank: m.rank[i],
      },
    });
  });
  // array view
  const cw = boxWidth([...texts, ...m.rank.map(String)], FONT, 8, 34, 120);
  const per = Math.max(1, Math.floor(1300 / cw));
  const x0 = MARGIN + 54;
  let y = MARGIN + lay.height + h + 28;
  for (let from = 0; from < count; from += per) {
    const to = Math.min(count, from + per);
    for (let i = from; i < to; i++)
      doc.label(x0 + (i - from) * cw + cw / 2, y, fit(texts[i]!, SMALL, cw - 4), {
        anchor: 'middle',
        fill: p.t.text,
      });
    const rows: [string, (i: number) => string][] = [
      ['parent', (i) => texts[m.parent[i]!]!],
      ['rank', (i) => String(m.rank[i])],
    ];
    rows.forEach(([name, f], r) => {
      const ry = y + 6 + r * 28;
      doc.label(x0 - 8, ry + 18, name, { anchor: 'end', fill: p.t.text });
      for (let i = from; i < to; i++)
        doc.box({
          cls: 'cell',
          x: x0 + (i - from) * cw,
          y: ry,
          w: cw,
          h: 28,
          text: f(i),
          rx: 0,
          title: `${name} of ${texts[i]}: ${f(i)}`,
          data: { row: name, index: i, key: f(i) },
        });
    });
    y += 6 + 2 * 28 + 28;
  }
  return doc.frag();
}
