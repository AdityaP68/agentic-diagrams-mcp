// Frame drawers for the algorithm traces. Each returns one fragment per (selected) frame. Pure; worker-safe.
import type {
  BfsDfsModel,
  CallStackModel,
  DpModel,
  RecursionModel,
  SortModel,
} from '../../ds/trace/types.ts';
import { measureText } from '../font.ts';
import { n } from '../svg.ts';
import { circleLayout, drawGraphBody } from './graphs.ts';
import {
  Doc,
  FONT,
  MARGIN,
  SMALL,
  boxWidth,
  fit,
  layoutExtent,
  safeText,
  textOf,
  type Frag,
  type Pal,
} from './kit.ts';

export interface FrameFrag {
  index: number;
  caption: string;
  frag: Frag;
}

export function drawBfsDfs(m: BfsDfsModel, p: Pal): FrameFrag[] {
  const names = m.nodes.map(textOf);
  const w = boxWidth(names, FONT, 12, 40, 140);
  const h = 30;
  const lay = circleLayout(names.length, w, h);
  const ox = MARGIN + lay.radius + w / 2;
  const oy = MARGIN + 36 + lay.radius + h / 2;
  const panelY = oy + lay.radius + h / 2 + 26;
  const minW = Math.max(ox + lay.radius + w / 2 + MARGIN, 240);
  return m.frames.map((f) => {
    const doc = new Doc(p, `f${f.index}-`);
    const order = new Map<number, number>();
    f.visited.forEach((v, k) => order.set(v, k + 1));
    const front = new Set(f.frontier);
    const tree = new Set<string>();
    for (const [a, b] of f.treeEdges) {
      tree.add(`${a}>${b}`);
      if (!m.directed) tree.add(`${b}>${a}`);
    }
    const stateOf = (v: number) =>
      v === f.current
        ? 'current'
        : order.has(v)
          ? 'visited'
          : front.has(v)
            ? 'frontier'
            : 'unvisited';
    drawGraphBody(doc, {
      names,
      edges: m.edges,
      directed: m.directed,
      w,
      h,
      cx: lay.cx.map((x) => ox + x),
      cy: lay.cy.map((y) => oy + y),
      node: (v) => {
        const st = stateOf(v);
        return {
          fill:
            st === 'current'
              ? p.hl
              : st === 'visited'
                ? p.sorted
                : st === 'frontier'
                  ? p.range
                  : undefined,
          stroke: st === 'current' ? p.hlStroke : undefined,
          sw: st === 'current' ? 3 : undefined,
          dash: st === 'frontier' ? '4 2' : undefined,
          data: { state: st, order: order.get(v) },
        };
      },
      edge: (k) => {
        const e = m.edges[k]!;
        return tree.has(`${e.from}>${e.to}`) ? { sw: 3, color: p.t.text } : {};
      },
    });
    order.forEach((k, v) =>
      doc.label(ox + lay.cx[v]! + w / 2, oy + lay.cy[v]! - h / 2 - 3, `#${k}`, {
        anchor: 'end',
        fill: p.t.text,
      }),
    );
    const list = f.frontier.map((v) => names[v]!).join(m.traversal === 'dfs' ? ' > ' : ', ');
    const head = m.traversal === 'dfs' ? 'path' : 'queue';
    doc.label(MARGIN, panelY, fit(`${head}: ${list || '(empty)'}`, SMALL, minW - 2 * MARGIN), {
      fill: p.t.text,
    });
    doc.ext(minW - MARGIN, panelY + 6);
    return { index: f.index, caption: f.caption, frag: doc.frag() };
  });
}

