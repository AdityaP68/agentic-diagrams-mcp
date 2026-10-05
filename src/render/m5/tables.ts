// Hash table, LRU cache, skip list. Pure; worker-safe.
import type { HashModel, LruModel, SkipModel } from '../../ds/model.ts';
import { Doc, FONT, MARGIN, boxWidth, labelOf, type Frag, type Pal } from './kit.ts';
import { cellsRow } from './linear.ts';

export function drawHash(m: HashModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  const cap = m.capacity;
  const h = 30;
  const chaining = m.mode === 'chaining';
  const keyTexts = chaining
    ? m.buckets.flat().map(labelOf)
    : m.slots.map((s) => (s !== null && typeof s !== 'object' ? labelOf(s) : '†'));
  const kw = boxWidth(keyTexts, FONT, 10, 44, 150);
  const idxW = chaining ? 44 : kw;
  const x0 = MARGIN + (chaining ? 0 : 36);
  const y0 = MARGIN + 18;
  let stored = 0;
  const gap = 34;
  for (let i = 0; i < cap; i++) {
    const y = y0 + i * (h + (chaining ? 8 : 0));
    if (chaining) {
      const bucket = m.buckets[i]!;
      stored += bucket.length;
      let prev = doc.box({
        cls: 'cell',
        extra: 'slot',
        x: x0,
        y,
        w: idxW,
        h,
        text: String(i),
        rx: 0,
        fill: bucket.length ? p.t.clusterFill : p.muted,
        title: `bucket ${i}`,
        data: { index: i, key: '' },
      });
      let px = x0 + idxW;
      bucket.forEach((k, pos) => {
        const x = x0 + idxW + gap + pos * (kw + gap);
        const id = doc.box({
          x,
          y,
          w: kw,
          h,
          text: labelOf(k),
          title: labelOf(k),
          data: { bucket: i, pos, key: labelOf(k) },
        });
        doc.line(prev, id, px, y + h / 2, x, y + h / 2);
        prev = id;
        px = x + kw;
      });
      if (!bucket.length)
        doc.label(x0 + idxW + 10, y + h / 2 + 4, '∅', { size: FONT, fill: p.t.mutedText });
    } else {
      const s = m.slots[i]!;
      const tomb = s !== null && typeof s === 'object';
      const empty = s === null;
      if (!empty && !tomb) stored++;
      const text = empty ? '' : tomb ? '†' : labelOf(s);
      doc.label(x0 - 8, y + h / 2 + 4, String(i), { anchor: 'end' });
      doc.box({
        cls: 'cell',
        extra: 'slot',
        x: x0,
        y,
        w: kw,
        h,
        text,
        rx: 0,
        fill: empty ? p.muted : undefined,
        dash: tomb ? '4 2' : undefined,
        title: empty
          ? `slot ${i}: empty`
          : tomb
            ? `slot ${i}: deleted (tombstone)`
            : `slot ${i}: ${text}`,
        data: { index: i, key: text },
      });
    }
  }
  doc.label(
    MARGIN,
    MARGIN + 6,
    `${chaining ? 'chaining' : 'open addressing'}: ${stored} stored, capacity ${cap}, load ${(Math.round((stored / cap) * 100) / 100).toFixed(2)}`,
    { size: 11 },
  );
  return doc.frag();
}

