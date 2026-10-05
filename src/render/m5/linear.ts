// Array, linked lists, stack, queue, deque. Pure; worker-safe.
import type { ArrayModel, LinearModel, ListModel } from '../../ds/model.ts';
import { n } from '../svg.ts';
import { Doc, FONT, MARGIN, SMALL, boxWidth, labelOf, type Frag, type Pal } from './kit.ts';

type Data = Record<string, string | number | boolean | undefined>;

export interface CellsOpts {
  w: number;
  h: number;
  maxRowW: number;
  data?: (i: number) => Data;
  fill?: (i: number) => string | undefined;
  stroke?: (i: number) => string | undefined;
  sw?: (i: number) => number | undefined;
  dash?: (i: number) => string | undefined;
  indexLabels?: boolean;
  /** Extra space above row r (indexes from..to-1). */
  headroom?: (row: number, from: number, to: number) => number;
  /** Called after a row is drawn, with the row's top y. */
  decorate?: (row: number, y: number, from: number, to: number) => void;
}

/** A wrapped row of touching cells; returns the ids, positions and the bottom y. */
export function cellsRow(
  doc: Doc,
  texts: string[],
  x0: number,
  y0: number,
  o: CellsOpts,
): { ids: string[]; bottom: number; right: number } {
  const per = Math.max(1, Math.floor(o.maxRowW / o.w));
  const ids: string[] = [];
  let y = y0;
  let right = x0;
  for (let from = 0, row = 0; from < texts.length; from += per, row++) {
    const to = Math.min(texts.length, from + per);
    y += o.headroom?.(row, from, to) ?? 0;
    for (let i = from; i < to; i++) {
      const x = x0 + (i - from) * o.w;
      ids.push(
        doc.box({
          cls: 'cell',
          x,
          y,
          w: o.w,
          h: o.h,
          text: texts[i]!,
          fill: o.fill?.(i),
          stroke: o.stroke?.(i),
          sw: o.sw?.(i),
          dash: o.dash?.(i),
          rx: 0,
          title: texts[i]!,
          data: o.data?.(i),
        }),
      );
      if (o.indexLabels) doc.label(x + o.w / 2, y + o.h + 13, String(i), { anchor: 'middle' });
    }
    right = Math.max(right, x0 + (to - from) * o.w);
    o.decorate?.(row, y, from, to);
    y += o.h + (o.indexLabels ? 24 : 12);
  }
  return { ids, bottom: y - 8, right };
}

const down = (doc: Doc, cx: number, y: number, color: string) =>
  doc.raw(
    `<polygon class="head" points="${n(cx)},${n(y)} ${n(cx - 4)},${n(y - 7)} ${n(cx + 4)},${n(y - 7)}" fill="${color}"/>`,
    cx + 4,
    y,
  );

export function drawArray(m: ArrayModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  if (m.values.length === 0) {
    doc.label(MARGIN, MARGIN + 14, '(empty array)', { size: FONT });
    return doc.frag();
  }
  const texts = m.values.map(labelOf);
  const w = boxWidth(texts, FONT, 10, 40, 150);
  const hl = new Set(m.highlight);
  const ptrAt = (i: number) => m.pointers.filter((q) => q.index === i);
  cellsRow(doc, texts, MARGIN, MARGIN, {
    w,
    h: 30,
    maxRowW: 1400,
    indexLabels: true,
    data: (i) => ({ key: texts[i], index: i, hl: hl.has(i) ? 'true' : undefined }),
    fill: (i) => (hl.has(i) ? p.hl : undefined),
    stroke: (i) => (hl.has(i) ? p.hlStroke : undefined),
    sw: (i) => (hl.has(i) ? 2.5 : undefined),
    headroom: (_row, from, to) => {
      let k = 0;
      for (let i = from; i < to; i++) k = Math.max(k, ptrAt(i).length);
      return k ? k * 14 + 12 : 0;
    },
    decorate: (_row, y, from, to) => {
      for (let i = from; i < to; i++) {
        const cx = MARGIN + (i - from) * w + w / 2;
        ptrAt(i).forEach((q, k) => {
          doc.label(cx, y - 10 - (ptrAt(i).length - 1 - k) * 14 - 6, labelOf(q.label), {
            anchor: 'middle',
            fill: p.t.text,
          });
        });
        if (ptrAt(i).length) down(doc, cx, y - 1, p.t.edge);
      }
    },
  });
  return doc.frag();
}

const NODE_H = 32;
const PTR_W = 22;
const GAP = 38;

