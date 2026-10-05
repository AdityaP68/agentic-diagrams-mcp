// Venn diagram (2 or 3 overlapping circles) and Euler-style nesting (each set inside the previous one).
// The circle radius is the smallest one for which every region's text fits entirely inside the region: the text
// rectangle is searched for geometrically (inside the region's circles, clear of the others), never guessed.
import { z } from 'zod';
import {
  Canvas,
  addIssue,
  idStr,
  label,
  list,
  slotFill,
  uniqueIds,
  wrap,
  type DiagramSvg,
  type KindDef,
  type Rect,
  type ThemeName,
  type Wrapped,
} from './common.ts';

const SetDef = z.strictObject({
  id: idStr,
  label: label(60),
  items: list(label(80), 8).optional(),
});
const Overlap = z.strictObject({
  /** The sets this region belongs to (venn mode), by id. */
  sets: list(idStr, 3, 2),
  label: label(60).optional(),
  items: list(label(80), 8).optional(),
});
export const VennSchema = z
  .strictObject({
    title: label(120).optional(),
    /** "venn" (default): overlapping circles. "nested": sets[0] contains sets[1] contains sets[2]. */
    mode: z.enum(['venn', 'nested']).optional(),
    sets: list(SetDef, 3, 2),
    overlaps: list(Overlap, 4).optional(),
  })
  .superRefine((v, ctx) => {
    const ids = uniqueIds(
      ctx,
      v.sets.map((s) => s.id),
      'sets',
      'id',
    );
    if (v.mode === 'nested' && v.overlaps?.length)
      addIssue(ctx, ['overlaps'], 'not used in nested mode (use items on the sets)');
    const seen = new Set<string>();
    (v.overlaps ?? []).forEach((o, i) => {
      const own = new Set<string>();
      o.sets.forEach((id, k) => {
        if (!ids.has(id)) addIssue(ctx, ['overlaps', i, 'sets', k], 'must be one of the set ids');
        if (own.has(id)) addIssue(ctx, ['overlaps', i, 'sets', k], 'duplicate set in one overlap');
        own.add(id);
      });
      if (own.size > v.sets.length)
        addIssue(ctx, ['overlaps', i, 'sets'], 'more sets than the diagram has');
      const key = [...own].sort().join('\u0001');
      if (seen.has(key))
        addIssue(ctx, ['overlaps', i, 'sets'], 'this combination of sets is already described');
      seen.add(key);
    });
  });
export type Venn = z.infer<typeof VennSchema>;

interface Circle {
  x: number;
  y: number;
  r: number;
}
interface Part {
  text: string;
  size: number;
  bold: boolean;
  lines: number;
}
interface RegionDef {
  key: string;
  inSet: number[];
  outSet: number[];
  parts: Part[];
}
interface Placed {
  rect: Rect;
  blocks: Wrapped[];
  dropped: number;
}

const R_MIN = 100;
const R_MAX = 440;
const R_STEP = 10;
const STEP = 6;
const MARGIN = 5;
const WIDTHS = [240, 190, 150, 120, 95, 75];
const GAP = 3;

function circlesFor(nested: boolean, n: number, R: number): Circle[] {
  if (nested) {
    const out: Circle[] = [];
    for (let k = 0; k < n; k++) {
      const r = R * Math.pow(0.66, k);
      out.push({ x: 0, y: R - r, r });
    }
    return out;
  }
  if (n === 2)
    return [
      { x: -R / 2, y: 0, r: R },
      { x: R / 2, y: 0, r: R },
    ];
  const h = (R * Math.sqrt(3)) / 2;
  return [
    { x: -R / 2, y: -h / 3, r: R },
    { x: R / 2, y: -h / 3, r: R },
    { x: 0, y: (2 * h) / 3, r: R },
  ];
}

