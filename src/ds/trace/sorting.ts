// Sorting step frames: bubble, insertion, merge, quick. Pure.
import type { Built } from '../common.ts';
import type { SortFrame, SortModel } from './types.ts';

interface SortParams {
  algorithm: SortModel['algorithm'];
  values: number[];
}

const range = (lo: number, hi: number): number[] =>
  Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => lo + i);

export function buildSorting(p: SortParams): Built<SortModel> {
  const a = [...p.values];
  const n = a.length;
  let comparisons = 0;
  let moves = 0;
  const frames: SortFrame[] = [];
  const add = (f: Omit<SortFrame, 'index' | 'values'>) =>
    frames.push({ index: frames.length, values: [...a], ...f });
  add({ caption: 'input', sorted: [], swap: [], pivot: -1, range: null });

  if (p.algorithm === 'bubble') {
    for (let pass = 0; pass <= n - 2; pass++) {
      const swapped = new Set<number>();
      let swaps = 0;
      for (let j = 0; j <= n - 2 - pass; j++) {
        comparisons++;
        if (a[j]! > a[j + 1]!) {
          [a[j], a[j + 1]] = [a[j + 1]!, a[j]!];
          swaps++;
          moves++;
          swapped.add(j);
          swapped.add(j + 1);
        }
      }
      const done = swaps === 0;
      add({
        caption: `pass ${pass + 1}: ${swaps} swap${swaps === 1 ? '' : 's'}`,
        sorted: done ? range(0, n - 1) : range(n - 1 - pass, n - 1),
        swap: [...swapped].sort((x, y) => x - y),
        pivot: -1,
        range: null,
      });
      if (done) break;
    }
  } else if (p.algorithm === 'insertion') {
    for (let i = 1; i < n; i++) {
      const key = a[i]!;
      let j = i - 1;
      while (j >= 0) {
        comparisons++;
        if (!(a[j]! > key)) break;
        a[j + 1] = a[j]!;
        moves++;
        j--;
      }
      a[j + 1] = key;
      add({
        caption: `insert ${key} at position ${j + 1}`,
        sorted: i === n - 1 ? range(0, n - 1) : [],
        swap: [j + 1],
        pivot: -1,
        range: [0, i],
      });
    }
  } else if (p.algorithm === 'merge') {
    const ms = (lo: number, hi: number) => {
      if (lo >= hi) return;
      const mid = lo + ((hi - lo + 1) >> 1) - 1;
      ms(lo, mid);
      ms(mid + 1, hi);
      const out: number[] = [];
      let i = lo;
      let j = mid + 1;
      while (i <= mid && j <= hi) {
        comparisons++;
        out.push(a[i]! <= a[j]! ? a[i++]! : a[j++]!);
      }
      while (i <= mid) out.push(a[i++]!);
      while (j <= hi) out.push(a[j++]!);
      out.forEach((v, k) => (a[lo + k] = v));
      moves += out.length;
      add({
        caption: `merge [${lo}..${hi}]`,
        sorted: lo === 0 && hi === n - 1 ? range(0, n - 1) : [],
        swap: [],
        pivot: -1,
        range: [lo, hi],
      });
    };
    ms(0, n - 1);
  } else {
    const fixed = new Set<number>();
    const qs = (lo: number, hi: number) => {
      if (lo >= hi) return;
      const pivot = a[hi]!;
      let i = lo - 1;
      const moved = new Set<number>();
      for (let j = lo; j < hi; j++) {
        comparisons++;
        if (a[j]! <= pivot) {
          i++;
          if (i !== j) {
            [a[i], a[j]] = [a[j]!, a[i]!];
            moves++;
            moved.add(i);
            moved.add(j);
          }
        }
      }
      if (i + 1 !== hi) {
        [a[i + 1], a[hi]] = [a[hi]!, a[i + 1]!];
        moves++;
        moved.add(i + 1);
        moved.add(hi);
      }
      const pi = i + 1;
      fixed.add(pi);
      if (pi - 1 === lo) fixed.add(lo);
      if (pi + 1 === hi) fixed.add(hi);
      add({
        caption: `partition [${lo}..${hi}], pivot ${pivot} placed at ${pi}`,
        sorted: [...fixed].sort((x, y) => x - y),
        swap: [...moved].sort((x, y) => x - y),
        pivot: pi,
        range: [lo, hi],
      });
      qs(lo, pi - 1);
      qs(pi + 1, hi);
    };
    qs(0, n - 1);
  }
  // the last frame shows the finished array: every position is final
  const last = frames[frames.length - 1]!;
  last.sorted = range(0, n - 1);
  return {
    model: { kind: 'sorting-frames', algorithm: p.algorithm, frames },
    summary: { comparisons, moves, sorted: [...a] },
    warnings: [],
  };
}