export function drawList(m: ListModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  const count = m.values.length;
  const circular = m.kind === 'circular-linked-list';
  const doubly = m.kind === 'doubly-linked-list';
  const x0 = MARGIN + (circular ? 14 : 0);
  if (count === 0) {
    doc.label(MARGIN, MARGIN + 14, doubly ? 'head = tail = null' : 'head = null', { size: FONT });
    return doc.frag();
  }
  const texts = m.values.map(labelOf);
  const dw = boxWidth(texts, FONT, 8, 32, 120);
  const pre = doubly ? PTR_W : 0;
  const W = pre + dw + PTR_W;
  const per = Math.max(1, Math.floor(1400 / (W + GAP)));
  const rowGap = 46;
  const top = MARGIN + 18;
  const pos = (i: number) => ({
    x: x0 + (i % per) * (W + GAP),
    y: top + Math.floor(i / per) * (NODE_H + rowGap),
  });
  const ids = texts.map(() => doc.id('n'));
  const dot = (cx: number, cy: number) =>
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="3" fill="${p.t.edge}"/>`;
  const nullMark = (cx: number, cy: number) =>
    `<text x="${n(cx)}" y="${n(cy + SMALL * 0.35)}" font-size="${SMALL}" text-anchor="middle" fill="${p.t.mutedText}">∅</text>`;
  const rows = Math.ceil(count / per);
  for (let i = 0; i < count; i++) {
    const { x, y } = pos(i);
    const cy = y + NODE_H / 2;
    const first = i === 0;
    const last = i === count - 1;
    let deco = '';
    if (doubly) deco += first ? nullMark(x + PTR_W / 2, cy) : dot(x + PTR_W / 2, cy);
    deco += last && !circular ? nullMark(x + W - PTR_W / 2, cy) : dot(x + W - PTR_W / 2, cy);
    doc.box({
      id: ids[i]!,
      x,
      y,
      w: W,
      h: NODE_H,
      text: texts[i]!,
      textSpan: [pre, pre + dw],
      parts: doubly ? [PTR_W, PTR_W + dw] : [dw],
      extraSvg: deco,
      title: texts[i]!,
      data: { key: texts[i], index: i },
    });
  }
  const head = pos(0);
  doc.label(head.x + W / 2, head.y - 8, 'head', { anchor: 'middle', fill: p.t.text });
  if (doubly) {
    const t = pos(count - 1);
    if (count > 1) doc.label(t.x + W / 2, t.y - 8, 'tail', { anchor: 'middle', fill: p.t.text });
  }
  const link = (a: number, b: number) => {
    const A = pos(a);
    const B = pos(b);
    if (a % per !== per - 1 || Math.floor(a / per) === Math.floor(b / per)) {
      // same row (b = a + 1)
      const ny = A.y + NODE_H / 2 + (doubly ? -5 : 0);
      doc.line(ids[a]!, ids[b]!, A.x + W, ny, B.x, ny, { rel: 'next' });
      if (doubly) {
        const py = A.y + NODE_H / 2 + 5;
        doc.line(ids[b]!, ids[a]!, B.x, py, A.x + W, py, { rel: 'prev' });
      }
      return;
    }
    // wrap: elbow from the bottom of the row's last node to the top of the next row's first node
    const yb = A.y + NODE_H;
    const ym = yb + rowGap / 2 - 4;
    const xs = A.x + W - 10;
    const xe = B.x + 10;
    doc.edge({
      from: ids[a]!,
      to: ids[b]!,
      rel: 'next',
      d: `M${n(xs)} ${n(yb)}V${n(ym)}H${n(xe)}V${n(B.y)}`,
      head: { x: xe, y: B.y, dx: 0, dy: 1 },
    });
    if (doubly) {
      const xs2 = A.x + W - 4;
      const xe2 = B.x + 22;
      const ym2 = ym + 8;
      doc.edge({
        from: ids[b]!,
        to: ids[a]!,
        rel: 'prev',
        d: `M${n(xe2)} ${n(B.y)}V${n(ym2)}H${n(xs2)}V${n(yb)}`,
        head: { x: xs2, y: yb, dx: 0, dy: -1 },
      });
    }
  };
  for (let i = 0; i + 1 < count; i++) link(i, i + 1);
  if (circular) {
    const T = pos(count - 1);
    const H = pos(0);
    const bottomY = top + (rows - 1) * (NODE_H + rowGap) + NODE_H + 22;
    const tx = T.x + W - PTR_W / 2;
    const hy = H.y + NODE_H / 2;
    doc.edge({
      from: ids[count - 1]!,
      to: ids[0]!,
      rel: 'tail-head',
      d: `M${n(tx)} ${n(T.y + NODE_H)}V${n(bottomY)}H${n(7)}V${n(hy)}H${n(H.x)}`,
      head: { x: H.x, y: hy, dx: 1, dy: 0 },
    });
    doc.ext(tx, bottomY);
  }
  return doc.frag();
}

export function drawLinear(m: LinearModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  const count = m.values.length;
  if (count === 0) {
    doc.label(MARGIN, MARGIN + 14, `(empty ${m.kind})`, { size: FONT });
    return doc.frag();
  }
  const texts = m.values.map(labelOf);
  if (m.kind === 'stack') {
    const w = boxWidth(texts, FONT, 10, 64, 200);
    const h = 30;
    const x = MARGIN + 54;
    const y0 = MARGIN + 6;
    for (let i = count - 1; i >= 0; i--)
      doc.box({
        cls: 'cell',
        x,
        y: y0 + (count - 1 - i) * h,
        w,
        h,
        text: texts[i]!,
        rx: 0,
        title: texts[i]!,
        data: { key: texts[i], index: i },
        ...(i === count - 1 ? { fill: p.range } : {}),
      });
    doc.label(x - 8, y0 + h / 2 + 4, 'top', { anchor: 'end', fill: p.t.text });
    doc.label(x - 8, y0 + count * h - h / 2 + 4, 'bottom', { anchor: 'end' });
    return doc.frag();
  }
  const w = boxWidth(texts, FONT, 10, 44, 150);
  const per = Math.max(1, Math.floor(1400 / w));
  const lastRowFrom = Math.floor((count - 1) / per) * per;
  const tag = (i: number, from: number, y: number, text: string) =>
    doc.label(MARGIN + (i - from) * w + w / 2, y - 12, text, { anchor: 'middle', fill: p.t.text });
  cellsRow(doc, texts, MARGIN, MARGIN, {
    w,
    h: 30,
    maxRowW: 1400,
    indexLabels: true,
    data: (i) => ({ key: texts[i], index: i }),
    headroom: () => 22,
    decorate: (_row, y, from, to) => {
      if (from === 0) tag(0, 0, y, 'front');
      if (to === count && from === lastRowFrom)
        tag(count - 1, from, y + (count === 1 ? -12 : 0), 'back');
    },
  });
  return doc.frag();
}
