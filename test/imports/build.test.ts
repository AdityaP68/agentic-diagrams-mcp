// buildImportGraph is pure: drive it with hand-made parse results (no workers, no disk).
import { describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { buildImportGraph, type SourceInput } from '../../src/imports/build.ts';
import type { FsView } from '../../src/imports/discover.ts';
import { ParsePool } from '../../src/parse/pool.ts';

const view = (files: string[]): FsView => {
  const set = new Set(files);
  const dirs = new Set<string>(['']);
  for (const f of files) {
    let d = f.slice(0, Math.max(0, f.lastIndexOf('/')));
    while (d !== '' && !dirs.has(d)) {
      dirs.add(d);
      d = d.slice(0, Math.max(0, d.lastIndexOf('/')));
    }
  }
  return { hasFile: (r) => set.has(r), hasDir: (r) => dirs.has(r), readText: () => undefined };
};
const src = (rel: string, specs: string[]): SourceInput => ({
  rel,
  grammar: 'typescript',
  parse: {
    status: 'ok',
    loc: 1,
    imports: specs.map((spec, i) => ({
      spec,
      kind: 'static' as const,
      typeOnly: false,
      line: i + 1,
    })),
  },
});

describe('buildImportGraph', () => {
  it('merges parallel statements and keeps flags honest', () => {
    const files = [
      src('a.ts', ['./b', './b']),
      {
        rel: 'c.ts',
        grammar: 'typescript' as const,
        parse: {
          status: 'ok' as const,
          loc: 1,
          imports: [
            { spec: './b', kind: 'static' as const, typeOnly: true, line: 1 },
            { spec: './b', kind: 'static' as const, typeOnly: false, line: 2 },
          ],
        },
      },
      src('b.ts', []),
    ];
    const { graph } = buildImportGraph(
      files,
      view(files.map((f) => f.rel)),
      files.map((f) => f.rel),
      {
        includeExternals: true,
      },
    );
    expect(graph.edges.map((e) => [e.source, e.target, e.attrs])).toEqual([
      ['a.ts', 'b.ts', { count: 2, line: 1 }],
      ['c.ts', 'b.ts', { count: 2, line: 1 }], // one value import: not typeOnly
    ]);
    GraphSchema.parse(graph);
  });

  it('marks files not resolved before the deadline and reports resolveTimeout', () => {
    const files = [src('a.ts', ['./b']), src('b.ts', [])];
    const { graph, summary } = buildImportGraph(files, view(['a.ts', 'b.ts']), ['a.ts', 'b.ts'], {
      includeExternals: true,
      deadlineAt: Date.now() - 1,
    });
    expect(summary.truncated).toContain('resolveTimeout');
    expect(summary.skipped.notResolved).toBe(2);
    expect(graph.nodes.map((n) => n.attrs.parseStatus)).toEqual(['notResolved', 'notResolved']);
    expect(graph.edges).toEqual([]);
    GraphSchema.parse(graph);
  });

  it('counts self imports and drops them from the edges', () => {
    const files = [src('a.ts', ['./a', './a.ts'])];
    const { graph, summary } = buildImportGraph(files, view(['a.ts']), ['a.ts'], {
      includeExternals: true,
    });
    expect(graph.edges).toEqual([]);
    expect(summary.notEdges.selfImports).toBe(2);
  });

  it('never reuses a cached resolution across directories', () => {
    const files = [
      src('x/a.ts', ['./c']),
      src('y/a.ts', ['./c']),
      src('x/c.ts', []),
      src('y/c.ts', []),
    ];
    const names = files.map((f) => f.rel);
    const { graph } = buildImportGraph(files, view(names), names, { includeExternals: true });
    expect(graph.edges.map((e) => `${e.source}>${e.target}`)).toEqual([
      'x/a.ts>x/c.ts',
      'y/a.ts>y/c.ts',
    ]);
  });
});

describe('ParsePool slots', () => {
  it('a call that cannot get a worker slot in its budget fails with TIMEOUT instead of waiting forever', async () => {
    const hold = await ParsePool.open({ workers: 4, deadlineAt: Date.now() + 60_000 });
    try {
      await expect(
        ParsePool.open({ workers: 1, deadlineAt: Date.now() + 100 }),
      ).rejects.toMatchObject({
        code: 'TIMEOUT',
      });
    } finally {
      hold.close();
    }
    const again = await ParsePool.open({ workers: 1, deadlineAt: Date.now() + 5_000 });
    again.close();
  });
});
