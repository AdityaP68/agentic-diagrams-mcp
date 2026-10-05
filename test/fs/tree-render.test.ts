import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { renderFs, type FsKind } from '../../src/fs/render/index.ts';
import { squarify } from '../../src/fs/render/treemap.ts';
import { collapseBelow, languages, largest, limitNodes, valueOf } from '../../src/fs/tree.ts';
import type { FsNode } from '../../src/fs/walk.ts';
import { expectGolden } from '../helpers/golden.ts';

const file = (name: string, size: number, loc?: number): FsNode => ({
  name,
  kind: 'file',
  size,
  files: 1,
  lang: name.endsWith('.ts') ? 'TypeScript' : 'other',
  ...(loc !== undefined ? { loc } : {}),
});
const dir = (name: string, children: FsNode[]): FsNode => ({
  name,
  kind: 'dir',
  children,
  size: children.reduce((s, c) => s + c.size, 0),
  files: children.reduce((s, c) => s + c.files, 0),
  ...(children.some((c) => c.loc !== undefined)
    ? { loc: children.reduce((s, c) => s + (c.loc ?? 0), 0) }
    : {}),
});

const sample = (): FsNode =>
  dir('demo', [
    dir('src', [
      dir('core', [
        file('server.ts', 8000, 240),
        file('sandbox.ts', 12000, 330),
        file('a-very-long-file-name-that-needs-truncating-to-fit.ts', 3000, 90),
      ]),
      dir('ui', [file('view.tsx', 5000, 150), file('button.tsx', 900, 30)]),
      file('index.ts', 800, 25),
    ]),
    dir('docs', [file('README.md', 4000, 120), file('guide.md', 2500, 80)]),
    dir('empty', []),
    file('package.json', 1200, 40),
    file('zero.txt', 0, 0),
  ]);

const KINDS: FsKind[] = ['tree', 'treemap', 'sunburst'];
const opts = { theme: 'light' as const, metric: 'size' as const, annotate: true };

describe('squarify', () => {
  it('fills the rectangle with areas proportional to values, inside bounds, without overlap', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 10_000 }), { minLength: 1, maxLength: 60 }),
        (vals) => {
          const items = vals
            .map((v, i) => ({ node: file(`f${i}`, v), value: v }))
            .sort((a, b) => b.value - a.value);
          const R = { x: 5, y: 7, w: 640, h: 380 };
          const rects = squarify(items, R);
          const total = vals.reduce((a, b) => a + b, 0);
          let area = 0;
          rects.forEach((r, i) => {
            expect(r.x).toBeGreaterThanOrEqual(R.x - 1e-6);
            expect(r.y).toBeGreaterThanOrEqual(R.y - 1e-6);
            expect(r.x + r.w).toBeLessThanOrEqual(R.x + R.w + 1e-6);
            expect(r.y + r.h).toBeLessThanOrEqual(R.y + R.h + 1e-6);
            expect(r.w * r.h).toBeCloseTo((items[i]!.value / total) * R.w * R.h, 3);
            area += r.w * r.h;
          });
          expect(area).toBeCloseTo(R.w * R.h, 2);
          for (let i = 0; i < rects.length; i++)
            for (let j = i + 1; j < rects.length; j++) {
              const a = rects[i]!;
              const b = rects[j]!;
              const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
              const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
              expect(ox <= 1e-6 || oy <= 1e-6).toBe(true);
            }
        },
      ),
      { numRuns: 60, seed: 99 },
    );
  });
  it('handles empty input and zero totals', () => {
    expect(squarify([], { x: 0, y: 0, w: 10, h: 10 })).toEqual([]);
    expect(
      squarify([{ node: file('z', 0), value: 0 }], { x: 0, y: 0, w: 10, h: 10 })[0],
    ).toMatchObject({ w: 0, h: 0 });
  });
});

