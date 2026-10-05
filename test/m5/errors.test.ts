// Structured errors, caps and label sanitizing for the M5 builders (unit level; e2e covers the tools).
import { describe, expect, it } from 'vitest';
import { buildStructure } from '../../src/ds/build/index.ts';
import { DiagramError } from '../../src/errors.ts';
import { ModelError } from '../../src/ds/common.ts';
import { parseDsParams, parseTraceParams } from '../../src/ds/schema.ts';
import { buildTrace } from '../../src/ds/trace/index.ts';
import { drawStructure } from '../../src/render/m5/index.ts';
import { safeText } from '../../src/render/m5/kit.ts';

function run(kind: string, params: unknown) {
  return buildStructure(kind, parseDsParams(kind as never, params));
}
const fails = (fn: () => unknown): DiagramError | ModelError => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DiagramError || e instanceof ModelError) return e;
    throw e;
  }
  throw new Error('expected failure');
};

describe('structured errors', () => {
  it('schema errors carry params.<path>, expected and got', () => {
    const e = fails(() => parseDsParams('bst', { keys: [1, 'x', {}] })) as DiagramError;
    expect(e.code).toBe('INVALID_INPUT');
    expect(e.detail.path).toBe('params.keys[2]');
    expect(e.issues.length).toBeGreaterThan(0);
    const u = fails(() => parseDsParams('bst', { keyz: [] })) as DiagramError;
    expect(u.detail.path).toBe('params');
    expect(u.detail.got).toContain('keyz');
    const op = fails(() => parseDsParams('stack', { ops: [{ op: 'peek' }] })) as DiagramError;
    expect(op.detail.path).toBe('params.ops[0].op');
  });

  it('rejects non-objects, __proto__ and absurd arrays before parsing', () => {
    for (const bad of [undefined, null, 3, [], 'x'])
      expect((fails(() => parseDsParams('bst', bad)) as DiagramError).detail.path).toBe('params');
    const proto = JSON.parse('{"keys":[1],"__proto__":{"x":1}}');
    expect((fails(() => parseDsParams('bst', proto)) as DiagramError).detail.path).toBe(
      'params.__proto__',
    );
    const huge = fails(() =>
      parseTraceParams('sorting-frames', { algorithm: 'bubble', values: new Array(5001).fill(1) }),
    ) as DiagramError;
    expect(huge.code).toBe('LIMIT_EXCEEDED');
  });

  it('array caps are LIMIT_EXCEEDED with a hint', () => {
    const e = fails(() =>
      parseDsParams('bst', { keys: Array.from({ length: 201 }, (_, i) => i) }),
    ) as DiagramError;
    expect(e.code).toBe('LIMIT_EXCEEDED');
    expect(e.detail).toMatchObject({ path: 'params.keys', got: 201 });
    expect(e.detail.hint).toBeTruthy();
  });

  it('mixed key types, empty pops, bad indexes, unknown endpoints', () => {
    expect((fails(() => run('bst', { keys: [1, 'a'] })) as ModelError).path).toBe('params.keys[1]');
    expect((fails(() => run('stack', { ops: [{ op: 'pop' }] })) as ModelError).path).toBe(
      'params.ops[0]',
    );
    expect((fails(() => run('queue', { ops: [{ op: 'enqueue' }] })) as ModelError).path).toBe(
      'params.ops[0].value',
    );
    expect(
      (
        fails(() =>
          run('singly-linked-list', { values: [1], ops: [{ op: 'remove', index: 4 }] }),
        ) as ModelError
      ).path,
    ).toBe('params.ops[0]');
    expect(
      (fails(() => run('graph', { nodes: ['a'], edges: [{ from: 'a', to: 'b' }] })) as ModelError)
        .path,
    ).toBe('params.edges[0].to');
    expect((fails(() => run('heap', { ops: [{ op: 'extract' }] })) as ModelError).code).toBe(
      'INVALID_INPUT',
    );
    expect((fails(() => run('union-find', { ops: [] })) as ModelError).path).toBe('params');
    expect(
      (
        fails(() =>
          run('union-find', { size: 2, ops: [{ op: 'union', a: 0, b: 5 }] }),
        ) as ModelError
      ).path,
    ).toBe('params.ops[0].b');
    expect(
      (fails(() => run('segment-tree', { values: [1, 2], query: { l: 0, r: 2 } })) as ModelError)
        .path,
    ).toBe('params.query.r');
    expect((fails(() => run('skip-list', { keys: [1, 2], heights: [1] })) as ModelError).path).toBe(
      'params.heights',
    );
    expect(
      (
        fails(() => run('stack', { ops: [{ op: 'push', value: 1, index: 2 }] })) as
          DiagramError | ModelError
      ).code,
    ).toBeDefined();
  });

  it('derived caps: trie nodes, hash capacity, tree size over time, list size', () => {
    const words = Array.from({ length: 100 }, (_, i) => String.fromCharCode(0x4e00 + i) + 'abcde');
    expect(fails(() => run('trie', { words })).code).toBe('LIMIT_EXCEEDED');
    expect(
      fails(() => run('hash-table', { mode: 'open-addressing', capacity: 2, keys: [1, 2, 3] }))
        .code,
    ).toBe('LIMIT_EXCEEDED');
    expect(
      fails(() =>
        run('singly-linked-list', {
          values: Array.from({ length: 60 }, (_, i) => i),
          ops: [{ op: 'push_back', value: 1 }],
        }),
      ).code,
    ).toBe('LIMIT_EXCEEDED');
    const ops = Array.from({ length: 201 }, (_, i) => ({ op: 'insert', key: i }));
    expect(fails(() => run('avl-tree', { ops })).code).toBe('LIMIT_EXCEEDED');
    // deletes keep the alive count low, so many inserts are fine
    const churn = Array.from({ length: 150 }, (_, i) => [
      { op: 'insert', key: i },
      { op: 'delete', key: i },
    ]).flat();
    expect(() => run('red-black-tree', { ops: churn })).not.toThrow();
    expect(
      fails(() =>
        buildTrace(
          'recursion-tree',
          parseTraceParams('recursion-tree', { fn: 'fibonacci', n: 15 }),
        ),
      ).code,
    ).toBe('LIMIT_EXCEEDED');
    expect(
      fails(() =>
        buildTrace(
          'bfs-dfs-trace',
          parseTraceParams('bfs-dfs-trace', {
            traversal: 'bfs',
            edges: [],
            start: 'Q',
            nodes: ['A'],
          }),
        ),
      ).code,
    ).toBe('INVALID_INPUT');
  });
});

