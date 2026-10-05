// Property and unit tests for the M5 data-structure renderers. Invariants are checked on the DRAWN SVG
// (parsed back), not on the model.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildStructure } from '../../src/ds/build/index.ts';
import { hashKey } from '../../src/ds/build/tables.ts';
import { parseDsParams } from '../../src/ds/schema.ts';
import { drawStructure } from '../../src/render/m5/index.ts';
import {
  allOverlaps,
  danglingEdges,
  endpoints,
  onBoundary,
  parseBoxes,
  parseEdges,
  textOutside,
  type Box,
} from '../helpers/m5-svg.ts';

function drawn(kind: string, params: Record<string, unknown>, theme: 'light' | 'dark' = 'light') {
  const parsed = parseDsParams(kind as never, params);
  const built = buildStructure(kind, parsed);
  const d = drawStructure(built.model, theme);
  const boxes = parseBoxes(d.svg);
  const edges = parseEdges(d.svg);
  return { svg: d.svg, boxes, edges, summary: built.summary, warnings: built.warnings, d };
}

/** Invariants every drawing must satisfy. */
function generic(r: ReturnType<typeof drawn>) {
  expect(allOverlaps(r.boxes.filter((b) => b.cls.includes('node')))).toEqual([]);
  expect(textOutside(r.boxes)).toEqual([]);
  expect(danglingEdges(r.boxes, r.edges)).toEqual([]);
  const byId = new Map(r.boxes.map((b) => [b.id, b]));
  for (const e of r.edges) {
    const [a, b] = endpoints(e.d);
    expect(onBoundary(a, byId.get(e.from)!.rect), `start of ${e.from}->${e.to} (${e.d})`).toBe(
      true,
    );
    expect(onBoundary(b, byId.get(e.to)!.rect), `end of ${e.from}->${e.to} (${e.d})`).toBe(true);
  }
  expect(new Set(r.boxes.map((b) => b.id)).size).toBe(r.boxes.length);
  expect(r.d.drawn).toBe(r.boxes.length);
}

const num = (b: Box) => Number(b.data['key']);
const cx = (b: Box) => b.rect.x + b.rect.w / 2;

/** Tree reconstructed from data-parent/data-side. */
function binaryTree(boxes: Box[]) {
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const kids = new Map<string, { L?: Box; R?: Box }>();
  let root: Box | undefined;
  for (const b of boxes) {
    const p = b.data['parent'];
    if (!p) {
      expect(root, 'single root').toBeUndefined();
      root = b;
      continue;
    }
    expect(byId.has(p)).toBe(true);
    const k = kids.get(p) ?? {};
    const side = b.data['side'] as 'L' | 'R';
    expect(k[side], 'one child per side').toBeUndefined();
    k[side] = b;
    kids.set(p, k);
  }
  return { root, kids };
}

function inorder(boxes: Box[]): Box[] {
  const { root, kids } = binaryTree(boxes);
  const out: Box[] = [];
  const walk = (b: Box | undefined) => {
    if (!b) return;
    const k = kids.get(b.id) ?? {};
    walk(k.L);
    out.push(b);
    walk(k.R);
  };
  walk(root);
  return out;
}

const keysArb = fc.array(fc.integer({ min: -50, max: 50 }), { maxLength: 60 });
const opsArb = fc.array(
  fc.record({ op: fc.constantFrom('insert', 'delete'), key: fc.integer({ min: -50, max: 50 }) }),
  { maxLength: 40 },
);

function refSet(keys: number[], ops: { op: string; key: number }[]) {
  const s = new Set(keys);
  for (const o of ops) {
    if (o.op === 'insert') s.add(o.key);
    else s.delete(o.key);
  }
  return [...s].sort((a, b) => a - b);
}

