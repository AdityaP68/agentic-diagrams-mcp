// Flow charts on small bounded graphs: sankey (layered, value-proportional bands) and chord (a circle of entities
// with a ribbon per flow). Both are drawn on the shared kit; cycles are rejected for the sankey, never guessed at.
import { z } from 'zod';
import {
  Canvas,
  FONT,
  SMALL,
  addIssue,
  label,
  list,
  n,
  tw,
  wrap,
  type DiagramSvg,
  type KindDef,
  type Rect,
  type ThemeName,
} from './common.ts';
import {
  chartBase,
  exact,
  nonNeg,
  placeLabel,
  posNum,
  plotHeight,
  plotWidth,
  polar,
  sectorBBox,
  sectorPath,
  seriesColor,
  short,
} from './chart-common.ts';

// ---- sankey --------------------------------------------------------------------------------------------------------------

const SLink = z.strictObject({
  source: label(40),
  target: label(40),
  value: posNum,
});
export const SankeySchema = z
  .strictObject({
    ...chartBase,
    nodes: list(label(40), 40, 2),
    links: list(SLink, 120, 1),
    unit: label(8).optional(),
  })
  .superRefine((s, ctx) => {
    const index = new Map<string, number>();
    s.nodes.forEach((id, i) => {
      if (index.has(id)) addIssue(ctx, ['nodes', i], 'a unique node name');
      else index.set(id, i);
    });
    const used = new Set<number>();
    const seen = new Set<string>();
    const edges: [number, number][] = [];
    s.links.forEach((l, i) => {
      const a = index.get(l.source);
      const b = index.get(l.target);
      if (a === undefined) addIssue(ctx, ['links', i, 'source'], 'the name of a node');
      if (b === undefined) addIssue(ctx, ['links', i, 'target'], 'the name of a node');
      if (a === undefined || b === undefined) return;
      if (a === b) addIssue(ctx, ['links', i, 'target'], 'a node other than the source');
      const key = `${a}>${b}`;
      if (seen.has(key)) addIssue(ctx, ['links', i], 'one link per pair of nodes (add the values)');
      seen.add(key);
      used.add(a);
      used.add(b);
      edges.push([a, b]);
    });
    s.nodes.forEach((_, i) => {
      if (!used.has(i)) addIssue(ctx, ['nodes', i], 'a node that has at least one link');
    });
    if (topoLayers(s.nodes.length, edges) === undefined)
      addIssue(ctx, ['links'], 'no cycle (a flow must not return to a node it came from)');
  });
export type Sankey = z.infer<typeof SankeySchema>;

/** Layer of every node = longest path from a source; undefined when the edges contain a cycle (Kahn). */
export function topoLayers(count: number, edges: [number, number][]): number[] | undefined {
  const indeg = new Array<number>(count).fill(0);
  const out: number[][] = Array.from({ length: count }, () => []);
  for (const [a, b] of edges) {
    out[a]!.push(b);
    indeg[b]!++;
  }
  const layer = new Array<number>(count).fill(0);
  const queue: number[] = [];
  indeg.forEach((d, i) => {
    if (d === 0) queue.push(i);
  });
  let done = 0;
  for (let q = 0; q < queue.length; q++) {
    const a = queue[q]!;
    done++;
    for (const b of out[a]!) {
      layer[b] = Math.max(layer[b]!, layer[a]! + 1);
      if (--indeg[b]! === 0) queue.push(b);
    }
  }
  return done === count ? layer : undefined;
}

const NODE_W = 14;
const GAP = 10;

