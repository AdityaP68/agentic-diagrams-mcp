// Tree-shaped structures: BST/AVL/red-black, heap, segment tree, trie, B-tree. Pure; worker-safe.
import type { BTreeModel, HeapModel, SegModel, TreeModel, TrieModel } from '../../ds/model.ts';
import {
  Doc,
  FONT,
  MARGIN,
  SMALL,
  boxWidth,
  labelOf,
  layoutBinary,
  layoutExtent,
  type Frag,
  type Pal,
  type TextLine,
} from './kit.ts';
import { cellsRow } from './linear.ts';

interface BinSpec {
  left: number[];
  right: number[];
  root: number;
  w: number;
  h: number;
  /** Per node: drawing options. */
  style: (i: number) => {
    lines: TextLine[];
    fill?: string;
    stroke?: string;
    dash?: string;
    textFill?: string;
    sw?: number;
    data: Record<string, string | number | boolean | undefined>;
    title: string;
    extra?: string;
  };
}

/** Draw a binary tree with the in-order slot layout at (ox, oy); returns node ids and the bottom y. */
function drawBinary(
  doc: Doc,
  s: BinSpec,
  ox: number,
  oy: number,
): { ids: string[]; bottom: number; width: number } {
  const count = s.left.length;
  if (count === 0 || s.root < 0) return { ids: [], bottom: oy, width: 0 };
  const slot = (s.w + 14) / 2;
  const lay = layoutBinary(s.left, s.right, s.root, slot, s.h + 26);
  const ids = Array.from({ length: count }, () => doc.id('n'));
  const parent = new Array<number>(count).fill(-1);
  const side = new Array<string>(count).fill('');
  for (let i = 0; i < count; i++) {
    if (s.left[i]! >= 0) {
      parent[s.left[i]!] = i;
      side[s.left[i]!] = 'L';
    }
    if (s.right[i]! >= 0) {
      parent[s.right[i]!] = i;
      side[s.right[i]!] = 'R';
    }
  }
  const X = (i: number) => ox + s.w / 2 + lay.cx[i]!;
  const Y = (i: number) => oy + s.h / 2 + lay.cy[i]!;
  for (let i = 0; i < count; i++) {
    if (parent[i]! < 0) continue;
    const p = parent[i]!;
    doc.line(ids[p]!, ids[i]!, X(p), Y(p) + s.h / 2, X(i), Y(i) - s.h / 2, { rel: 'child' }, false);
  }
  for (let i = 0; i < count; i++) {
    const st = s.style(i);
    doc.box({
      id: ids[i]!,
      extra: st.extra,
      x: X(i) - s.w / 2,
      y: Y(i) - s.h / 2,
      w: s.w,
      h: s.h,
      lines: st.lines,
      fill: st.fill,
      stroke: st.stroke,
      dash: st.dash,
      textFill: st.textFill,
      sw: st.sw,
      title: st.title,
      data: {
        ...st.data,
        parent: parent[i]! >= 0 ? ids[parent[i]!] : undefined,
        side: side[i] || undefined,
      },
    });
  }
  return { ids, bottom: oy + lay.height + s.h, width: lay.width + s.w };
}