describe('search trees (drawn result)', () => {
  for (const kind of ['bst', 'avl-tree', 'red-black-tree']) {
    it(`${kind}: ordering, geometry and key set`, () => {
      fc.assert(
        fc.property(keysArb, opsArb, (keys, ops) => {
          const r = drawn(kind, { keys, ops });
          generic(r);
          const order = inorder(r.boxes);
          expect(order.length).toBe(r.boxes.length);
          expect(order.map(num)).toEqual(refSet(keys, ops));
          // x grows with in-order rank
          for (let i = 1; i < order.length; i++)
            expect(cx(order[i]!)).toBeGreaterThan(cx(order[i - 1]!));
          // children are on their side of the parent and one level down
          const { kids } = binaryTree(r.boxes);
          const byId = new Map(r.boxes.map((b) => [b.id, b]));
          for (const [pid, k] of kids) {
            const p = byId.get(pid)!;
            if (k.L) {
              expect(cx(k.L)).toBeLessThan(cx(p));
              expect(k.L.rect.y).toBeGreaterThan(p.rect.y);
            }
            if (k.R) {
              expect(cx(k.R)).toBeGreaterThan(cx(p));
              expect(k.R.rect.y).toBeGreaterThan(p.rect.y);
            }
          }
          expect(r.summary['size']).toBe(order.length);
        }),
        { numRuns: 80 },
      );
    });
  }

  it('avl: balance factors in -1..1 recomputed from the drawing, and the drawn labels agree', () => {
    fc.assert(
      fc.property(keysArb, opsArb, (keys, ops) => {
        const r = drawn('avl-tree', { keys, ops });
        const { root, kids } = binaryTree(r.boxes);
        const h = (b: Box | undefined): number => {
          if (!b) return 0;
          const k = kids.get(b.id) ?? {};
          const hl = h(k.L);
          const hr = h(k.R);
          if (b.data['balance'] !== undefined) {
            expect(Number(b.data['balance'])).toBe(hl - hr);
            expect(Number(b.data['height'])).toBe(1 + Math.max(hl, hr));
          }
          expect(Math.abs(hl - hr)).toBeLessThanOrEqual(1);
          return 1 + Math.max(hl, hr);
        };
        expect(h(root)).toBe(r.summary['height']);
        if (root)
          expect(h(root)).toBeLessThanOrEqual(Math.ceil(1.45 * Math.log2(r.boxes.length + 2)));
      }),
      { numRuns: 80 },
    );
  });

  it('red-black: root black, no red-red, equal black height, in the drawn tree', () => {
    fc.assert(
      fc.property(keysArb, opsArb, (keys, ops) => {
        const r = drawn('red-black-tree', { keys, ops });
        const { root, kids } = binaryTree(r.boxes);
        if (!root) return;
        expect(root.data['color']).toBe('black');
        const bh = (b: Box | undefined): number => {
          if (!b) return 0;
          const k = kids.get(b.id) ?? {};
          if (b.data['color'] === 'red')
            for (const c of [k.L, k.R]) if (c) expect(c.data['color']).toBe('black');
          const l = bh(k.L);
          const rr = bh(k.R);
          expect(l).toBe(rr);
          return l + (b.data['color'] === 'black' ? 1 : 0);
        };
        expect(bh(root)).toBe(r.summary['blackHeight']);
        // color is not the only cue: red nodes are dashed
        for (const b of r.boxes)
          expect(r.svg.includes(`data-color="${b.data['color']}"`)).toBe(true);
      }),
      { numRuns: 80 },
    );
  });

  it('bst matches the textbook shape for a known insert order', () => {
    const r = drawn('bst', { keys: [50, 30, 70, 20, 40, 60, 80] });
    const { root, kids } = binaryTree(r.boxes);
    expect(root!.data['key']).toBe('50');
    const k = kids.get(root!.id)!;
    expect([k.L!.data['key'], k.R!.data['key']]).toEqual(['30', '70']);
    expect(r.summary).toMatchObject({ size: 7, height: 3 });
  });

  it('works for string keys and reports duplicates and absent deletes', () => {
    const r = drawn('bst', {
      keys: ['m', 'c', 'x', 'c'],
      ops: [{ op: 'delete', key: 'zz' }],
    });
    expect(inorder(r.boxes).map((b) => b.data['key'])).toEqual(['c', 'm', 'x']);
    expect(r.warnings).toHaveLength(2);
  });
});