export function drawRecursion(m: RecursionModel, p: Pal): FrameFrag[] {
  const calls = m.calls;
  const label = (i: number) => `${calls[i]!.name}(${calls[i]!.args})`;
  const result = (i: number) => `→ ${calls[i]!.result}${calls[i]!.hit ? ' (memo)' : ''}`;
  const widths = calls.map((_, i) =>
    boxWidth([textOf(label(i)), textOf(result(i))], FONT, 10, 56, 190),
  );
  const H = 40;
  const lay = layoutExtent(
    calls.map((c) => c.children),
    widths,
    [0],
    12,
    H + 24,
  );
  return m.frames.map((f) => {
    const doc = new Doc(p, `f${f.index}-`);
    const done = new Set(f.done);
    const ids = Array.from({ length: f.current + 1 }, () => doc.id('n'));
    const X = (i: number) => MARGIN + lay.cx[i]!;
    const Y = (i: number) => MARGIN + lay.cy[i]!;
    for (let i = 1; i <= f.current; i++) {
      const par = calls[i]!.parent;
      doc.line(ids[par]!, ids[i]!, X(par), Y(par) + H, X(i), Y(i), { rel: 'child' }, false);
    }
    for (let i = 0; i <= f.current; i++) {
      const cur = i === f.current;
      const st = cur ? 'current' : done.has(i) ? 'done' : 'waiting';
      const c = calls[i]!;
      doc.box({
        id: ids[i]!,
        x: X(i) - widths[i]! / 2,
        y: Y(i),
        w: widths[i]!,
        h: H,
        lines: [
          { text: textOf(label(i)) },
          {
            text: done.has(i) ? result(i) : '…',
            size: SMALL,
            fill: p.t.mutedText,
          },
        ],
        fill: cur ? p.hl : c.hit ? p.muted : undefined,
        stroke: cur ? p.hlStroke : undefined,
        sw: cur ? 3 : undefined,
        dash: st === 'waiting' || c.hit ? '4 2' : undefined,
        title: `${textOf(label(i))} ${done.has(i) ? result(i) : '(running)'}`,
        data: {
          call: i,
          key: textOf(label(i)),
          parent: calls[i]!.parent >= 0 ? ids[calls[i]!.parent] : undefined,
          state: st,
          hit: c.hit ? 'true' : undefined,
        },
      });
    }
    doc.ext(MARGIN + lay.width, MARGIN + lay.height + H);
    return { index: f.index, caption: f.caption, frag: doc.frag() };
  });
}

export function drawDp(m: DpModel, p: Pal): FrameFrag[] {
  const rows = m.table.length;
  const cols = m.table[0]!.length;
  const rl = m.rowLabels.map(safeText);
  const cl = m.colLabels.map(safeText);
  const cw = boxWidth(
    [...m.table.flat().map(String), ...cl.map((s) => s.slice(0, 3))],
    FONT,
    8,
    32,
    80,
  );
  const ch = 28;
  const rowLabelW = Math.min(150, Math.ceil(Math.max(...rl.map((s) => measureText(s, SMALL)))) + 8);
  const x0 = MARGIN + rowLabelW + 8;
  const y0 = MARGIN + 24;
  const path = new Set(m.path.map(([i, j]) => `${i},${j}`));
  return m.frames.map((f) => {
    const doc = new Doc(p, `f${f.index}-`);
    const deps = new Set(f.deps.map(([i, j]) => `${i},${j}`));
    cl.forEach((s, j) =>
      doc.label(x0 + j * cw + cw / 2, y0 - 8, fit(s, SMALL, cw - 4), {
        anchor: 'middle',
        fill: p.t.text,
      }),
    );
    rl.forEach((s, i) =>
      doc.label(x0 - 8, y0 + i * ch + ch / 2 + 4, fit(s, SMALL, rowLabelW), {
        anchor: 'end',
        fill: p.t.text,
      }),
    );
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const boundary = i === 0 || j === 0;
        const idx = (i - 1) * (cols - 1) + (j - 1);
        const filled = boundary || idx < f.filled;
        const key = `${i},${j}`;
        let st: string;
        if (boundary) st = 'boundary';
        else if (f.cell && f.cell[0] === i && f.cell[1] === j) st = 'current';
        else if (deps.has(key)) st = 'dep';
        else if (f.showPath && path.has(key)) st = 'path';
        else st = filled ? 'done' : 'empty';
        // the traceback starts at the last cell, so on the final frame every non-boundary path cell is "path"
        if (f.showPath && path.has(key) && !boundary) st = 'path';
        const fill =
          st === 'boundary'
            ? p.head
            : st === 'current'
              ? p.hl
              : st === 'dep'
                ? p.dep
                : st === 'path'
                  ? p.path
                  : st === 'empty'
                    ? p.muted
                    : undefined;
        doc.box({
          cls: 'cell',
          x: x0 + j * cw,
          y: y0 + i * ch,
          w: cw,
          h: ch,
          text: filled ? String(m.table[i]![j]) : '',
          rx: 0,
          fill,
          stroke: st === 'current' ? p.hlStroke : undefined,
          sw: st === 'current' ? 3 : st === 'path' ? 2.5 : undefined,
          dash: st === 'dep' ? '4 2' : undefined,
          title: `(${i}, ${j})${filled ? ` = ${m.table[i]![j]}` : ''}`,
          data: { row: i, col: j, key: filled ? String(m.table[i]![j]) : '', state: st },
        });
      }
    return { index: f.index, caption: f.caption, frag: doc.frag() };
  });
}

