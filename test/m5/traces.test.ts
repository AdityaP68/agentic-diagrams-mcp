// Frame counts (computed independently here), selection and drawn invariants for the algorithm traces.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseTraceParams } from '../../src/ds/schema.ts';
import { buildTrace, selectFrames } from '../../src/ds/trace/index.ts';
import { drawTraceSheet } from '../../src/render/m5/index.ts';
import {
  allOverlaps,
  danglingEdges,
  frameBoxes,
  parseBoxes,
  parseEdges,
  textOutside,
} from '../helpers/m5-svg.ts';

function trace(kind: string, params: Record<string, unknown>, max = 48) {
  const parsed = parseTraceParams(kind as never, params);
  const b = buildTrace(kind, parsed);
  const all = b.model.frames;
  const idx = selectFrames(all.length, max, 'spread');
  const sub = { ...b.model, frames: idx.map((i) => all[i]!) } as typeof b.model;
  const d = drawTraceSheet(sub, all.length, 'light');
  const boxes = parseBoxes(d.svg);
  const edges = parseEdges(d.svg);
  return { b, total: all.length, idx, d, boxes, edges };
}

function checkFrames(r: ReturnType<typeof trace>) {
  expect((r.d.svg.match(/<g class="frame"/g) ?? []).length).toBe(r.idx.length);
  expect(textOutside(r.boxes)).toEqual([]);
  expect(danglingEdges(r.boxes, r.edges)).toEqual([]);
  for (const i of r.idx) {
    const fb = frameBoxes(r.boxes, i);
    expect(allOverlaps(fb.filter((b) => b.cls.includes('node')))).toEqual([]);
  }
}

// reference simulations
const reach = (n: number, edges: [number, number][], directed: boolean, s: number) => {
  const adj = Array.from({ length: n }, () => [] as number[]);
  for (const [a, b] of edges) {
    adj[a]!.push(b);
    if (!directed) adj[b]!.push(a);
  }
  const seen = new Set([s]);
  const st = [s];
  while (st.length)
    for (const v of adj[st.pop()!]!)
      if (!seen.has(v)) {
        seen.add(v);
        st.push(v);
      }
  return seen.size;
};
const fibCalls = (n: number): number => (n < 2 ? 1 : 1 + fibCalls(n - 1) + fibCalls(n - 2));
const bubblePasses = (a: number[]) => {
  const x = [...a];
  let passes = 0;
  for (let p = 0; p <= x.length - 2; p++) {
    let sw = false;
    for (let j = 0; j <= x.length - 2 - p; j++)
      if (x[j]! > x[j + 1]!) {
        [x[j], x[j + 1]] = [x[j + 1]!, x[j]!];
        sw = true;
      }
    passes++;
    if (!sw) break;
  }
  return passes;
};
const partitions = (a: number[]) => {
  const x = [...a];
  let c = 0;
  const q = (lo: number, hi: number) => {
    if (lo >= hi) return;
    c++;
    const piv = x[hi]!;
    let i = lo - 1;
    for (let j = lo; j < hi; j++)
      if (x[j]! <= piv) {
        i++;
        [x[i], x[j]] = [x[j]!, x[i]!];
      }
    [x[i + 1], x[hi]] = [x[hi]!, x[i + 1]!];
    q(lo, i);
    q(i + 2, hi);
  };
  q(0, x.length - 1);
  return c;
};