const inRegion = (cs: Circle[], d: RegionDef, x: number, y: number, m: number): boolean =>
  d.inSet.every((i) => Math.hypot(x - cs[i]!.x, y - cs[i]!.y) <= cs[i]!.r - m) &&
  d.outSet.every((i) => Math.hypot(x - cs[i]!.x, y - cs[i]!.y) >= cs[i]!.r + m);

function rectFits(
  cs: Circle[],
  d: RegionDef,
  cx: number,
  cy: number,
  w: number,
  h: number,
): boolean {
  const hw = w / 2;
  const hh = h / 2;
  for (const i of d.inSet) {
    const c = cs[i]!;
    const lim = (c.r - MARGIN) * (c.r - MARGIN);
    for (const sx of [-1, 1])
      for (const sy of [-1, 1]) {
        const dx = cx + sx * hw - c.x;
        const dy = cy + sy * hh - c.y;
        if (dx * dx + dy * dy > lim) return false;
      }
  }
  for (const i of d.outSet) {
    const c = cs[i]!;
    const dx = Math.max(Math.abs(cx - c.x) - hw, 0);
    const dy = Math.max(Math.abs(cy - c.y) - hh, 0);
    const lim = c.r + MARGIN;
    if (dx * dx + dy * dy < lim * lim) return false;
  }
  return true;
}

function samplesOf(cs: Circle[], d: RegionDef): { x: number; y: number }[] {
  const ins = d.inSet.map((i) => cs[i]!);
  const x0 = Math.max(...ins.map((c) => c.x - c.r));
  const x1 = Math.min(...ins.map((c) => c.x + c.r));
  const y0 = Math.max(...ins.map((c) => c.y - c.r));
  const y1 = Math.min(...ins.map((c) => c.y + c.r));
  const pts: { x: number; y: number }[] = [];
  for (let y = y0; y <= y1; y += STEP)
    for (let x = x0; x <= x1; x += STEP) if (inRegion(cs, d, x, y, MARGIN)) pts.push({ x, y });
  if (!pts.length) return pts;
  const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  // nearest to the centroid first, ties broken by position (deterministic)
  return pts.sort(
    (a, b) =>
      Math.hypot(a.x - mx, a.y - my) - Math.hypot(b.x - mx, b.y - my) || a.y - b.y || a.x - b.x,
  );
}

function layoutParts(
  parts: Part[],
  W: number,
  maxParts = parts.length,
): { blocks: Wrapped[]; w: number; h: number } {
  const blocks = parts.slice(0, maxParts).map((p) => wrap(p.text, p.size, W, p.lines, p.bold));
  return {
    blocks,
    w: Math.max(...blocks.map((b) => b.width)),
    h: blocks.reduce((a, b) => a + b.height, 0) + GAP * (blocks.length - 1),
  };
}

function place(
  cs: Circle[],
  d: RegionDef,
  pts: { x: number; y: number }[],
  truncate: boolean,
): Placed | undefined {
  const tries: { W: number; max: number }[] = [];
  for (const W of WIDTHS) tries.push({ W, max: d.parts.length });
  if (truncate)
    for (let k = d.parts.length - 1; k >= 1; k--)
      tries.push({ W: WIDTHS[WIDTHS.length - 1]!, max: k });
  for (const tr of tries) {
    const l = layoutParts(d.parts, tr.W, tr.max);
    const dropped = d.parts.length - tr.max;
    const blocks = l.blocks;
    // a layout that had to shorten text is only acceptable at the largest radius
    if (!truncate && blocks.some((b) => b.truncated)) continue;
    let h = l.h;
    if (dropped > 0) {
      const more = wrap(`+${dropped} more`, 12, tr.W, 1);
      blocks.push(more);
      h += GAP + more.height;
    }
    const w = Math.max(l.w, ...blocks.map((b) => b.width));
    for (const p of pts)
      if (rectFits(cs, d, p.x, p.y, w + 8, h + 8))
        return { rect: { x: p.x - w / 2, y: p.y - h / 2, w, h }, blocks, dropped };
  }
  return undefined;
}