export function drawTree(m: TreeModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  if (m.nodes.length === 0) {
    doc.label(MARGIN, MARGIN + 14, '(empty tree)', { size: FONT });
    return doc.frag();
  }
  const texts = m.nodes.map((nd) => labelOf(nd.key));
  const avl = m.kind === 'avl-tree';
  const w = boxWidth(texts, FONT, 10, 36, 150);
  const h = avl ? 40 : 30;
  const heights = m.nodes.map((nd) => nd.h ?? 0);
  const bal = (i: number) => {
    const nd = m.nodes[i]!;
    return (nd.left >= 0 ? heights[nd.left]! : 0) - (nd.right >= 0 ? heights[nd.right]! : 0);
  };
  drawBinary(
    doc,
    {
      left: m.nodes.map((x) => x.left),
      right: m.nodes.map((x) => x.right),
      root: m.root,
      w,
      h,
      style: (i) => {
        const nd = m.nodes[i]!;
        const base = { lines: [{ text: texts[i]! }] as TextLine[], title: texts[i]! };
        if (m.kind === 'red-black-tree') {
          const red = nd.red === true;
          return {
            ...base,
            extra: red ? 'red' : 'black',
            fill: red ? p.redFill : p.blackFill,
            stroke: red ? p.redStroke : p.t.nodeStroke,
            dash: red ? '4 2' : undefined,
            sw: red ? 2 : 1.5,
            textFill: red ? p.t.text : p.blackText,
            data: { key: texts[i], index: i, color: red ? 'red' : 'black' },
          };
        }
        if (avl)
          return {
            ...base,
            lines: [
              { text: texts[i]! },
              { text: `h${heights[i]} b${bal(i)}`, size: SMALL, fill: p.t.mutedText },
            ],
            data: { key: texts[i], index: i, height: heights[i], balance: bal(i) },
          };
        return { ...base, data: { key: texts[i], index: i } };
      },
    },
    MARGIN,
    MARGIN,
  );
  return doc.frag();
}

export function drawHeap(m: HeapModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  const count = m.values.length;
  if (count === 0) {
    doc.label(MARGIN, MARGIN + 14, `(empty ${m.type}-heap)`, { size: FONT });
    return doc.frag();
  }
  const texts = m.values.map(labelOf);
  const w = boxWidth(texts, FONT, 10, 36, 150);
  const left = m.values.map((_, i) => (2 * i + 1 < count ? 2 * i + 1 : -1));
  const right = m.values.map((_, i) => (2 * i + 2 < count ? 2 * i + 2 : -1));
  const t = drawBinary(
    doc,
    {
      left,
      right,
      root: 0,
      w,
      h: 30,
      style: (i) => ({
        lines: [{ text: texts[i]! }],
        title: texts[i]!,
        data: { key: texts[i], index: i },
      }),
    },
    MARGIN,
    MARGIN,
  );
  doc.label(MARGIN, t.bottom + 28, `${m.type}-heap array`, { size: SMALL });
  cellsRow(doc, texts, MARGIN, t.bottom + 36, {
    w,
    h: 28,
    maxRowW: Math.max(t.width, 640),
    data: (i) => ({ key: texts[i], index: i }),
    indexLabels: true,
  });
  return doc.frag();
}

export function drawSegTree(m: SegModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  const vals = m.nodes.map((nd) => String(nd.value));
  const rng = m.nodes.map((nd) => (nd.l === nd.r ? `[${nd.l}]` : `[${nd.l}..${nd.r}]`));
  const w = boxWidth([...vals, ...rng], FONT, 10, 48, 150);
  const hl = new Set(m.highlight);
  drawBinary(
    doc,
    {
      left: m.nodes.map((x) => x.left),
      right: m.nodes.map((x) => x.right),
      root: m.root,
      w,
      h: 40,
      style: (i) => {
        const nd = m.nodes[i]!;
        const on = hl.has(i);
        return {
          lines: [{ text: vals[i]! }, { text: rng[i]!, size: SMALL, fill: p.t.mutedText }],
          title: `${m.op} ${rng[i]} = ${vals[i]}`,
          fill: on ? p.hl : undefined,
          stroke: on ? p.hlStroke : undefined,
          sw: on ? 2.5 : 1.5,
          data: { key: vals[i], l: nd.l, r: nd.r, value: nd.value, hl: on ? 'true' : 'false' },
        };
      },
    },
    MARGIN,
    MARGIN,
  );
  return doc.frag();
}