describe('frame counts', () => {
  it('bfs/dfs: 1 + reachable vertices, visit order matches a reference, frame k has k visited', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 12 }),
        fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 25 }),
        fc.boolean(),
        fc.constantFrom('bfs', 'dfs'),
        (n, pairs, directed, traversal) => {
          const nodes = Array.from({ length: n }, (_, i) => `v${i}`);
          const e = pairs.map(([a, b]) => [a % n, b % n] as [number, number]);
          const r = trace('bfs-dfs-trace', {
            traversal,
            nodes,
            edges: e.map(([a, b]) => ({ from: `v${a}`, to: `v${b}` })),
            directed,
            start: 'v0',
          });
          expect(r.total).toBe(1 + reach(n, e, directed, 0));
          checkFrames(r);
          for (const i of r.idx) {
            const visited = frameBoxes(r.boxes, i).filter(
              (b) => b.data['state'] === 'visited' || b.data['state'] === 'current',
            );
            expect(visited.length).toBe(i);
            expect(visited.map((b) => Number(b.data['order'])).sort((a, c) => a - c)).toEqual(
              Array.from({ length: i }, (_, k) => k + 1),
            );
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it('bfs and dfs orders on a known graph', () => {
    const edges = [
      ['A', 'B'],
      ['A', 'C'],
      ['B', 'D'],
      ['C', 'D'],
      ['D', 'E'],
    ].map(([from, to]) => ({ from, to }));
    expect(
      trace('bfs-dfs-trace', { traversal: 'bfs', edges, start: 'A' }).b.summary['order'],
    ).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(
      trace('bfs-dfs-trace', { traversal: 'dfs', edges, start: 'A' }).b.summary['order'],
    ).toEqual(['A', 'B', 'D', 'C', 'E']);
  });

  it('recursion tree: calls = reference; frame k draws k nodes', () => {
    for (let n = 0; n <= 9; n++) {
      const r = trace('recursion-tree', { fn: 'fibonacci', n });
      expect(r.total).toBe(fibCalls(n));
      checkFrames(r);
      for (const i of r.idx) expect(frameBoxes(r.boxes, i)).toHaveLength(i + 1);
    }
    for (let n = 1; n <= 20; n++)
      expect(trace('recursion-tree', { fn: 'fibonacci', n, memo: true }).total).toBe(2 * n - 1);
    expect(trace('recursion-tree', { fn: 'factorial', n: 7 }).total).toBe(7);
    expect(trace('recursion-tree', { fn: 'factorial', n: 0 }).total).toBe(1);
    expect(trace('recursion-tree', { fn: 'gcd', a: 48, b: 18 }).total).toBe(4); // (48,18)(18,12)(12,6)(6,0)
    expect(trace('recursion-tree', { fn: 'hanoi', n: 4 }).total).toBe(31);
    expect(trace('recursion-tree', { fn: 'merge-sort', values: [5, 1, 4, 2, 3] }).total).toBe(9);
    expect(trace('recursion-tree', { fn: 'hanoi', n: 4 }).b.summary['result']).toBe('15');
    expect(
      trace('recursion-tree', { fn: 'merge-sort', values: [3, 1, 2] }).b.summary['result'],
    ).toBe('[1, 2, 3]');
  });

  it('call stack: 2 x calls for programs, events for explicit streams, depth tracked', () => {
    expect(trace('call-stack-snapshot', { fn: 'fibonacci', n: 5 }).total).toBe(2 * fibCalls(5));
    const r = trace('call-stack-snapshot', { fn: 'factorial', n: 5 });
    expect(r.total).toBe(10);
    expect(r.b.summary).toMatchObject({ maxDepth: 5, calls: 5, events: 10 });
    checkFrames(r);
    const e = trace('call-stack-snapshot', {
      events: [
        { op: 'call', name: 'main' },
        { op: 'call', name: 'f', args: 'x=1' },
        { op: 'return', value: '3' },
      ],
    });
    expect(e.total).toBe(3);
    expect(frameBoxes(e.boxes, 1).map((b) => b.data['key'])).toEqual(['main()', 'f(x=1)']);
    expect(() => trace('call-stack-snapshot', { events: [{ op: 'return' }] })).toThrow(
      /open|empty/,
    );
  });

  it('dp tables: 1 + interior cells and correct results', () => {
    const lcs = (a: string, b: string) => {
      const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
      for (let i = 1; i <= a.length; i++)
        for (let j = 1; j <= b.length; j++)
          t[i]![j] =
            a[i - 1] === b[j - 1] ? t[i - 1]![j - 1]! + 1 : Math.max(t[i - 1]![j]!, t[i]![j - 1]!);
      return t[a.length]![b.length]!;
    };
    fc.assert(
      fc.property(
        fc.stringMatching(/^[abc]{1,10}$/),
        fc.stringMatching(/^[abc]{1,10}$/),
        (a, b) => {
          const r = trace('dp-table', { problem: 'lcs', a, b });
          expect(r.total).toBe(1 + a.length * b.length);
          expect(r.b.summary['result']).toBe(lcs(a, b));
          expect((r.b.summary['answer'] as string).length).toBe(lcs(a, b));
          checkFrames(r);
          // the last frame marks a traceback path
          const lastStates = frameBoxes(r.boxes, r.total - 1).map((c) => c.data['state']);
          expect(lastStates.includes('path')).toBe(true);
          const ed = trace('dp-table', { problem: 'edit-distance', a, b });
          expect(ed.total).toBe(1 + a.length * b.length);
        },
      ),
      { numRuns: 30 },
    );
    expect(
      trace('dp-table', { problem: 'edit-distance', a: 'kitten', b: 'sitting' }).b.summary[
        'result'
      ],
    ).toBe(3);
    const k = trace('dp-table', {
      problem: 'knapsack',
      items: [
        { weight: 2, value: 3 },
        { weight: 3, value: 4 },
        { weight: 4, value: 5 },
        { weight: 5, value: 6 },
      ],
      capacity: 5,
    });
    expect(k.total).toBe(1 + 4 * 5);
    expect(k.b.summary).toMatchObject({ result: 7, answer: '0,1' });
  });

  it('sorting: frames per algorithm, final frame sorted, multiset preserved, sorted cells final', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -9, max: 9 }), { minLength: 1, maxLength: 14 }),
        (values) => {
          const sortedV = [...values].sort((a, b) => a - b);
          const n = values.length;
          const expected = {
            bubble: 1 + bubblePasses(values),
            insertion: n,
            merge: n,
            quick: 1 + partitions(values),
          };
          for (const algorithm of ['bubble', 'insertion', 'merge', 'quick'] as const) {
            const r = trace('sorting-frames', { algorithm, values });
            expect(r.total, algorithm).toBe(expected[algorithm]);
            expect(r.b.summary['sorted']).toEqual(sortedV);
            checkFrames(r);
            for (const i of r.idx) {
              const cells = frameBoxes(r.boxes, i).sort(
                (a, b) => +a.data['index']! - +b.data['index']!,
              );
              const vals = cells.map((c) => Number(c.data['key']));
              expect([...vals].sort((a, b) => a - b)).toEqual(sortedV);
              for (const c of cells)
                if (c.data['state'] === 'sorted')
                  expect(vals[+c.data['index']!]).toBe(sortedV[+c.data['index']!]);
            }
            const last = frameBoxes(r.boxes, r.total - 1);
            expect(last.every((c) => c.data['state'] === 'sorted')).toBe(true);
          }
        },
      ),
      { numRuns: 60 },
    );
    // hand-checked counts: [3,1,2] bubble: pass1 (3,1)(3,2) 2 swaps, pass2 (1,2) none
    expect(
      trace('sorting-frames', { algorithm: 'bubble', values: [3, 1, 2] }).b.summary,
    ).toMatchObject({ comparisons: 3, moves: 2 });
    expect(
      trace('sorting-frames', { algorithm: 'insertion', values: [3, 1, 2] }).b.summary,
    ).toMatchObject({ comparisons: 3, moves: 2 });
    expect(
      trace('sorting-frames', { algorithm: 'merge', values: [3, 1, 2] }).b.summary,
    ).toMatchObject({ comparisons: 3, moves: 5 });
  });
});