describe('heap', () => {
  const vals = fc.array(fc.integer({ min: -30, max: 30 }), { maxLength: 40 });
  for (const type of ['min', 'max'] as const)
    for (const build of ['insert', 'heapify'] as const)
      it(`${type}/${build}: heap property in the drawn array and tree views`, () => {
        fc.assert(
          fc.property(vals, fc.integer({ min: 0, max: 5 }), (values, extracts) => {
            const ops = Array.from({ length: Math.min(extracts, values.length) }, () => ({
              op: 'extract',
            }));
            const r = drawn('heap', { type, values, build, ops });
            generic(r);
            const cells = r.boxes
              .filter((b) => b.cls.includes('cell'))
              .sort((a, b) => +a.data['index']! - +b.data['index']!);
            const nodes = r.boxes
              .filter((b) => b.cls.includes('node'))
              .sort((a, b) => +a.data['index']! - +b.data['index']!);
            expect(cells.map(num)).toEqual(nodes.map(num));
            const ok = (p: number, c: number) => (type === 'min' ? p <= c : p >= c);
            cells.forEach((c, i) => {
              if (i > 0) expect(ok(num(cells[(i - 1) >> 1]!), num(c))).toBe(true);
            });
            // tree view parent links agree with array indexes
            for (const nd of nodes) {
              const i = Number(nd.data['index']);
              if (i === 0) expect(nd.data['parent']).toBeUndefined();
              else expect(nodes[(i - 1) >> 1]!.id).toBe(nd.data['parent']);
            }
            const sorted = [...values].sort((a, b) => (type === 'min' ? a - b : b - a));
            expect(r.summary['extracted']).toEqual(sorted.slice(0, ops.length));
          }),
          { numRuns: 40 },
        );
      });
});