export function drawLru(m: LruModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  const count = m.entries.length;
  doc.label(MARGIN, MARGIN + 6, `capacity ${m.capacity}, size ${count}`, { size: 11 });
  if (count === 0) {
    doc.label(MARGIN, MARGIN + 34, '(empty cache)', { size: FONT });
    return doc.frag();
  }
  const texts = m.entries.map((e) =>
    e.value !== undefined ? `${labelOf(e.key)}: ${labelOf(e.value)}` : labelOf(e.key),
  );
  const w = boxWidth(texts, FONT, 10, 56, 170);
  const h = 32;
  const gap = 40;
  const y = MARGIN + 44;
  const ids = texts.map(() => doc.id('n'));
  texts.forEach((t, i) => {
    const x = MARGIN + i * (w + gap);
    doc.box({
      id: ids[i]!,
      x,
      y,
      w,
      h,
      text: t,
      title: t,
      fill: i === 0 ? p.range : undefined,
      data: {
        key: labelOf(m.entries[i]!.key),
        value: m.entries[i]!.value !== undefined ? labelOf(m.entries[i]!.value!) : undefined,
        pos: i,
      },
    });
  });
  doc.label(MARGIN + w / 2, y - 8, 'head (most recent)', { anchor: 'start', fill: p.t.text });
  if (count > 1)
    doc.label(MARGIN + (count - 1) * (w + gap) + w, y - 8, 'tail (least recent)', {
      anchor: 'end',
      fill: p.t.text,
    });
  for (let i = 0; i + 1 < count; i++) {
    const x = MARGIN + i * (w + gap) + w;
    doc.line(ids[i]!, ids[i + 1]!, x, y + h / 2 - 5, x + gap, y + h / 2 - 5, { rel: 'next' });
    doc.line(ids[i + 1]!, ids[i]!, x + gap, y + h / 2 + 5, x, y + h / 2 + 5, { rel: 'prev' });
  }
  const mapY = y + h + 40;
  doc.label(MARGIN, mapY - 10, 'hash map: key to list position', { size: 11 });
  const cells = m.entries.map((e, i) => `${labelOf(e.key)} → #${i}`);
  cellsRow(doc, cells, MARGIN, mapY, {
    w: boxWidth(cells, FONT, 10, 56, 170),
    h: 28,
    maxRowW: 1400,
    data: (i) => ({ key: labelOf(m.entries[i]!.key), index: i }),
  });
  return doc.frag();
}

export function drawSkip(m: SkipModel, p: Pal, prefix: string): Frag {
  const doc = new Doc(p, prefix);
  const keys = m.keys.map(labelOf);
  const w = boxWidth([...keys, 'head', 'tail'], FONT, 10, 44, 140);
  const h = 28;
  const colGap = 30;
  const rowGap = 22;
  const levels = m.levels;
  const x0 = MARGIN + 30;
  const colX = (c: number) => x0 + c * (w + colGap);
  const rowY = (l: number) => MARGIN + (levels - 1 - l) * (h + rowGap);
  const cols = keys.length + 2; // head, keys, tail
  const heightOf = (c: number) => (c === 0 || c === cols - 1 ? levels : m.heights[c - 1]!);
  const ids = new Map<string, string>();
  for (let l = levels - 1; l >= 0; l--) {
    doc.label(MARGIN, rowY(l) + h / 2 + 4, `L${l}`, { fill: p.t.text });
    for (let c = 0; c < cols; c++) {
      if (heightOf(c) <= l) continue;
      const sentinel = c === 0 ? 'head' : c === cols - 1 ? 'tail' : undefined;
      const text = sentinel ?? keys[c - 1]!;
      ids.set(`${l}:${c}`, doc.id('n'));
      doc.box({
        id: ids.get(`${l}:${c}`)!,
        x: colX(c),
        y: rowY(l),
        w,
        h,
        text,
        title: sentinel ?? keys[c - 1]!,
        fill: sentinel ? p.t.clusterFill : undefined,
        data: { key: sentinel ? '' : keys[c - 1], level: l, sentinel },
      });
    }
    let prev = -1;
    for (let c = 0; c < cols; c++) {
      if (heightOf(c) <= l) continue;
      if (prev >= 0) {
        const y = rowY(l) + h / 2;
        doc.line(ids.get(`${l}:${prev}`)!, ids.get(`${l}:${c}`)!, colX(prev) + w, y, colX(c), y, {
          rel: 'next',
        });
      }
      prev = c;
    }
  }
  for (let c = 1; c < cols - 1; c++)
    for (let l = 1; l < heightOf(c); l++)
      doc.line(
        ids.get(`${l}:${c}`)!,
        ids.get(`${l - 1}:${c}`)!,
        colX(c) + w / 2,
        rowY(l) + h,
        colX(c) + w / 2,
        rowY(l - 1),
        { rel: 'down', dash: '2 3' },
      );
  return doc.frag();
}