export function renderSankey(spec: Sankey, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const unit = spec.unit ?? '';
  const N = spec.nodes.length;
  const idx = new Map(spec.nodes.map((id, i) => [id, i]));
  const links = spec.links.map((l, i) => ({
    i,
    a: idx.get(l.source)!,
    b: idx.get(l.target)!,
    v: l.value,
  }));
  const layer = topoLayers(
    N,
    links.map((l) => [l.a, l.b]),
  )!;
  const L = Math.max(...layer);
  const inSum = new Array<number>(N).fill(0);
  const outSum = new Array<number>(N).fill(0);
  for (const l of links) {
    outSum[l.a]! += l.v;
    inSum[l.b]! += l.v;
  }
  const value = spec.nodes.map((_, i) => Math.max(inSum[i]!, outSum[i]!));
  const cols: number[][] = Array.from({ length: L + 1 }, () => []);
  spec.nodes.forEach((_, i) => cols[layer[i]!]!.push(i));
  const H = Math.max(plotHeight(spec), 24 * Math.max(...cols.map((k) => k.length)));
  const W = Math.max(plotWidth(spec), 120 * (L + 1));
  // barycenter ordering: a few alternating sweeps, ties keep the previous order (deterministic)
  const rank = new Array<number>(N).fill(0);
  cols.forEach((col) => col.forEach((nd, r) => (rank[nd] = (r + 0.5) / col.length)));
  const sweep = (ci: number, forward: boolean): void => {
    const col = cols[ci]!;
    const key = new Map<number, number>();
    for (const nd of col) {
      let sum = 0;
      let wsum = 0;
      for (const l of links) {
        const other = forward ? (l.b === nd ? l.a : -1) : l.a === nd ? l.b : -1;
        if (other >= 0) {
          sum += rank[other]! * l.v;
          wsum += l.v;
        }
      }
      key.set(nd, wsum > 0 ? sum / wsum : rank[nd]!);
    }
    col.sort((x, y) => key.get(x)! - key.get(y)! || rank[x]! - rank[y]! || x - y);
    col.forEach((nd, r) => (rank[nd] = (r + 0.5) / col.length));
  };
  for (let it = 0; it < 4; it++) {
    for (let ci = 1; ci <= L; ci++) sweep(ci, true);
    for (let ci = L - 1; ci >= 0; ci--) sweep(ci, false);
  }
  const k = Math.min(
    ...cols.map((col) => (H - (col.length - 1) * GAP) / col.reduce((s, nd) => s + value[nd]!, 0)),
  );
  const pos = new Array<{ x: number; y: number; h: number }>(N);
  cols.forEach((col, ci) => {
    let y = 0;
    for (const nd of col) {
      const h = Math.max(2, value[nd]! * k);
      pos[nd] = { x: (ci * (W - NODE_W)) / Math.max(1, L), y, h };
      y += h + GAP;
    }
  });
  // band offsets: outgoing links ordered by the target's y, incoming by the source's y
  const outOff = new Array<number>(N).fill(0);
  const inOff = new Array<number>(N).fill(0);
  const band = new Map<number, { y0: number; y1: number; th: number }>();
  for (const l of links.slice().sort((p, q) => pos[p.b]!.y - pos[q.b]!.y || p.i - q.i)) {
    const th = l.v * k;
    band.set(l.i, { y0: pos[l.a]!.y + outOff[l.a]!, y1: 0, th });
    outOff[l.a]! += th;
  }
  for (const l of links.slice().sort((p, q) => pos[p.a]!.y - pos[q.a]!.y || p.i - q.i)) {
    band.get(l.i)!.y1 = pos[l.b]!.y + inOff[l.b]!;
    inOff[l.b]! += l.v * k;
  }
  for (const l of links) {
    const bd = band.get(l.i)!;
    const x0 = pos[l.a]!.x + NODE_W;
    const x1 = pos[l.b]!.x;
    const mid = (x0 + x1) / 2;
    const d =
      `M${n(x0)} ${n(bd.y0)}C${n(mid)} ${n(bd.y0)} ${n(mid)} ${n(bd.y1)} ${n(x1)} ${n(bd.y1)}` +
      `L${n(x1)} ${n(bd.y1 + bd.th)}C${n(mid)} ${n(bd.y1 + bd.th)} ${n(mid)} ${n(bd.y0 + bd.th)} ${n(x0)} ${n(bd.y0 + bd.th)}Z`;
    const top = Math.min(bd.y0, bd.y1);
    const bounds: Rect = { x: x0, y: top, w: x1 - x0, h: Math.max(bd.y0, bd.y1) + bd.th - top };
    c.path(d, bounds, {
      fill: seriesColor(theme, l.a),
      opacity: 0.35,
      title: `${spec.nodes[l.a]} to ${spec.nodes[l.b]}: ${exact(l.v)}${unit}`,
    });
    c.drawn++;
  }
  spec.nodes.forEach((id, i) => {
    const p = pos[i]!;
    c.rect(
      { x: p.x, y: p.y, w: NODE_W, h: p.h },
      {
        fill: seriesColor(theme, i),
        stroke: t.nodeStroke,
        sw: 0.75,
        id: `node:${i}`,
        group: `col:${layer[i]}`,
        title: `${id}: in ${exact(inSum[i]!)}${unit}, out ${exact(outSum[i]!)}${unit}`,
      },
    );
    c.drawn++;
  });
  // labels: first column to the left, last to the right (outside), the others to the right on a chip; a label
  // that would touch the one above it is moved down
  const gapW = (W - NODE_W) / Math.max(1, L) - NODE_W - 12;
  cols.forEach((col, ci) => {
    let floor = -Infinity;
    for (const nd of col.slice().sort((x, y) => pos[x]!.y - pos[y]!.y)) {
      const p = pos[nd]!;
      const outsideLeft = ci === 0;
      const inside = ci > 0 && ci < L;
      const maxW = inside ? Math.max(40, Math.min(130, gapW)) : 130;
      const w = wrap(spec.nodes[nd]!, SMALL, maxW, p.h >= 28 ? 2 : 1);
      const top = Math.max(p.y + p.h / 2 - w.height / 2, floor + 1);
      floor = top + w.height;
      const x = outsideLeft ? p.x - 6 : p.x + NODE_W + 6;
      if (inside)
        c.rect({ x: x - 2, y: top, w: w.width + 4, h: w.height }, { fill: t.bg, opacity: 0.8 });
      placeLabel(c, spec.nodes[nd]!, x, top, maxW, {
        anchor: outsideLeft ? 'end' : 'start',
        lines: p.h >= 28 ? 2 : 1,
        group: 'labels',
        id: `label:${nd}`,
        fill: t.text,
      });
    }
  });
  c.title(spec.title, W);
  return c.finish(spec.title ?? 'Sankey diagram');
}

