// DP table traces: LCS, edit distance, 0/1 knapsack. Pure.
import { CAPS, limit, type Built } from '../common.ts';
import type { DpFrame, DpModel } from './types.ts';

type DpParams =
  | { problem: 'lcs' | 'edit-distance'; a: string; b: string }
  | { problem: 'knapsack'; items: { weight: number; value: number }[]; capacity: number };

type Cell = [number, number];

export function buildDp(p: DpParams): Built<DpModel> {
  const items = p.problem === 'knapsack' ? p.items : [];
  let rows: number;
  let cols: number;
  let rowLabels: string[];
  let colLabels: string[];
  let a: string[] = [];
  let b: string[] = [];
  if (p.problem === 'knapsack') {
    rows = p.items.length + 1;
    cols = p.capacity + 1;
    rowLabels = ['none', ...p.items.map((it, i) => `#${i} w${it.weight} v${it.value}`)];
    colLabels = Array.from({ length: cols }, (_, i) => String(i));
  } else {
    a = [...p.a];
    b = [...p.b];
    rows = a.length + 1;
    cols = b.length + 1;
    rowLabels = ['', ...a];
    colLabels = ['', ...b];
  }
  const interior = (rows - 1) * (cols - 1);
  if (interior > CAPS.dpCells)
    throw limit('dp cells', interior, CAPS.dpCells, 'use shorter strings or fewer items/capacity');
  const t: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  if (p.problem === 'edit-distance') {
    for (let i = 0; i < rows; i++) t[i]![0] = i;
    for (let j = 0; j < cols; j++) t[0]![j] = j;
  }
  const deps = (i: number, j: number): Cell[] => {
    if (p.problem === 'lcs')
      return a[i - 1] === b[j - 1]
        ? [[i - 1, j - 1]]
        : [
            [i - 1, j],
            [i, j - 1],
          ];
    if (p.problem === 'edit-distance')
      return [
        [i - 1, j],
        [i, j - 1],
        [i - 1, j - 1],
      ];
    const w = items[i - 1]!.weight;
    return j >= w
      ? [
          [i - 1, j],
          [i - 1, j - w],
        ]
      : [[i - 1, j]];
  };
  const fill = (i: number, j: number): number => {
    if (p.problem === 'lcs')
      return a[i - 1] === b[j - 1] ? t[i - 1]![j - 1]! + 1 : Math.max(t[i - 1]![j]!, t[i]![j - 1]!);
    if (p.problem === 'edit-distance')
      return Math.min(
        t[i - 1]![j]! + 1,
        t[i]![j - 1]! + 1,
        t[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    const it = items[i - 1]!;
    const skip = t[i - 1]![j]!;
    return j >= it.weight ? Math.max(skip, t[i - 1]![j - it.weight]! + it.value) : skip;
  };
  const frames: DpFrame[] = [
    {
      index: 0,
      caption: 'boundary cells filled',
      cell: null,
      deps: [],
      filled: 0,
      showPath: false,
    },
  ];
  let k = 0;
  for (let i = 1; i < rows; i++)
    for (let j = 1; j < cols; j++) {
      t[i]![j] = fill(i, j);
      k++;
      frames.push({
        index: k,
        caption: `cell (${i}, ${j}) = ${t[i]![j]}`,
        cell: [i, j],
        deps: deps(i, j),
        filled: k,
        showPath: false,
      });
    }
  // traceback
  const path: Cell[] = [];
  let answer: string | undefined;
  let i = rows - 1;
  let j = cols - 1;
  if (p.problem === 'lcs') {
    const chars: string[] = [];
    path.push([i, j]);
    while (i > 0 && j > 0) {
      if (a[i - 1] === b[j - 1]) {
        chars.push(a[i - 1]!);
        i--;
        j--;
      } else if (t[i - 1]![j]! >= t[i]![j - 1]!) i--;
      else j--;
      path.push([i, j]);
    }
    answer = chars.reverse().join('');
  } else if (p.problem === 'edit-distance') {
    path.push([i, j]);
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && t[i]![j] === t[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)) {
        i--;
        j--;
      } else if (i > 0 && t[i]![j] === t[i - 1]![j]! + 1) i--;
      else j--;
      path.push([i, j]);
    }
  } else {
    const chosen: number[] = [];
    path.push([i, j]);
    while (i > 0) {
      if (t[i]![j] !== t[i - 1]![j]) {
        chosen.push(i - 1);
        j -= items[i - 1]!.weight;
      }
      i--;
      path.push([i, j]);
    }
    answer = chosen.reverse().join(',');
  }
  const last = frames[frames.length - 1]!;
  frames[frames.length - 1] = {
    ...last,
    caption: `${last.caption}; traceback marked`,
    showPath: true,
  };
  if (frames.length === 1) frames[0] = { ...frames[0]!, showPath: true };
  const result = t[rows - 1]![cols - 1]!;
  return {
    model: { kind: 'dp-table', problem: p.problem, rowLabels, colLabels, table: t, path, frames },
    summary: { result, cells: interior, ...(answer !== undefined ? { answer } : {}) },
    warnings: [],
  };
}