export function renderVenn(spec: Venn, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const nested = spec.mode === 'nested';
  const n = spec.sets.length;
  const idx = new Map(spec.sets.map((s, i) => [s.id, i]));

  const setParts = (i: number): Part[] => [
    { text: spec.sets[i]!.label, size: 13, bold: true, lines: 3 },
    ...(spec.sets[i]!.items ?? []).map((s) => ({ text: s, size: 12, bold: false, lines: 2 })),
  ];
  const overlapParts = (mask: number[]): Part[] => {
    const key = mask.join(',');
    const o = (spec.overlaps ?? []).find(
      (x) =>
        x.sets
          .map((id) => idx.get(id)!)
          .sort((a, b) => a - b)
          .join(',') === key,
    );
    if (!o) return [];
    return [
      ...(o.label ? [{ text: o.label, size: 13, bold: true, lines: 3 }] : []),
      ...(o.items ?? []).map((s) => ({ text: s, size: 12, bold: false, lines: 2 })),
    ];
  };
  const defs: RegionDef[] = [];
  if (nested) {
    for (let k = 0; k < n; k++)
      defs.push({
        key: `n${k}`,
        inSet: Array.from({ length: k + 1 }, (_, i) => i),
        outSet: k + 1 < n ? [k + 1] : [],
        parts: setParts(k),
      });
  } else {
    for (let m = 1; m < 1 << n; m++) {
      const inSet = [...Array(n).keys()].filter((i) => (m >> i) & 1);
      defs.push({
        key: `m${m}`,
        inSet,
        outSet: [...Array(n).keys()].filter((i) => !((m >> i) & 1)),
        parts: inSet.length === 1 ? setParts(inSet[0]!) : overlapParts(inSet),
      });
    }
  }
  const active = defs.filter((d) => d.parts.length > 0);

  let R = R_MIN;
  let cs: Circle[];
  let placed: (Placed | undefined)[];
  for (;;) {
    cs = circlesFor(nested, n, R);
    const last = R + R_STEP > R_MAX; // at the largest radius, text is shortened rather than failing
    const attempt: (Placed | undefined)[] = [];
    let allFit = true;
    for (const d of active) {
      const p = place(cs, d, samplesOf(cs, d), last);
      attempt.push(p);
      if (!p || p.dropped > 0) {
        allFit = false;
        if (!last) break;
      }
    }
    placed = attempt;
    if (allFit || last) break;
    R += R_STEP;
  }

  cs.forEach((ci, i) =>
    c.circle(ci.x, ci.y, ci.r, {
      fill: slotFill(t, i),
      opacity: 0.45,
      stroke: t.nodeStroke,
      sw: 1.5,
      title: spec.sets[i]!.label,
    }),
  );
  let truncatedParts = 0;
  active.forEach((d, i) => {
    const p = placed[i];
    if (!p) {
      truncatedParts += d.parts.length;
      return;
    }
    truncatedParts += p.dropped;
    c.box(d.key, 'regions', p.rect);
    let y = p.rect.y;
    for (const b of p.blocks) {
      c.block(b, p.rect.x + p.rect.w / 2, y, { anchor: 'middle', within: p.rect });
      y += b.height + GAP;
    }
  });
  c.drawn = spec.sets.length + (spec.overlaps?.length ?? 0);
  const x0 = Math.min(...cs.map((k) => k.x - k.r));
  const x1 = Math.max(...cs.map((k) => k.x + k.r));
  c.title(spec.title, x1 - x0);
  const out = c.finish(spec.title ?? (nested ? 'Euler diagram' : 'Venn diagram'));
  return { ...out, truncatedLabels: out.truncatedLabels + truncatedParts };
}

export const VENN: KindDef<Venn> = { id: 'venn', schema: VennSchema, render: renderVenn };