describe('tree operations', () => {
  it('collapseBelow folds directories at depth >= N into one leaf preserving totals', () => {
    const c = collapseBelow(sample(), 1);
    const names = c.children!.map((x) => x.name);
    expect(names).toContain('src (6 files)');
    expect(names).toContain('docs (2 files)');
    expect(c.size).toBe(sample().size);
    const folded = c.children!.find((x) => x.name === 'src (6 files)')!;
    expect(folded.collapsed).toBe(true);
    expect(folded.children).toBeUndefined();
    expect(folded.size).toBe(8000 + 12000 + 3000 + 5000 + 900 + 800);
    expect(folded.loc).toBe(240 + 330 + 90 + 150 + 30 + 25);
  });
  it('collapseBelow 2 keeps first-level directories open', () => {
    const c = collapseBelow(sample(), 2);
    const src = c.children!.find((x) => x.name === 'src')!;
    expect(src.children!.some((x) => x.name === 'core (3 files)')).toBe(true);
  });
  const drawnCount = (n: FsNode): number =>
    (n.children ?? []).reduce((s, c) => s + 1 + drawnCount(c), 0);

  it('limitNodes caps drawn nodes (dirs + files + "(other N)") deterministically and preserves totals', () => {
    const many = dir(
      'big',
      Array.from({ length: 50 }, (_, i) =>
        file(`f${String(i).padStart(2, '0')}.txt`, (i % 10) + 1),
      ),
    );
    const a = limitNodes(many, 'size', 10);
    expect(JSON.stringify(a)).toBe(JSON.stringify(limitNodes(many, 'size', 10)));
    expect(drawnCount(a.root)).toBeLessThanOrEqual(10);
    expect(a.root.size).toBe(many.size);
    const other = a.root.children!.find((k) => k.name.startsWith('(other'))!;
    expect(other).toBeDefined();
    expect(other.files + (a.root.children!.length - 1)).toBe(50);
  });
  it('limitNodes counts directories too and draws children only under drawn parents', () => {
    const nested = dir(
      'r',
      Array.from({ length: 30 }, (_, i) =>
        dir(
          `d${i}`,
          Array.from({ length: 10 }, (_, j) => file(`f${j}`, i + j + 1)),
        ),
      ),
    );
    const l = limitNodes(nested, 'size', 40);
    expect(drawnCount(l.root)).toBeLessThanOrEqual(40);
    expect(l.root.size).toBe(nested.size);
    expect(l.root.files).toBe(nested.files);
  });
  it('limitNodes property: never exceeds the cap, totals preserved, any shape', () => {
    const arb = fc.letrec<{ node: FsNode }>((tie) => ({
      node: fc.oneof(
        { depthSize: 'small', maxDepth: 3 },
        fc.integer({ min: 0, max: 5000 }).map((n) => file('f', n)),
        fc.array(tie('node'), { maxLength: 8 }).map((kids) =>
          dir(
            'd',
            kids.map((k, i) => ({ ...k, name: `${k.name}${i}` })),
          ),
        ),
      ),
    })).node;
    fc.assert(
      fc.property(arb, fc.integer({ min: 1, max: 25 }), (tree, max) => {
        const root = tree.kind === 'dir' ? tree : dir('r', [tree]);
        const l = limitNodes(root, 'size', max);
        expect(drawnCount(l.root)).toBeLessThanOrEqual(Math.max(max, 1));
        expect(l.root.size).toBe(root.size);
      }),
      { numRuns: 80, seed: 5 },
    );
  });
  it('limitNodes is a no-op under the cap', () => {
    const s = sample();
    expect(limitNodes(s, 'size', 100)).toEqual({ root: s, merged: 0 });
  });
  it('languages and largest are ordered by the metric with stable tie-breaks', () => {
    const s = sample();
    expect(languages(s, 'size')[0]).toMatchObject({ language: 'TypeScript' });
    expect(languages(s, 'count')[0]!.files).toBeGreaterThan(0);
    const l = largest(s, 'size', 3).map((x) => x.path);
    expect(l).toEqual(['src/core/sandbox.ts', 'src/core/server.ts', 'src/ui/view.tsx']);
    expect(valueOf(s, 'count')).toBe(s.files);
  });
});

describe('renderers', () => {
  it.each(KINDS)('%s: deterministic, escapes hostile names, never overflows a label', (kind) => {
    const hostile = dir('<root>&"', [
      file('<script>alert(1)</script>.ts', 5000, 100),
      file('a"b\'c&d.md', 4000, 50),
      dir('d<>', [file('x'.repeat(300) + '.ts', 3000, 10)]),
    ]);
    const a = renderFs(hostile, kind, opts);
    const b = renderFs(hostile, kind, opts);
    expect(a.svg).toBe(b.svg);
    expect(a.svg).not.toMatch(/<script/);
    expect(a.svg).not.toMatch(/&(?!amp;|lt;|gt;|quot;|#39;)/);
    for (const l of a.labels) expect(l.width).toBeLessThanOrEqual(l.avail + 0.01);
    expect(a.svg.startsWith('<svg')).toBe(true);
  });

  it.each(KINDS)('%s: handles empty directories and all-zero metrics without throwing', (kind) => {
    const r = renderFs(dir('empty', []), kind, opts);
    expect(r.svg).toContain('<svg');
    const z = renderFs(dir('z', [file('a', 0), file('b', 0)]), kind, { ...opts, metric: 'size' });
    expect(z.svg).toContain('<svg');
  });

  it.each(KINDS)('%s: dark theme differs from light', (kind) => {
    expect(renderFs(sample(), kind, { ...opts, theme: 'dark' }).svg).not.toBe(
      renderFs(sample(), kind, opts).svg,
    );
  });

  it('metric changes the drawing (loc vs size)', () => {
    const base = sample();
    const bySize = renderFs(base, 'treemap', opts).svg;
    const byLoc = renderFs(base, 'treemap', { ...opts, metric: 'loc' }).svg;
    expect(byLoc).not.toBe(bySize);
  });

  it('treemap draws no tile beyond the canvas and the tree caps rows', () => {
    const r = renderFs(sample(), 'treemap', opts);
    for (const m of r.svg.matchAll(
      /<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)"/g,
    )) {
      const [x, y, w, h] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(r.width + 0.01);
      expect(y + h).toBeLessThanOrEqual(r.height + 0.01);
    }
    const huge = dir(
      'huge',
      Array.from({ length: 4500 }, (_, i) => file(`f${i}`, 1)),
    );
    const t = renderFs(huge, 'tree', opts);
    expect(t.drawn).toBe(4000);
    expect(t.svg).toContain('more entries not shown');
  });

  it('sunburst skips tiny arcs and keeps a single full-circle child valid', () => {
    const one = renderFs(dir('one', [file('only.ts', 100)]), 'sunburst', opts);
    expect(one.svg).toContain('<path');
    expect(one.svg).not.toMatch(/NaN|Infinity/);
  });

  const cases: [FsKind, 'size' | 'loc'][] = [
    ['tree', 'size'],
    ['treemap', 'size'],
    ['treemap', 'loc'],
    ['sunburst', 'size'],
  ];
  it.each(cases)('golden: %s by %s', (kind, metric) => {
    expectGolden(`fs.${kind}.${metric}.svg`, renderFs(sample(), kind, { ...opts, metric }).svg);
  });
});
