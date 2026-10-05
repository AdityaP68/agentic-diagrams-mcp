// Binary heap (array form; the tree view is derived from the array). Pure.
import { CAPS, cmpKeys, invalid, limit, type Built, type Key } from '../common.ts';
import type { HeapModel } from '../model.ts';
import { fields, keyItems, sameType, type RawOp } from './ops.ts';

interface HeapParams {
  type: 'min' | 'max';
  values: Key[];
  build: 'insert' | 'heapify';
  ops: RawOp[];
}

export function buildHeap(p: HeapParams): Built<HeapModel> {
  sameType(keyItems(p.values, p.ops, 'value', ['insert']));
  const before = (a: Key, b: Key) => (p.type === 'min' ? cmpKeys(a, b) < 0 : cmpKeys(a, b) > 0);
  const a: Key[] = [];
  const siftUp = (i0: number) => {
    let i = i0;
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (!before(a[i]!, a[par]!)) break;
      [a[i], a[par]] = [a[par]!, a[i]!];
      i = par;
    }
  };
  const siftDown = (i0: number, n: number) => {
    let i = i0;
    for (;;) {
      let best = i;
      for (const c of [2 * i + 1, 2 * i + 2]) if (c < n && before(a[c]!, a[best]!)) best = c;
      if (best === i) return;
      [a[i], a[best]] = [a[best]!, a[i]!];
      i = best;
    }
  };
  const push = (v: Key, path: string) => {
    if (a.length >= CAPS.heap)
      throw limit('heap size', a.length + 1, CAPS.heap, `at most ${CAPS.heap} elements (${path})`);
    a.push(v);
    siftUp(a.length - 1);
  };
  if (p.build === 'heapify') {
    a.push(...p.values);
    for (let i = (a.length >> 1) - 1; i >= 0; i--) siftDown(i, a.length);
  } else p.values.forEach((v, i) => push(v, `params.values[${i}]`));
  const extracted: Key[] = [];
  p.ops.forEach((o, i) => {
    if (o.op === 'insert') {
      fields(o, i, ['value']);
      push(o.value!, `params.ops[${i}]`);
    } else {
      fields(o, i, []);
      if (!a.length)
        throw invalid(
          `params.ops[${i}]`,
          'a non-empty heap',
          'empty heap',
          'extract on an empty heap',
        );
      extracted.push(a[0]!);
      const last = a.pop()!;
      if (a.length) {
        a[0] = last;
        siftDown(0, a.length);
      }
    }
  });
  return {
    model: { kind: 'heap', type: p.type, values: a },
    summary: { size: a.length, type: p.type, extracted },
    warnings: [],
  };
}