describe('frame selection', () => {
  it('first / spread: sizes, endpoints, strictly increasing', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1000 }),
        fc.integer({ min: 1, max: 48 }),
        (total, max) => {
          const first = selectFrames(total, max, 'first');
          const spread = selectFrames(total, max, 'spread');
          expect(first).toHaveLength(Math.min(total, max));
          expect(spread).toHaveLength(Math.min(total, max));
          expect(first[0]).toBe(0);
          expect(spread[0]).toBe(0);
          if (total > max && max > 1) expect(spread[spread.length - 1]).toBe(total - 1);
          for (let i = 1; i < spread.length; i++)
            expect(spread[i]!).toBeGreaterThan(spread[i - 1]!);
          if (total <= max) expect(spread).toEqual(Array.from({ length: total }, (_, i) => i));
        },
      ),
    );
    expect(selectFrames(10, 4, 'spread')).toEqual([0, 3, 6, 9]);
  });

  it('sheet header reports truncation and each drawn frame carries its index', () => {
    const r = trace(
      'sorting-frames',
      { algorithm: 'bubble', values: [9, 8, 7, 6, 5, 4, 3, 2, 1] },
      3,
    );
    expect(r.d.svg).toContain(`showing 3 of ${r.total} frames`);
    const idx = [...r.d.svg.matchAll(/class="frame" data-index="(\d+)"/g)].map((m) => Number(m[1]));
    expect(idx).toEqual(r.idx);
    expect(r.d.svg).toContain(`Step 1 of ${r.total}: input`);
  });

  it('limits: calls, dp cells', () => {
    expect(() => trace('recursion-tree', { fn: 'fibonacci', n: 15 })).toThrow(/recursive calls/);
    expect(() =>
      trace('dp-table', {
        problem: 'knapsack',
        items: Array.from({ length: 10 }, () => ({ weight: 1, value: 1 })),
        capacity: 30,
      }),
    ).not.toThrow();
  });
});