describe('review regressions', () => {
  it('vertex names that read the same after cleaning are rejected', () => {
    const e = fails(() =>
      run('graph', { nodes: [' ', String.fromCharCode(1)], edges: [] }),
    ) as ModelError;
    expect(e.path).toBe('params.nodes[1]');
    const d = fails(() =>
      buildTrace(
        'bfs-dfs-trace',
        parseTraceParams('bfs-dfs-trace', {
          traversal: 'bfs',
          edges: [{ from: 'a', to: 'a' + String.fromCharCode(0x200b) }],
          start: 'a',
        }),
      ),
    ) as ModelError;
    expect(d.code).toBe('INVALID_INPUT');
  });

  it('quadratic probing failure explains itself', () => {
    const e = fails(() =>
      run('hash-table', {
        mode: 'open-addressing',
        capacity: 4,
        probing: 'quadratic',
        keys: [0, 4, 8],
      }),
    ) as ModelError;
    expect(e.code).toBe('LIMIT_EXCEEDED');
    expect(e.hint).toMatch(/quadratic/);
  });

  it('an empty b-tree is an empty drawing, like the binary trees', () => {
    const b = run('b-tree', { keys: [] });
    expect(b.summary).toEqual({ keys: 0, nodes: 0, height: 0 });
    expect(drawStructure(b.model, 'light').svg).toContain('(empty tree)');
  });

  it('trace sheet sizes are whole pixels', async () => {
    const { drawTraceSheet } = await import('../../src/render/m5/index.ts');
    const b = buildTrace(
      'call-stack-snapshot',
      parseTraceParams('call-stack-snapshot', { fn: 'gcd', a: 48, b: 18 }),
    );
    const svg = drawTraceSheet(b.model, b.model.frames.length, 'light').svg;
    expect(svg).toMatch(/<svg [^>]*width="\d+" height="\d+" viewBox="0 0 \d+ \d+"/);
  });
});

describe('label safety', () => {
  const chr = String.fromCharCode;
  it('safeText replaces control, bidi, zero-width, noncharacters, C1 and lone surrogates', () => {
    for (const bad of [
      0, 10, 0x7f, 0x85, 0x200b, 0x2028, 0x202e, 0x2066, 0xfeff, 0xfffe, 0xffff, 0xfdd0, 0xd800,
      0xdfff, 0xe0001,
    ])
      expect(
        safeText(`a${bad > 0xffff ? String.fromCodePoint(bad) : chr(bad)}b`),
        `U+${bad.toString(16)}`,
      ).toBe('a b');
    expect(safeText('ok <&> "x"')).toBe('ok <&> "x"');
    expect(safeText('\u{1f600}')).toBe('\u{1f600}');
  });

  it('hostile keys never reach the SVG unescaped and keys that clean to nothing are drawn as (blank)', () => {
    const hostile = [
      '<script>alert(1)</script>',
      `q"u'o&amp;t`,
      chr(0x202e) + chr(0),
      '</title><g onload="x()">',
    ];
    for (const kind of ['bst', 'heap', 'array', 'skip-list', 'b-tree'] as const) {
      const params = kind === 'heap' || kind === 'array' ? { values: hostile } : { keys: hostile };
      const { svg } = drawStructure(run(kind, params).model, 'light');
      expect(svg).not.toContain('<script');
      expect(svg).not.toContain('onload="x()"');
      expect(svg).not.toContain('</title><g');
      expect(svg).toContain('(blank)');
      // eslint-disable-next-line no-control-regex
      expect(svg).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f‮￾]/);
    }
  });
});
