// Regression tests for the M4 review findings (resolution corner cases, glob bounds, collapse validity).
import { afterAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { DiagramError } from '../../src/errors.ts';
import { compileGlob, compileGlobs } from '../../src/graph/glob.ts';
import { collapse, filter } from '../../src/graph/transform.ts';
import { makeRepo, type Fixture } from '../helpers/m4-fixtures.ts';
import { mkGraph } from '../helpers/m4-graph.ts';
import { analyze, edgeKeys } from '../helpers/m4-run.ts';

const fixtures: Fixture[] = [];
afterAll(() => fixtures.forEach((f) => f.cleanup()));
const repo = (files: Record<string, string>) => {
  const f = makeRepo(files, 'm4rev-');
  fixtures.push(f);
  return f;
};

describe('glob bounds', () => {
  it('rejects unterminated classes and braces, and patterns that are too complex', () => {
    expect(() => compileGlob('src/[a-')).toThrow(/character class/);
    expect(() => compileGlob('src/{a,b')).toThrow(/brace/);
    const heavy = `{${Array.from({ length: 40 }, (_, i) => `a${i}`).join(',')}}${'*?'.repeat(40)}`;
    expect(heavy.length).toBeLessThanOrEqual(256);
    expect(() => compileGlob(heavy)).toThrow(/too complex/);
    expect(() => compileGlobs(Array.from({ length: 60 }, () => `${'a*'.repeat(40)}b`))).toThrow(
      /too complex/,
    );
  });

  it('filter checks the deadline per node, so a slow pattern set cannot run unbounded', () => {
    const ids = Array.from({ length: 50 }, (_, i) => `n${i}`);
    const g = mkGraph(ids, []);
    let calls = 0;
    const check = () => {
      if (++calls > 10)
        throw new DiagramError('TIMEOUT', 'transform exceeded', { expected: '<= 1 ms' });
    };
    expect(() => filter(g, { include: ['n*'] }, check)).toThrow(DiagramError);
    expect(calls).toBe(11);
  });
});

describe('collapse keeps the IR valid', () => {
  it('drops group references from kept nodes (the result has no groups)', () => {
    const g = GraphSchema.parse({
      version: 1,
      nodes: [
        { id: 'A', group: 'G' },
        { id: 'B', group: 'G' },
        { id: 'ext:x', kind: 'package', group: 'G' },
        { id: 'G/a.ts', group: 'G' },
      ],
      edges: [
        { source: 'A', target: 'B' },
        { source: 'G/a.ts', target: 'A' },
      ],
      groups: [{ id: 'G' }],
    });
    for (const by of ['path', 'group'] as const) {
      const r = collapse(g, { by, depth: 1 });
      expect(GraphSchema.safeParse(r.graph).success, by).toBe(true);
      expect(r.graph.nodes.every((n) => n.group === undefined)).toBe(true);
      if (by === 'path') expect(r.graph.nodes.map((n) => n.id)).toContain('A');
    }
  });
});

describe('resolution corner cases', () => {
  it('Python: a stray module or namespace directory does not shadow the standard library', async () => {
    const fx = repo({
      'scripts/logging.py': 'x = 1\n',
      'email/readme.py': 'y = 2\n',
      'app.py': 'import logging\nimport email\nimport json\n',
      'tools/json.py': 'z = 3\n',
    });
    const { graph } = await analyze(fx);
    expect(edgeKeys(graph).filter((e) => e.startsWith('app.py'))).toEqual([
      'app.py>ext:email',
      'app.py>ext:json',
      'app.py>ext:logging',
    ]);
    expect(graph.nodes.find((n) => n.id === 'ext:logging')!.attrs.stdlib).toBe(true);
  });

  it('Java: wildcard import of a nested class resolves to the outer class file', async () => {
    const fx = repo({
      'a/Outer.java': 'package com.app;\npublic class Outer { public static class Inner {} }\n',
      'b/User.java': 'package com.other;\nimport com.app.Outer.*;\nclass User { Inner i; }\n',
    });
    const { graph } = await analyze(fx);
    expect(edgeKeys(graph)).toEqual(['b/User.java>a/Outer.java']);
  });

  it('JS: bare "test", "sqlite" and "sea" are npm packages; only the node: prefix is a built-in', async () => {
    const fx = repo({
      'a.js':
        "import 'test';\nimport 'sqlite';\nimport 'sea';\nimport 'node:test';\nimport 'fs';\n",
    });
    const { graph } = await analyze(fx);
    expect(edgeKeys(graph)).toEqual([
      'a.js>ext:node:fs',
      'a.js>ext:node:test',
      'a.js>ext:sea',
      'a.js>ext:sqlite',
      'a.js>ext:test',
    ]);
  });

  it('JS: "$&" in an alias capture is a literal path, not a replacement pattern', async () => {
    const fx = repo({
      'tsconfig.json':
        '{ "compilerOptions": { "baseUrl": ".", "paths": { "@x/*": ["lib/*.ts"] } } }',
      'lib/real.ts': '',
      'a.ts': "import '@x/$&';\nimport '@x/real';\n",
    });
    const { graph } = await analyze(fx);
    const keys = edgeKeys(graph);
    expect(keys).toContain('a.ts>lib/real.ts');
    expect(keys.filter((k) => k.startsWith('a.ts>'))).toHaveLength(2);
    expect(graph.edges.some((e) => e.source === 'a.ts' && e.unresolved)).toBe(true);
  });

  it('JS: later tsconfig extends entries override field by field (baseUrl survives a paths-only parent)', async () => {
    const fx = repo({
      'base.json': '{ "compilerOptions": { "baseUrl": "." } }',
      'other.json': '{ "compilerOptions": { "paths": { "@o/*": ["o/*"] } } }',
      'tsconfig.json': '{ "extends": ["./base.json", "./other.json"] }',
      'o/m.ts': '',
      'plain/p.ts': '',
      'a.ts': "import '@o/m';\nimport 'plain/p';\n",
    });
    const { graph } = await analyze(fx);
    expect(edgeKeys(graph).filter((k) => k.startsWith('a.ts'))).toEqual([
      'a.ts>o/m.ts',
      'a.ts>plain/p.ts',
    ]);
  });

  it('reports package.json files beyond the cap', async () => {
    const files: Record<string, string> = { 'a.ts': '' };
    for (let i = 0; i < 5_003; i++) files[`p${i}/package.json`] = `{ "name": "p${i}" }`;
    const { result } = await analyze(repo(files));
    expect(result.truncated).toContain('maxPackageJson');
  });
});

describe('edge flags', () => {
  it('a type-only dynamic reference is typeOnly, not dynamic; a non-literal import() is not flagged dynamic', async () => {
    const fx = repo({
      'a.ts': "type U = typeof import('./b');\nconst c = import('./c');\nconst d = import(name);\n",
      'b.ts': '',
      'c.ts': '',
    });
    const { graph } = await analyze(fx);
    const attrs = (t: string) =>
      graph.edges.find((e) => e.source === 'a.ts' && e.target === t)!.attrs;
    expect(attrs('b.ts')).toMatchObject({ typeOnly: true });
    expect(attrs('b.ts').dynamic).toBeUndefined();
    expect(attrs('c.ts')).toMatchObject({ dynamic: true });
    expect(attrs('unresolved:non-literal-dynamic-import').dynamic).toBeUndefined();
  });
});

describe('analyze result counters', () => {
  it('counts binary and oversized source files in files.skipped, not only in the summary', async () => {
    const fx = repo({ 'bin.js': `x${String.fromCharCode(0)}y`, 'ok.ts': '' });
    const { result } = await analyze(fx);
    expect(result.files.skipped.binary).toBe(1);
    expect(result.summary.skipped.binary).toBe(1);
  });
});