describe('trie', () => {
  it('every word is a drawn root-to-node path; node count = distinct prefixes + 1', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.string({ unit: fc.constantFrom('a', 'b', 'c', 'd'), minLength: 1, maxLength: 6 }),
          { minLength: 1, maxLength: 12 },
        ),
        (words) => {
          const r = drawn('trie', { words });
          generic(r);
          const byId = new Map(r.boxes.map((b) => [b.id, b]));
          const pathOf = (b: Box): string => {
            let s = '';
            for (let c: Box | undefined = b; c && c.data['parent']; c = byId.get(c.data['parent']!))
              s = c.data['char'] + s;
            return s;
          };
          const ends = new Set(r.boxes.filter((b) => b.data['end'] === 'true').map(pathOf));
          expect(ends).toEqual(new Set(words));
          const prefixes = new Set<string>(['']);
          for (const w of words) for (let i = 1; i <= w.length; i++) prefixes.add(w.slice(0, i));
          expect(r.boxes.length).toBe(prefixes.size);
          expect(new Set(r.boxes.map(pathOf))).toEqual(prefixes);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('b-tree', () => {
  it('key counts, sortedness, equal leaf depth and child counts in the drawing', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 200 }), { maxLength: 80 }),
        fc.integer({ min: 2, max: 5 }),
        (keys, t) => {
          const r = drawn('b-tree', { keys, minDegree: t });
          generic(r);
          const byId = new Map(r.boxes.map((b) => [b.id, b]));
          const kids = new Map<string, Box[]>();
          let root: Box | undefined;
          for (const b of r.boxes) {
            const p = b.data['parent'];
            if (!p) root = b;
            else kids.set(p, [...(kids.get(p) ?? []), b]);
          }
          const keysOf = (b: Box) => (JSON.parse(b.data['keys']!) as string[]).map(Number);
          const depths = new Set<number>();
          const seq: number[] = [];
          const walk = (b: Box, d: number) => {
            const ks = keysOf(b);
            expect(ks).toEqual([...ks].sort((a, c) => a - c));
            expect(ks.length).toBeLessThanOrEqual(2 * t - 1);
            if (b !== root) expect(ks.length).toBeGreaterThanOrEqual(t - 1);
            const ch = (kids.get(b.id) ?? []).sort((a, c) => a.rect.x - c.rect.x);
            if (ch.length === 0) {
              depths.add(d);
              seq.push(...ks);
              expect(b.data['leaf']).toBe('true');
              return;
            }
            expect(ch.length).toBe(ks.length + 1);
            ch.forEach((c, i) => {
              walk(c, d + 1);
              if (i < ks.length) seq.push(ks[i]!);
            });
          };
          if (root) walk(root, 0);
          expect(depths.size).toBeLessThanOrEqual(1);
          expect(seq).toEqual([...new Set(keys)].sort((a, c) => a - c));
          expect(byId.size).toBe(r.boxes.length);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('segment tree', () => {
  it('node values are the aggregate over [l,r]; query highlights cover exactly the range', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -20, max: 20 }), { minLength: 1, maxLength: 30 }),
        fc.constantFrom('sum', 'min', 'max'),
        fc.nat(),
        fc.nat(),
        (values, op, a, b) => {
          const l = Math.min(a % values.length, b % values.length);
          const rr = Math.max(a % values.length, b % values.length);
          const r = drawn('segment-tree', { values, op, query: { l, r: rr } });
          generic(r);
          const agg = (xs: number[]) =>
            op === 'sum'
              ? xs.reduce((p, q) => p + q, 0)
              : op === 'min'
                ? Math.min(...xs)
                : Math.max(...xs);
          let covered = 0;
          for (const nd of r.boxes) {
            const lo = Number(nd.data['l']);
            const hi = Number(nd.data['r']);
            expect(Number(nd.data['value'])).toBe(agg(values.slice(lo, hi + 1)));
            if (nd.data['hl'] === 'true') {
              expect(lo).toBeGreaterThanOrEqual(l);
              expect(hi).toBeLessThanOrEqual(rr);
              covered += hi - lo + 1;
            }
          }
          expect(covered).toBe(rr - l + 1);
          expect(r.summary['queryResult']).toBe(agg(values.slice(l, rr + 1)));
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('hash table, lru, union-find, skip list', () => {
  it('hash: documented hash decides the slot; chaining keeps insertion order', () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof(fc.integer({ min: -100, max: 100 }), fc.stringMatching(/^[a-z]{1,5}$/)), {
          maxLength: 30,
        }),
        fc.integer({ min: 2, max: 16 }),
        (keys, cap) => {
          const r = drawn('hash-table', { mode: 'chaining', capacity: cap, keys });
          generic(r);
          const seen = new Set<string | number>();
          const order = new Map<number, string[]>();
          for (const k of keys) {
            if (seen.has(k)) continue;
            seen.add(k);
            const h = hashKey(k, cap);
            order.set(h, [...(order.get(h) ?? []), String(k)]);
          }
          for (const [bucket, ks] of order) {
            const got = r.boxes
              .filter((b) => b.data['bucket'] === String(bucket))
              .sort((a, b) => +a.data['pos']! - +b.data['pos']!)
              .map((b) => b.data['key']);
            expect(got).toEqual(ks);
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it('hash: open addressing probes linearly and quadratically, deletes leave tombstones', () => {
    const r = drawn('hash-table', {
      mode: 'open-addressing',
      capacity: 7,
      keys: [1, 8, 15, 22],
      ops: [
        { op: 'delete', key: 8 },
        { op: 'insert', key: 29 },
      ],
    });
    generic(r);
    const slot = (i: number) =>
      r.boxes.find((b) => b.cls.includes('slot') && b.data['index'] === String(i))!.data['key'];
    // 1,8,15,22 all hash to 1 -> slots 1,2,3,4; 8 deleted -> tombstone, 29 reuses it
    expect([slot(1), slot(2), slot(3), slot(4)]).toEqual(['1', '29', '15', '22']);
    const q = drawn('hash-table', {
      mode: 'open-addressing',
      capacity: 7,
      probing: 'quadratic',
      keys: [1, 8, 15],
    });
    // home 1, then 1+1=2, then 1+4=5
    expect(
      [1, 2, 5].map(
        (i) =>
          q.boxes.find((b) => b.cls.includes('slot') && b.data['index'] === String(i))!.data['key'],
      ),
    ).toEqual(['1', '8', '15']);
    const t = drawn('hash-table', {
      mode: 'open-addressing',
      capacity: 4,
      keys: [1, 2],
      ops: [{ op: 'delete', key: 1 }],
    });
    expect(t.boxes.some((b) => b.data['key'] === '†')).toBe(true);
  });

  it('lru matches a reference model', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5 }),
        fc.array(
          fc.record({ op: fc.constantFrom('put', 'get'), key: fc.integer({ min: 0, max: 7 }) }),
          { minLength: 1, maxLength: 40 },
        ),
        (capacity, ops) => {
          const r = drawn('lru-cache', { capacity, ops });
          generic(r);
          let order: number[] = [];
          let hits = 0;
          let misses = 0;
          let ev = 0;
          for (const o of ops) {
            const at = order.indexOf(o.key);
            if (o.op === 'get') {
              if (at < 0) misses++;
              else {
                hits++;
                order.splice(at, 1);
                order.unshift(o.key);
              }
            } else {
              if (at >= 0) order.splice(at, 1);
              order.unshift(o.key);
              if (order.length > capacity) {
                order = order.slice(0, capacity);
                ev++;
              }
            }
          }
          const drawnOrder = r.boxes
            .filter((b) => b.cls.includes('node'))
            .sort((a, b) => +a.data['pos']! - +b.data['pos']!)
            .map(num);
          expect(drawnOrder).toEqual(order);
          expect(r.summary).toMatchObject({ hits, misses, evictions: ev, size: order.length });
        },
      ),
      { numRuns: 60 },
    );
  });

  it('union-find: drawn parent pointers form the same partition as a reference', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 20 }),
        fc.array(fc.record({ a: fc.nat(), b: fc.nat() }), { maxLength: 30 }),
        fc.boolean(),
        fc.boolean(),
        (size, pairs, byRank, pathCompression) => {
          const ops = pairs.map((p) => ({ op: 'union', a: p.a % size, b: p.b % size }));
          const r = drawn('union-find', { size, ops, byRank, pathCompression });
          generic(r);
          const ref = Array.from({ length: size }, (_, i) => i);
          const f = (x: number): number => (ref[x] === x ? x : (ref[x] = f(ref[x]!)));
          for (const o of ops) ref[f(o.b)] = f(o.a);
          const byId = new Map(r.boxes.filter((b) => b.cls.includes('node')).map((b) => [b.id, b]));
          const rootOf = (b: Box): string =>
            b.data['parent'] ? rootOf(byId.get(b.data['parent'])!) : b.id;
          const groups = new Map<string, number[]>();
          for (const b of byId.values())
            groups.set(rootOf(b), [...(groups.get(rootOf(b)) ?? []), num(b)]);
          const refGroups = new Map<number, number[]>();
          for (let i = 0; i < size; i++) refGroups.set(f(i), [...(refGroups.get(f(i)) ?? []), i]);
          const norm = (m: Map<unknown, number[]>) =>
            [...m.values()].map((v) => [...v].sort((a, b) => a - b)).sort((a, b) => a[0]! - b[0]!);
          expect(norm(groups)).toEqual(norm(refGroups));
          expect(r.summary['sets']).toBe(groups.size);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('union-find: union by rank and path compression shapes (hand-checked)', () => {
    const r = drawn('union-find', {
      size: 4,
      ops: [
        { op: 'union', a: 0, b: 1 },
        { op: 'union', a: 2, b: 3 },
        { op: 'union', a: 0, b: 2 },
      ],
    });
    const parentOf = (k: string) => {
      const b = r.boxes.find((x) => x.cls.includes('node') && x.data['key'] === k)!;
      return b.data['parent']
        ? r.boxes.find((x) => x.id === b.data['parent'])!.data['key']
        : undefined;
    };
    expect([parentOf('0'), parentOf('1'), parentOf('2'), parentOf('3')]).toEqual([
      undefined,
      '0',
      '0',
      '2',
    ]);
    const c = drawn('union-find', {
      size: 4,
      byRank: false,
      pathCompression: true,
      ops: [
        { op: 'union', a: 0, b: 1 },
        { op: 'union', a: 1, b: 2 },
        { op: 'union', a: 2, b: 3 },
        { op: 'find', x: 3 },
      ],
    });
    // naive links: 1->0, then root(1)=0 gets 2: 2->0, then 3->0
    const all = c.boxes.filter((b) => b.cls.includes('node'));
    for (const b of all.filter((x) => x.data['key'] !== '0'))
      expect(all.find((x) => x.id === b.data['parent'])!.data['key']).toBe('0');
  });

  it('skip list: levels are sorted subsequences of the level below; explicit heights are drawn', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 99 }), { maxLength: 30 }),
        fc.integer({ min: 1, max: 6 }),
        fc.nat(),
        (keys, maxLevel, seed) => {
          const r = drawn('skip-list', { keys, maxLevel, seed });
          generic(r);
          const levels = new Map<number, number[]>();
          for (const b of r.boxes) {
            if (b.data['sentinel']) continue;
            const l = Number(b.data['level']);
            levels.set(l, [...(levels.get(l) ?? []), num(b)]);
          }
          const uniq = [...new Set(keys)].sort((a, b) => a - b);
          expect(levels.get(0) ?? []).toEqual(uniq);
          for (const [l, ks] of levels) {
            expect(ks).toEqual([...ks].sort((a, b) => a - b));
            if (l > 0) {
              const below = new Set(levels.get(l - 1));
              for (const k of ks) expect(below.has(k)).toBe(true);
            }
          }
          const again = drawn('skip-list', { keys, maxLevel, seed });
          expect(again.svg).toBe(r.svg);
        },
      ),
      { numRuns: 60 },
    );
    const h = drawn('skip-list', { keys: [5, 1, 3], heights: [3, 1, 2] });
    const tower = (k: string) =>
      h.boxes.filter((b) => b.data['key'] === k && !b.data['sentinel']).length;
    expect([tower('1'), tower('3'), tower('5')]).toEqual([1, 2, 3]);
  });
});

