// Layer stack: full-width rows (one box or several side by side), even gaps, centered arrows between rows, an
// optional side panel and a loop-back arrow. A fixed grid, no layout engine: the caller states what each row holds
// and the spacing and alignment are always the same. Plan: docs/plans/layer-stack.md.
import { z } from 'zod';
import {
  Canvas,
  FONT,
  addIssue,
  label,
  list,
  tw,
  idStr,
  showText,
  wrap,
  type DiagramSvg,
  type KindDef,
  type Rect,
  type ThemeName,
  type Wrapped,
} from './common.ts';

const BoxSchema = z.strictObject({
  id: idStr.optional(),
  title: label(120),
  text: label(240).optional(),
  tone: z.enum(['normal', 'accent', 'optional', 'muted']).optional(),
  span: z.number().int().min(1).max(12).optional(),
});
const RowSchema = z.union([BoxSchema, list(BoxSchema, 6, 1)]);
const SideSchema = z.strictObject({
  title: label(60),
  text: label(120).optional(),
  items: list(label(120), 16).optional(),
  position: z.enum(['left', 'right']).optional(),
});
const LoopSchema = z.strictObject({ from: idStr, to: idStr, label: label(40).optional() });

export const LayerStackSchema = z
  .strictObject({
    title: label(120).optional(),
    rows: list(RowSchema, 40, 1),
    side: SideSchema.optional(),
    loopBack: LoopSchema.optional(),
    arrows: z.boolean().optional(),
    width: z.number().int().min(480).max(1600).optional(),
  })
  .superRefine((s, ctx) => {
    // ids are checked here, not with uniqueIds: the issue path names the row (and the box when the row is a list)
    const seen = new Set<string>();
    const rowOf = new Map<string, number>();
    s.rows.forEach((r, ri) => {
      const list = Array.isArray(r);
      (list ? r : [r]).forEach((b, bi) => {
        if (b.id === undefined) return;
        if (seen.has(b.id))
          addIssue(
            ctx,
            list ? ['rows', ri, bi, 'id'] : ['rows', ri, 'id'],
            `duplicate id "${showText(b.id, 40)}"`,
          );
        seen.add(b.id);
        if (!rowOf.has(b.id)) rowOf.set(b.id, ri);
      });
    });
    // a span weight must not squeeze a box below what its padding and one short word need
    s.rows.forEach((r, ri) => {
      if (!Array.isArray(r)) return;
      if (boxWidths(r, s.width ?? 720).some((w) => w < MIN_BOX_W))
        addIssue(
          ctx,
          ['rows', ri],
          `a box is narrower than ${MIN_BOX_W}px at width ${s.width ?? 720}: lower the spans of the other boxes or raise width`,
        );
    });
    if (!s.loopBack) return;
    for (const end of ['from', 'to'] as const)
      if (!seen.has(s.loopBack[end]))
        addIssue(ctx, ['loopBack', end], 'must be the id of a box in rows');
    if (rowOf.get(s.loopBack.from) === rowOf.get(s.loopBack.to) && seen.has(s.loopBack.from))
      addIssue(ctx, ['loopBack', 'to'], 'must be in a different row than loopBack.from');
  });
export type LayerStack = z.infer<typeof LayerStackSchema>;
type Box = z.infer<typeof BoxSchema>;

const GAP_X = 16;
const ROW_GAP = 40;
const PAD = 14;
const PANEL_GAP = 24;
const PANEL_W = 220;
const SUB = 12;
const LOOP_MIN = 56;
const MIN_H = 44;
const MIN_BOX_W = 2 * PAD + 40;
const grid = (v: number): number => Math.ceil(v / 4) * 4;

/** Box widths of a row of `row.length` boxes in a stack `W` wide: span weights, cumulative rounding, gaps removed. */
function boxWidths(row: { span?: number }[], W: number): number[] {
  const total = row.reduce((a, b) => a + (b.span ?? 1), 0);
  const avail = W - GAP_X * (row.length - 1);
  let acc = 0;
  let prev = 0;
  return row.map((b) => {
    acc += b.span ?? 1;
    const edge = Math.round((avail * acc) / total);
    const w = edge - prev;
    prev = edge;
    return w;
  });
}