// ---- chord ----------------------------------------------------------------------------------------------------------------

export const ChordSchema = z
  .strictObject({
    ...chartBase,
    entities: list(label(30), 16, 2),
    /** matrix[i][j] is the flow from entities[i] to entities[j]; the diagonal is a flow within one entity. */
    matrix: list(list(nonNeg, 16, 2), 16, 2),
    unit: label(8).optional(),
  })
  .superRefine((s, ctx) => {
    s.entities.forEach((e, i) => {
      if (s.entities.indexOf(e) !== i) addIssue(ctx, ['entities', i], 'a unique entity name');
    });
    if (s.matrix.length !== s.entities.length)
      addIssue(ctx, ['matrix'], `${s.entities.length} rows, got ${s.matrix.length}`);
    s.matrix.forEach((row, i) => {
      if (row.length !== s.entities.length)
        addIssue(ctx, ['matrix', i], `${s.entities.length} values, got ${row.length}`);
    });
    if (!s.matrix.some((r) => r.some((v) => v > 0)))
      addIssue(ctx, ['matrix'], 'at least one flow above 0');
  });
export type Chord = z.infer<typeof ChordSchema>;

const PAD_ANGLE = 0.03;
const RING = 14;

export function renderChord(spec: Chord, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const unit = spec.unit ?? '';
  const N = spec.entities.length;
  const m = spec.matrix;
  const out = m.map((r) => r.reduce((a, b) => a + b, 0));
  const inn = spec.entities.map((_, j) => m.reduce((a, r) => a + r[j]!, 0));
  const T = out.reduce((a, b) => a + b, 0) * 2;
  const unitAngle = (2 * Math.PI - N * PAD_ANGLE) / T;
  const R = Math.max(90, Math.min(plotWidth(spec), plotHeight(spec)) / 2 - 8);
  const cx = R + 130;
  const cy = R + 24;
  const rIn = R - RING;
  // every entity owns [out slots by target][in slots by source]
  const start: number[] = [];
  let a = 0;
  for (let i = 0; i < N; i++) {
    start.push(a);
    a += (out[i]! + inn[i]!) * unitAngle + PAD_ANGLE;
  }
  const outAt = (i: number, j: number): number =>
    start[i]! + m[i]!.slice(0, j).reduce((s, v) => s + v, 0) * unitAngle;
  const inAt = (j: number, i: number): number =>
    start[j]! + (out[j]! + m.slice(0, i).reduce((s, r) => s + r[j]!, 0)) * unitAngle;
  const arc = (r: number, a0: number, a1: number): string =>
    `A${n(r)} ${n(r)} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${n(polar(cx, cy, r, a1)[0])} ${n(polar(cx, cy, r, a1)[1])}`;
  const pt = (r: number, ang: number): string =>
    `${n(polar(cx, cy, r, ang)[0])} ${n(polar(cx, cy, r, ang)[1])}`;
  const whole: Rect = { x: cx - R, y: cy - R, w: 2 * R, h: 2 * R };
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const v = m[i]![j]!;
      if (v <= 0) continue;
      const s0 = outAt(i, j);
      const s1 = s0 + v * unitAngle;
      const t0 = inAt(j, i);
      const t1 = t0 + v * unitAngle;
      const d = `M${pt(rIn, s0)}${arc(rIn, s0, s1)}Q${n(cx)} ${n(cy)} ${pt(rIn, t0)}${arc(rIn, t0, t1)}Q${n(cx)} ${n(cy)} ${pt(rIn, s0)}Z`;
      c.path(d, whole, {
        fill: seriesColor(theme, i),
        opacity: 0.45,
        stroke: seriesColor(theme, i),
        sw: 0.5,
        title: `${spec.entities[i]} to ${spec.entities[j]}: ${exact(v)}${unit}`,
      });
      c.drawn++;
    }
  const placed: Rect[] = [];
  spec.entities.forEach((name, i) => {
    const a0 = start[i]!;
    const a1 = a0 + (out[i]! + inn[i]!) * unitAngle;
    c.path(sectorPath(cx, cy, rIn, R, a0, a1), sectorBBox(cx, cy, rIn, R, a0, a1), {
      fill: seriesColor(theme, i),
      stroke: t.bg,
      sw: 1,
      title: `${name}: out ${exact(out[i]!)}${unit}, in ${exact(inn[i]!)}${unit}`,
    });
    c.drawn++;
    // name outside the ring when it does not touch a label already placed (the table lists every entity)
    const mid = (a0 + a1) / 2;
    const [lx, ly] = polar(cx, cy, R + 8, mid);
    const sn = Math.sin(mid);
    const w = wrap(name, SMALL, 120, 1);
    const left = sn > 0.3 ? lx : sn < -0.3 ? lx - w.width : lx - w.width / 2;
    const top = Math.abs(sn) > 0.3 ? ly - w.height / 2 : Math.cos(mid) > 0 ? ly - w.height : ly;
    const rect: Rect = { x: left, y: top, w: w.width, h: w.height };
    const clash = placed.some(
      (p) =>
        Math.min(p.x + p.w, rect.x + rect.w) - Math.max(p.x, rect.x) > -2 &&
        Math.min(p.y + p.h, rect.y + rect.h) - Math.max(p.y, rect.y) > -1,
    );
    if (!clash && !w.truncated) {
      placed.push(rect);
      placeLabel(c, name, lx, top, 120, {
        anchor: sn > 0.3 ? 'start' : sn < -0.3 ? 'end' : 'middle',
        group: 'names',
        id: `name:${i}`,
        fill: t.text,
      });
    }
  });
  // table: every entity with its total out and in
  const x0 = cx + R + 140;
  const nameW = Math.min(170, Math.max(...spec.entities.map((e) => tw(e, FONT))) + 2);
  const outW = Math.max(...out.map((v) => tw(`${short(v)}${unit}`, FONT)), tw('out', SMALL, true));
  const inW = Math.max(...inn.map((v) => tw(`${short(v)}${unit}`, FONT)), tw('in', SMALL, true));
  const xo = x0 + 22 + nameW + 16 + outW;
  const xi = xo + 16 + inW;
  const y0 = Math.max(0, cy - ((N + 1) * 22) / 2);
  placeLabel(c, 'out', xo, y0, outW + 1, {
    anchor: 'end',
    group: 'rows',
    id: 'head:out',
    fill: t.mutedText,
    bold: true,
  });
  placeLabel(c, 'in', xi, y0, inW + 1, {
    anchor: 'end',
    group: 'rows',
    id: 'head:in',
    fill: t.mutedText,
    bold: true,
  });
  spec.entities.forEach((name, i) => {
    const y = y0 + (i + 1) * 22;
    c.rect(
      { x: x0, y: y + 4, w: 14, h: 14 },
      { fill: seriesColor(theme, i), stroke: t.nodeStroke, sw: 0.75 },
    );
    const o = { size: FONT, group: 'rows' } as const;
    placeLabel(c, name, x0 + 22, y + 2, nameW, {
      ...o,
      anchor: 'start',
      id: `row:${i}:name`,
      fill: t.text,
    });
    placeLabel(c, `${short(out[i]!)}${unit}`, xo, y + 2, outW + 1, {
      ...o,
      anchor: 'end',
      id: `row:${i}:out`,
      fill: t.text,
    });
    placeLabel(c, `${short(inn[i]!)}${unit}`, xi, y + 2, inW + 1, {
      ...o,
      anchor: 'end',
      id: `row:${i}:in`,
      fill: t.text,
    });
  });
  c.title(spec.title, xi);
  return c.finish(spec.title ?? 'Chord diagram');
}

export const SANKEY: KindDef<Sankey> = { id: 'sankey', schema: SankeySchema, render: renderSankey };
export const CHORD: KindDef<Chord> = { id: 'chord', schema: ChordSchema, render: renderChord };