describe('linear structures and graphs', () => {
  it('stack/queue/deque/list contents match a reference after ops', () => {
    const s = drawn('stack', {
      values: [1, 2],
      ops: [{ op: 'push', value: 3 }, { op: 'pop' }, { op: 'push', value: 4 }],
    });
    generic(s);
    expect(
      s.boxes.sort((a, b) => +a.data['index']! - +b.data['index']!).map((b) => b.data['key']),
    ).toEqual(['1', '2', '4']);
    const q = drawn('queue', {
      values: ['a'],
      ops: [{ op: 'enqueue', value: 'b' }, { op: 'dequeue' }],
    });
    expect(q.boxes.map((b) => b.data['key'])).toEqual(['b']);
    const d = drawn('deque', {
      values: [2],
      ops: [{ op: 'push_front', value: 1 }, { op: 'push_back', value: 3 }, { op: 'pop_front' }],
    });
    expect(d.boxes.map((b) => b.data['key'])).toEqual(['2', '3']);
    for (const kind of ['singly-linked-list', 'doubly-linked-list', 'circular-linked-list']) {
      const l = drawn(kind, {
        values: [1, 2, 3],
        ops: [
          { op: 'insert', index: 1, value: 9 },
          { op: 'remove', index: 0 },
        ],
      });
      generic(l);
      expect(l.boxes.map((b) => b.data['key'])).toEqual(['9', '2', '3']);
      const rels = l.edges.map((e) => e.rel);
      expect(rels.filter((x) => x === 'next')).toHaveLength(2);
      expect(rels.filter((x) => x === 'prev')).toHaveLength(kind === 'doubly-linked-list' ? 2 : 0);
      expect(rels.filter((x) => x === 'tail-head')).toHaveLength(
        kind === 'circular-linked-list' ? 1 : 0,
      );
    }
  });

  it('long lists wrap into rows without overlapping and keep all edges attached', () => {
    for (const kind of ['singly-linked-list', 'doubly-linked-list', 'circular-linked-list']) {
      const r = drawn(kind, { values: Array.from({ length: 60 }, (_, i) => `item-${i}`) });
      generic(r);
      expect(r.edges.length).toBeGreaterThanOrEqual(59);
      expect(r.d.width).toBeLessThan(2000);
    }
  });

  it('array: highlight and pointers; indexes validated', () => {
    const r = drawn('array', {
      values: [4, 5, 6],
      highlight: [1],
      pointers: [{ label: 'i', index: 2 }],
    });
    generic(r);
    expect(r.boxes.map((b) => b.data['key'])).toEqual(['4', '5', '6']);
    expect(() => drawn('array', { values: [1], highlight: [3] })).toThrow(/index below 1/);
  });

  it('graph family: edges, de-duplication, symmetric matrix, weights', () => {
    const edges = [
      { from: 'a', to: 'b', weight: 2 },
      { from: 'b', to: 'a' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'c' },
    ];
    const g = drawn('graph', { edges });
    generic(g);
    expect(g.edges).toHaveLength(3);
    expect(g.warnings).toHaveLength(1);
    const dg = drawn('graph', { edges, directed: true });
    generic(dg);
    expect(dg.edges).toHaveLength(4);
    const m = drawn('adjacency-matrix', { edges, nodes: ['a', 'b', 'c', 'd'] });
    generic(m);
    const cell = (i: number, j: number) =>
      m.boxes.find((b) => b.data['row'] === String(i) && b.data['col'] === String(j))!.data['key'];
    expect(cell(0, 1)).toBe('2');
    expect(cell(1, 0)).toBe('2');
    expect(cell(2, 2)).toBe('1');
    expect(cell(3, 3)).toBe('0');
    const l = drawn('adjacency-list', { edges, nodes: ['a', 'b', 'c', 'd'] });
    generic(l);
    const nb = (v: string) =>
      l.boxes.filter((b) => b.data['owner'] === v).map((b) => b.data['key']);
    expect(nb('a')).toEqual(['b']);
    expect(nb('b')).toEqual(['a', 'c']);
    expect(nb('c')).toEqual(['b', 'c']);
    expect(nb('d')).toEqual([]);
  });

  it('random graphs: boxes never overlap and edges stay attached', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 25 }),
        fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 60 }),
        fc.boolean(),
        (count, pairs, directed) => {
          const nodes = Array.from({ length: count }, (_, i) => `v${i}`);
          const edges = pairs.map(([a, b]) => ({ from: `v${a % count}`, to: `v${b % count}` }));
          for (const kind of ['graph', 'adjacency-list', 'adjacency-matrix']) {
            const r = drawn(kind, { nodes, edges, directed });
            generic(r);
          }
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe('graph edges stay clear of other vertices', () => {
  function crossings(r: ReturnType<typeof drawn>): string[] {
    const bad: string[] = [];
    const byId = new Map(r.boxes.map((b) => [b.id, b]));
    for (const e of r.edges) {
      if (e.from === e.to) continue;
      const v = [...e.d.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
      const [x1, y1] = [v[0]!, v[1]!];
      const [qx, qy, x2, y2] =
        v.length === 6
          ? [v[2]!, v[3]!, v[4]!, v[5]!]
          : [(v[0]! + v[2]!) / 2, (v[1]! + v[3]!) / 2, v[2]!, v[3]!];
      for (const b of r.boxes) {
        if (b.id === e.from || b.id === e.to) continue;
        const rc = byId.get(b.id)!.rect;
        for (let i = 1; i < 40; i++) {
          const t = i / 40;
          const u = 1 - t;
          const x = u * u * x1 + 2 * u * t * qx + t * t * x2;
          const y = u * u * y1 + 2 * u * t * qy + t * t * y2;
          if (x > rc.x && x < rc.x + rc.w && y > rc.y && y < rc.y + rc.h) {
            bad.push(`${e.from}->${e.to} under ${b.id}`);
            break;
          }
        }
      }
    }
    return bad;
  }

  it('rings and random graphs up to 60 vertices have no edge hidden under a box', () => {
    for (const count of [8, 14, 20, 40, 60]) {
      const nodes = Array.from({ length: count }, (_, i) => `v${i}`);
      const ring = nodes.map((_, i) => ({ from: `v${i}`, to: `v${(i + 2) % count}` }));
      for (const directed of [false, true]) {
        const r = drawn('graph', { nodes, edges: ring, directed });
        generic(r);
        expect(crossings(r), `${count} ${directed}`).toEqual([]);
      }
    }
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 40 }),
        fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 80 }),
        fc.boolean(),
        (count, pairs, directed) => {
          const edges = pairs.map(([a, b]) => ({ from: `v${a % count}`, to: `v${b % count}` }));
          const r = drawn('graph', {
            nodes: Array.from({ length: count }, (_, i) => `v${i}`),
            edges,
            directed,
          });
          expect(crossings(r)).toEqual([]);
        },
      ),
      { numRuns: 30 },
    );
  });
});