interface Placed {
  rect: Rect;
  box: Box;
  head: Wrapped;
  sub?: Wrapped;
}

export function renderLayerStack(spec: LayerStack, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const W = spec.width ?? 720;
  const rows = spec.rows.map((r) => (Array.isArray(r) ? r : [r]));

  const loopW = spec.loopBack
    ? Math.max(LOOP_MIN, spec.loopBack.label ? Math.ceil(tw(spec.loopBack.label, SUB)) + 24 : 0)
    : 0;
  const panelLeft = spec.side?.position === 'left';
  const x0 = spec.side && panelLeft ? PANEL_W + PANEL_GAP : 0;

  // rows: widths by span weight (cumulative rounding so the last edge is exactly W), heights by wrapped text
  const placed: Placed[][] = [];
  let y = 0;
  const rowTop: number[] = [];
  const rowH: number[] = [];
  rows.forEach((row) => {
    const total = row.reduce((a, b) => a + (b.span ?? 1), 0);
    const avail = W - GAP_X * (row.length - 1);
    let acc = 0;
    let left = x0;
    const items: Placed[] = [];
    row.forEach((b) => {
      acc += b.span ?? 1;
      const right = x0 + Math.round((avail * acc) / total) + GAP_X * items.length;
      const w = right - left;
      const inner = w - 2 * PAD;
      const head = wrap(b.title, FONT, inner, 3, true);
      const sub = b.text ? wrap(b.text, SUB, inner, 4) : undefined;
      items.push({
        rect: { x: left, y: 0, w, h: 0 },
        box: b,
        head,
        ...(sub ? { sub } : {}),
      });
      left = right + GAP_X;
    });
    const h = Math.max(
      MIN_H,
      ...items.map((p) => grid(2 * PAD + p.head.height + (p.sub ? p.sub.height + 4 : 0))),
    );
    for (const p of items) {
      p.rect.y = y;
      p.rect.h = h;
    }
    rowTop.push(y);
    rowH.push(h);
    placed.push(items);
    y += h + ROW_GAP;
  });
  const stackH = y - ROW_GAP;

  // boxes
  placed.forEach((items, ri) =>
    items.forEach((p, bi) => {
      const tone = p.box.tone ?? 'normal';
      c.rect(p.rect, {
        fill: t.kindFills[0]!,
        stroke: tone === 'accent' ? t.accent : t.nodeStroke,
        sw: tone === 'accent' ? 2.25 : 1.25,
        rx: 8,
        ...(tone === 'optional' ? { dash: '6 4' } : {}),
        id: `box:${ri}:${bi}`,
        group: 'rows',
        title: p.box.text ? `${p.box.title}: ${p.box.text}` : p.box.title,
      });
      c.drawn++;
      const within = {
        x: p.rect.x + PAD,
        y: p.rect.y,
        w: p.rect.w - 2 * PAD,
        h: p.rect.h,
      };
      const cx = p.rect.x + p.rect.w / 2;
      const total = p.head.height + (p.sub ? p.sub.height + 4 : 0);
      let ty = p.rect.y + (p.rect.h - total) / 2;
      ty = c.block(p.head, cx, ty, {
        anchor: 'middle',
        within,
        fill: tone === 'muted' ? t.mutedText : t.text,
      });
      if (p.sub) c.block(p.sub, cx, ty + 4, { anchor: 'middle', within, fill: t.mutedText });
    }),
  );

  // arrows between consecutive rows: sources drop to a bus, targets rise from it; aligned pairs go straight
  const stroke = { stroke: t.edge, sw: 1.25 };
  if (spec.arrows !== false)
    for (let r = 0; r + 1 < placed.length; r++) {
      const src = placed[r]!.filter((p) => p.box.tone !== 'optional');
      const dst = placed[r + 1]!;
      if (!src.length) continue;
      const yb = rowTop[r]! + rowH[r]!;
      const yt = rowTop[r + 1]!;
      const mid = (yb + yt) / 2;
      const sx = src.map((p) => p.rect.x + p.rect.w / 2);
      const tx = dst.map((p) => p.rect.x + p.rect.w / 2);
      const straight = sx.length === tx.length && sx.every((x, i) => Math.abs(x - tx[i]!) < 1);
      dst.forEach((p, j) => {
        const dash = p.box.tone === 'optional' ? { dash: '4 3' } : {};
        if (straight) c.line(tx[j]!, yb, tx[j]!, yt - 9, { ...stroke, ...dash });
        else c.line(tx[j]!, mid, tx[j]!, yt - 9, { ...stroke, ...dash });
        c.arrowHead(tx[j]!, yt, Math.PI / 2, true, t.edge);
      });
      if (!straight) {
        sx.forEach((x) => c.line(x, yb, x, mid, stroke));
        const all = [...sx, ...tx];
        const lo = Math.min(...all);
        const hi = Math.max(...all);
        if (hi > lo) c.line(lo, mid, hi, mid, stroke);
      }
    }

  // loop back: out of the right side of one row, up the gutter, into the right side of another row
  const right = x0 + W;
  if (spec.loopBack) {
    const rowOf = new Map<string, number>();
    spec.rows.forEach((r, ri) =>
      (Array.isArray(r) ? r : [r]).forEach((b) => {
        if (b.id !== undefined) rowOf.set(b.id, ri);
      }),
    );
    const a = rowOf.get(spec.loopBack.from)!;
    const b = rowOf.get(spec.loopBack.to)!;
    const ya = rowTop[a]! + rowH[a]! / 2;
    const yb = rowTop[b]! + rowH[b]! / 2;
    const gx = right + loopW / 2;
    const d = `M${right} ${ya}H${gx}V${yb}H${right + 9}`;
    c.path(d, { x: right, y: Math.min(ya, yb), w: loopW / 2, h: Math.abs(ya - yb) }, stroke);
    c.arrowHead(right, yb, Math.PI, true, t.edge);
    if (spec.loopBack.label) {
      const lw = Math.ceil(tw(spec.loopBack.label, SUB)) + 8;
      const ly = (ya + yb) / 2;
      c.rect({ x: gx - lw / 2, y: ly - 10, w: lw, h: 20 }, { fill: t.bg });
      c.text(spec.loopBack.label, gx, ly + 4, { anchor: 'middle', size: SUB, fill: t.mutedText });
    }
  }

  // side panel: as tall as the stack (taller when its own text needs it)
  if (spec.side) {
    const px = panelLeft ? 0 : right + loopW + PANEL_GAP;
    const inner = PANEL_W - 2 * PAD;
    const head = wrap(spec.side.title, FONT, inner, 2, true);
    const sub = spec.side.text ? wrap(spec.side.text, SUB, inner, 3) : undefined;
    const items = (spec.side.items ?? []).map((s) => wrap(s, SUB, inner, 2));
    const content =
      2 * PAD +
      head.height +
      (sub ? sub.height + 4 : 0) +
      (items.length ? 12 + items.reduce((a, w) => a + w.height, 0) + 8 * (items.length - 1) : 0);
    const h = Math.max(stackH, grid(content));
    const rect = { x: px, y: 0, w: PANEL_W, h };
    c.rect(rect, {
      fill: t.clusterFill,
      stroke: t.clusterStroke,
      sw: 1.25,
      rx: 8,
      id: 'panel',
      group: 'panel',
    });
    const within = { x: px + PAD, y: 0, w: inner, h };
    let ty = PAD;
    ty = c.block(head, px + PAD, ty, { within });
    if (sub) ty = c.block(sub, px + PAD, ty + 4, { within, fill: t.mutedText });
    if (items.length) {
      ty += 12;
      for (const w of items) ty = c.block(w, px + PAD, ty, { within }) + 8;
    }
  }

  const totalW = (spec.side ? PANEL_W + PANEL_GAP : 0) + W + loopW;
  c.title(spec.title, totalW);
  return c.finish(spec.title ?? 'Layer stack');
}

export const LAYER_STACK: KindDef<LayerStack> = {
  id: 'layer-stack',
  schema: LayerStackSchema,
  render: renderLayerStack,
};