export function drawTrie(m: TrieModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  const count = m.nodes.length;
  const texts = m.nodes.map((nd, i) => (i === 0 ? 'root' : labelOf(nd.ch)));
  const widths = texts.map((tx, i) => (i === 0 ? 44 : boxWidth([tx], FONT, 8, 30, 44)));
  const H = 30;
  const lay = layoutExtent(
    m.nodes.map((nd) => nd.children),
    widths,
    [0],
    12,
    H + 26,
  );
  const ids = Array.from({ length: count }, () => doc.id('n'));
  const parent = new Array<number>(count).fill(-1);
  const prefixes = new Array<string>(count).fill('');
  m.nodes.forEach((nd, i) => {
    for (const c of nd.children) {
      parent[c] = i;
      prefixes[c] = prefixes[i] + m.nodes[c]!.ch;
    }
  });
  const X = (i: number) => MARGIN + lay.cx[i]!;
  const Y = (i: number) => MARGIN + H / 2 + lay.cy[i]!;
  for (let i = 1; i < count; i++) {
    const pa = parent[i]!;
    doc.line(ids[pa]!, ids[i]!, X(pa), Y(pa) + H / 2, X(i), Y(i) - H / 2, { rel: 'child' }, false);
  }
  for (let i = 0; i < count; i++) {
    const nd = m.nodes[i]!;
    doc.box({
      id: ids[i]!,
      x: X(i) - widths[i]! / 2,
      y: Y(i) - H / 2,
      w: widths[i]!,
      h: H,
      text: texts[i]!,
      double: nd.end,
      fill: i === 0 ? p.t.clusterFill : nd.end ? p.sorted : undefined,
      title: i === 0 ? 'root' : `${labelOf(prefixes[i]!)}${nd.end ? ' (word)' : ''}`,
      data: {
        char: i === 0 ? '' : labelOf(nd.ch),
        key: i === 0 ? '' : labelOf(nd.ch),
        parent: parent[i]! >= 0 ? ids[parent[i]!] : undefined,
        end: nd.end ? 'true' : 'false',
        root: i === 0 ? 'true' : undefined,
      },
    });
  }
  return doc.frag();
}

export function drawBTree(m: BTreeModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  if (m.nodes.length === 0) {
    doc.label(MARGIN, MARGIN + 14, '(empty tree)', { size: FONT });
    return doc.frag();
  }
  const all = m.nodes.flatMap((nd) => nd.keys.map(labelOf));
  const cw = boxWidth(all, FONT, 8, 34, 120);
  const H = 30;
  const widths = m.nodes.map((nd) => Math.max(1, nd.keys.length) * cw);
  const lay = layoutExtent(
    m.nodes.map((nd) => nd.children),
    widths,
    [m.root],
    14,
    H + 34,
  );
  const ids = m.nodes.map(() => doc.id('n'));
  const parent = new Array<number>(m.nodes.length).fill(-1);
  const slotOf = new Array<number>(m.nodes.length).fill(0);
  m.nodes.forEach((nd, i) =>
    nd.children.forEach((c, k) => {
      parent[c] = i;
      slotOf[c] = k;
    }),
  );
  const X = (i: number) => MARGIN + lay.cx[i]!;
  const top = (i: number) => MARGIN + lay.cy[i]!;
  m.nodes.forEach((_, i) => {
    const pa = parent[i]!;
    if (pa < 0) return;
    // pointer slot k sits between key k-1 and key k: x = left + k * cw (clamped to the box)
    const px = Math.min(X(pa) + widths[pa]! / 2, X(pa) - widths[pa]! / 2 + slotOf[i]! * cw);
    doc.line(ids[pa]!, ids[i]!, px, top(pa) + H, X(i), top(i), { rel: 'child' }, false);
  });
  m.nodes.forEach((nd, i) => {
    const keys = nd.keys.map(labelOf);
    doc.box({
      id: ids[i]!,
      x: X(i) - widths[i]! / 2,
      y: top(i),
      w: widths[i]!,
      h: H,
      cellTexts: keys.length ? keys : [''],
      title: keys.join(', ') || '(empty)',
      data: {
        keys: JSON.stringify(nd.keys.map((k, j) => (typeof k === 'number' ? k : keys[j]))),
        parent: parent[i]! >= 0 ? ids[parent[i]!] : undefined,
        leaf: nd.children.length === 0 ? 'true' : 'false',
      },
    });
  });
  return doc.frag();
}