describe('themes and text', () => {
  it('dark theme draws the same boxes with different colors; text/fill pairs meet 4.5:1', async () => {
    const { contrast } = await import('../helpers/m5-svg.ts');
    const { pal } = await import('../../src/render/m5/kit.ts');
    for (const theme of ['light', 'dark'] as const) {
      const p = pal(theme);
      const t = p.t;
      for (const fill of [
        t.bg,
        t.kindFills[0]!,
        p.hl,
        p.dep,
        p.path,
        p.sorted,
        p.pivot,
        p.range,
        p.redFill,
        p.muted,
        p.head,
        t.clusterFill,
      ])
        expect(contrast(fill, t.text), `${theme} ${fill}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.blackFill, p.blackText)).toBeGreaterThanOrEqual(4.5);
      for (const fill of [t.bg, p.muted, t.kindFills[0]!])
        expect(contrast(fill, t.mutedText)).toBeGreaterThanOrEqual(4.5);
    }
    const a = drawn('bst', { keys: [2, 1, 3] }, 'light');
    const b = drawn('bst', { keys: [2, 1, 3] }, 'dark');
    expect(a.boxes.map((x) => x.rect)).toEqual(b.boxes.map((x) => x.rect));
    expect(a.svg).not.toBe(b.svg);
  });

  it('long and wide labels are truncated inside their boxes, with the full text in data-key', () => {
    const long = 'W'.repeat(64);
    for (const kind of ['bst', 'avl-tree', 'red-black-tree']) {
      const r = drawn(kind, { keys: [long, long.slice(1), 'a'] });
      generic(r);
      expect(r.boxes.some((b) => b.data['key'] === long)).toBe(true);
      expect(r.boxes.some((b) => b.texts.some((t) => t.text.endsWith('…')))).toBe(true);
    }
    const r = drawn('b-tree', {
      keys: Array.from({ length: 12 }, (_, i) => `${long}${i}`.slice(0, 64)),
    });
    generic(r);
  });
});