export function drawSorting(m: SortModel, p: Pal): FrameFrag[] {
  const all = m.frames.flatMap((f) => f.values.map(String));
  const cw = boxWidth(all, FONT, 8, 36, 90);
  const ch = 28;
  const barMax = 70;
  const vals = m.frames.flatMap((f) => f.values);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const x0 = MARGIN;
  const cellY = MARGIN + barMax + 6;
  return m.frames.map((f) => {
    const doc = new Doc(p, `f${f.index}-`);
    const sorted = new Set(f.sorted);
    const swap = new Set(f.swap);
    f.values.forEach((v, i) => {
      const allDone = f.sorted.length === f.values.length;
      const st = allDone
        ? 'sorted'
        : i === f.pivot
          ? 'pivot'
          : swap.has(i)
            ? 'swap'
            : sorted.has(i)
              ? 'sorted'
              : f.range && i >= f.range[0] && i <= f.range[1]
                ? 'range'
                : 'normal';
      const bar = 10 + ((v - lo) / (hi - lo || 1)) * (barMax - 10);
      const fill =
        st === 'pivot'
          ? p.pivot
          : st === 'swap'
            ? p.hl
            : st === 'sorted'
              ? p.sorted
              : st === 'range'
                ? p.range
                : undefined;
      const x = x0 + i * cw;
      doc.box({
        cls: 'cell',
        x,
        y: cellY,
        w: cw,
        h: ch,
        text: String(v),
        rx: 0,
        fill,
        stroke: st === 'swap' ? p.hlStroke : undefined,
        sw: st === 'swap' || st === 'pivot' ? 2.5 : undefined,
        dash: st === 'pivot' ? '4 2' : undefined,
        title: `index ${i}: ${v} (${st})`,
        data: { index: i, key: String(v), state: st },
        extraSvg: `<rect class="bar" x="${n(x + 4)}" y="${n(cellY - 3 - bar)}" width="${n(cw - 8)}" height="${n(bar)}" fill="${p.bar}"/>`,
      });
      doc.label(x + cw / 2, cellY + ch + 13, String(i), { anchor: 'middle' });
    });
    if (f.range) {
      const a = x0 + f.range[0] * cw + 2;
      const b = x0 + (f.range[1] + 1) * cw - 2;
      doc.raw(
        `<line class="range" x1="${n(a)}" y1="${n(cellY + ch + 22)}" x2="${n(b)}" y2="${n(cellY + ch + 22)}" stroke="${p.t.edge}" stroke-width="2"/>`,
        b,
        cellY + ch + 24,
      );
    }
    doc.ext(x0 + Math.max(f.values.length * cw, 200), cellY + ch + 24);
    return { index: f.index, caption: f.caption, frag: doc.frag() };
  });
}

export function drawCallStack(m: CallStackModel, p: Pal): FrameFrag[] {
  const labels = m.frames.flatMap((f) => f.stack.map((r) => textOf(r.label)));
  const w = boxWidth(labels, FONT, 10, 110, 360);
  const h = 26;
  const depth = Math.max(1, ...m.frames.map((f) => f.stack.length));
  const x0 = MARGIN + 44;
  return m.frames.map((f) => {
    const doc = new Doc(p, `f${f.index}-`);
    const d = f.stack.length;
    if (d === 0)
      doc.label(x0, MARGIN + (depth - 1) * h + h / 2 + 4, '(empty stack)', { size: FONT });
    f.stack.forEach((r, i) => {
      const y = MARGIN + (depth - 1 - i) * h;
      doc.box({
        cls: 'cell',
        x: x0,
        y,
        w,
        h,
        text: textOf(r.label),
        rx: 0,
        fill: i === d - 1 ? (f.op === 'call' ? p.hl : p.range) : undefined,
        title: textOf(r.label),
        data: { depth: i, key: textOf(r.label) },
      });
    });
    if (d > 0)
      doc.label(x0 - 8, MARGIN + (depth - d) * h + h / 2 + 4, 'top', {
        anchor: 'end',
        fill: p.t.text,
      });
    doc.ext(x0 + w, MARGIN + depth * h);
    return { index: f.index, caption: f.caption, frag: doc.frag() };
  });
}
