import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { queryCycles, queryLayers } from '../../src/graph/query.ts';
import {
  JAVA_REPO,
  PY_REPO,
  TS_CYCLES,
  TS_REPO,
  makeRepo,
  precisionRecall,
  type Fixture,
  type GroundTruth,
} from '../helpers/m4-fixtures.ts';
import { analyze, edgeKeys } from '../helpers/m4-run.ts';

const fixtures: Fixture[] = [];
afterAll(() => fixtures.forEach((f) => f.cleanup()));
const repo = (files: GroundTruth['files'] | Record<string, string | Buffer>) => {
  const f = makeRepo(files);
  fixtures.push(f);
  return f;
};

function expectGroundTruth(
  name: string,
  gt: GroundTruth,
  g: Awaited<ReturnType<typeof analyze>>['graph'],
) {
  const actual = edgeKeys(g);
  const { precision, recall } = precisionRecall(actual, gt.edges);
  console.info(
    `[m4] ${name}: edges=${actual.length} precision=${precision.toFixed(3)} recall=${recall.toFixed(3)}`,
  );
  expect(actual).toEqual([...gt.edges].sort());
  expect(precision).toBe(1);
  expect(recall).toBe(1);
  const unresolved = g.edges
    .filter((e) => e.unresolved)
    .map((e) => `${e.source}>${e.target}`)
    .sort();
  expect(unresolved).toEqual([...gt.unresolved].sort());
  for (const e of g.edges.filter((x) => x.unresolved)) expect(e.reason).toBeTruthy();
  for (const [flag, list] of Object.entries(gt.flags ?? {})) {
    const have = g.edges
      .filter((e) => e.attrs[flag] === true)
      .map((e) => `${e.source}>${e.target}`)
      .sort();
    expect(have, `edges with attrs.${flag}`).toEqual([...list].sort());
  }
}

describe('analyze_imports ground truth', () => {
  it('TypeScript monorepo: edges, flags, cycles and the layer violation', async () => {
    const fx = repo(TS_REPO.files);
    const { result, graph } = await analyze(fx);
    expectGroundTruth('typescript', TS_REPO, graph);

    // nodes: files + one asset + ext + unresolved; folders become groups
    const ids = new Set(graph.nodes.map((n) => n.id));
    expect(ids.has('packages/app/src/style.css')).toBe(true);
    expect(graph.nodes.find((n) => n.id === 'packages/app/src/style.css')!.kind).toBe('asset');
    expect(graph.nodes.find((n) => n.id === 'ext:node:fs')).toMatchObject({
      kind: 'package',
      attrs: { builtin: true },
    });
    expect(graph.nodes.find((n) => n.id === 'packages/lib/src/core.ts')).toMatchObject({
      label: 'core.ts',
      kind: 'file',
      group: 'packages/lib/src',
      attrs: { language: 'TypeScript', loc: 3 },
    });
    expect(graph.groups.map((x) => x.id)).toEqual([
      'packages',
      'packages/app',
      'packages/app/src',
      'packages/app/src/ui',
      'packages/lib',
      'packages/lib/src',
    ]);
    expect(graph.groups.find((x) => x.id === 'packages/app/src')!.parent).toBe('packages/app');

    // cycles (analyzer summary and query_graph agree with the hand-derived components)
    expect(result.cycles).toMatchObject({ count: 2, nodes: 5, countIgnoringTypeOnly: 2 });
    const q = queryCycles({ graph, check: () => undefined }, { limit: 10, maxMembers: 10 });
    expect(q.sccs.map((s) => s.members).sort()).toEqual(
      [...TS_CYCLES].map((c) => [...c].sort()).sort(),
    );

    // layer rule: the app layer may import the lib layer, never the reverse
    const layers = queryLayers(
      { graph, check: () => undefined },
      { limit: 10, maxMembers: 10 },
      {
        layers: [
          { name: 'app', patterns: ['packages/app/**'] },
          { name: 'lib', patterns: ['packages/lib/**'] },
        ],
        strict: false,
      },
    );
    expect(layers.violations).toEqual([
      {
        source: 'packages/lib/src/util.ts',
        target: 'packages/app/src/lazy.ts',
        from: 'lib',
        to: 'app',
        kind: 'upward',
      },
    ]);

    // summary
    expect(result.summary.unresolved).toMatchObject({ imports: 2, edges: 2, nodes: 2 });
    expect(result.summary.unresolved.byReason.map((r) => r.code).sort()).toEqual([
      'non-literal-dynamic-import',
      'relative-not-found',
    ]);
    expect(result.summary.resolution).toMatchObject({ localPackages: 2, tsconfigs: 2 });
    expect(result.summary.externals.packages).toBe(2);
    expect(result.summary.languages).toEqual([
      { language: 'TypeScript', files: 7, loc: expect.any(Number) },
      { language: 'JavaScript', files: 1, loc: 1 },
    ]);
    expect(result.truncated).toEqual([]);
  });

  it('Python: packages, relative imports, namespace packages, TYPE_CHECKING, importlib', async () => {
    const { result, graph } = await analyze(repo(PY_REPO.files));
    expectGroundTruth('python', PY_REPO, graph);
    expect(graph.nodes.find((n) => n.id === 'ext:os')).toMatchObject({
      attrs: { stdlib: true, languages: 'Python' },
    });
    expect(graph.nodes.find((n) => n.id === 'ext:numpy')!.attrs.stdlib).toBeUndefined();
    expect(result.summary.notEdges.namespacePackages).toBe(1);
    expect(result.summary.unresolved.byReason.map((r) => r.code).sort()).toEqual([
      'non-literal-python-import',
      'python-beyond-top',
    ]);
  });

  it('Java: source roots from package declarations, wildcard, static, nested, externals', async () => {
    const { result, graph } = await analyze(repo(JAVA_REPO.files));
    expectGroundTruth('java', JAVA_REPO, graph);
    expect(graph.nodes.find((n) => n.id === 'ext:java.util')).toMatchObject({
      attrs: { jdk: true },
    });
    // the wildcard edge to Item is flagged; the plain import of Service merged with a static one is not
    const toItem = graph.edges.find(
      (e) => e.source.endsWith('Main.java') && e.target.endsWith('model/Item.java'),
    )!;
    expect(toItem.attrs).toMatchObject({ wildcard: true });
    const toService = graph.edges.find(
      (e) => e.source.endsWith('Main.java') && e.target.endsWith('core/Service.java'),
    )!;
    expect(toService.attrs).toMatchObject({ count: 2 });
    expect(toService.attrs.static).toBeUndefined();
    expect(result.summary.notEdges.unusedWildcards).toBe(0);
    expect(result.cycles.count).toBe(1);
  });

  it('produces the exact IR for a small mixed repo', async () => {
    const fx = repo({
      'a.ts': "import { b } from './lib/b';\nimport x from 'x';\n",
      'lib/b.ts': "import './missing';\n",
      'tool.py': 'import a_mod\n',
    });
    const { graph } = await analyze(fx);
    expect(graph).toEqual({
      version: 1,
      directed: true,
      nodes: [
        { id: 'a.ts', label: 'a.ts', kind: 'file', attrs: { language: 'TypeScript', loc: 2 } },
        { id: 'ext:a_mod', label: 'a_mod', kind: 'package', attrs: { languages: 'Python' } },
        { id: 'ext:x', label: 'x', kind: 'package', attrs: { languages: 'TypeScript' } },
        {
          id: 'lib/b.ts',
          label: 'b.ts',
          kind: 'file',
          group: 'lib',
          attrs: { language: 'TypeScript', loc: 1 },
        },
        { id: 'tool.py', label: 'tool.py', kind: 'file', attrs: { language: 'Python', loc: 1 } },
        {
          id: 'unresolved:lib/missing',
          label: 'lib/missing',
          kind: 'unresolved',
          attrs: { code: 'relative-not-found' },
          unresolved: true,
          reason:
            'relative import matches no analyzed file (missing, ignored by .gitignore, or generated)',
        },
      ],
      edges: [
        { source: 'a.ts', target: 'ext:x', kind: 'import', attrs: { count: 1, line: 2 } },
        { source: 'a.ts', target: 'lib/b.ts', kind: 'import', attrs: { count: 1, line: 1 } },
        {
          source: 'lib/b.ts',
          target: 'unresolved:lib/missing',
          kind: 'import',
          attrs: { count: 1, line: 1 },
          unresolved: true,
          reason:
            'relative import matches no analyzed file (missing, ignored by .gitignore, or generated)',
        },
        { source: 'tool.py', target: 'ext:a_mod', kind: 'import', attrs: { count: 1, line: 1 } },
      ],
      groups: [{ id: 'lib', label: 'lib', attrs: {} }],
      meta: {},
      provenance: { analyzer: 'imports', version: '0.1.0' },
    });
  });

  it('externals:false drops ext nodes but counts them', async () => {
    const { result, graph } = await analyze(
      repo({ 'a.ts': "import x from 'x'; import y from 'y';\n" }),
      {
        externals: false,
      },
    );
    expect(graph.nodes.map((n) => n.id)).toEqual(['a.ts']);
    expect(result.summary.externals).toMatchObject({ omitted: 2, packages: 0 });
  });

  it('resolution details: extension order, index files, .js to .ts, jsx, package main, #imports', async () => {
    const fx = repo({
      'package.json':
        '{ "name": "root", "imports": { "#util/*": "./src/util/*.ts", "#cfg": { "default": "./src/cfg.ts" } } }',
      'src/a.ts':
        "import './b';\nimport './dir';\nimport './c.js';\nimport './pk';\nimport '#util/x';\nimport '#cfg';\nimport './both';\nimport './nope.js';\n",
      'src/b.ts': '',
      'src/dir/index.ts': '',
      'src/c.ts': '',
      'src/pk/package.json': '{ "main": "lib/entry.js" }',
      'src/pk/lib/entry.js': '',
      'src/util/x.ts': '',
      'src/cfg.ts': '',
      'src/both.ts': '',
      'src/both.js': '',
      'src/m.js': "import './b';\nimport './both';\n",
    });
    const { graph } = await analyze(fx);
    expect(edgeKeys(graph).filter((e) => e.startsWith('src/a.ts'))).toEqual([
      'src/a.ts>src/b.ts',
      'src/a.ts>src/both.ts',
      'src/a.ts>src/c.ts',
      'src/a.ts>src/cfg.ts',
      'src/a.ts>src/dir/index.ts',
      'src/a.ts>src/pk/lib/entry.js',
      'src/a.ts>src/util/x.ts',
      'src/a.ts>unresolved:src/nope.js',
    ]);
    // a JavaScript importer prefers .js over .ts for an extensionless path
    expect(edgeKeys(graph)).toContain('src/m.js>src/both.js');
    expect(edgeKeys(graph)).toContain('src/m.js>src/b.ts');
  });

  it('is deterministic: identical IR text across runs', async () => {
    const fx = repo(TS_REPO.files);
    const texts = new Set<string>();
    const names = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const { result } = await analyze(fx);
      texts.add(readFileSync(result.graphFile.path, 'utf8'));
      names.add(result.graphFile.name);
    }
    expect(texts.size).toBe(1);
    expect(names.size).toBe(1);
  });
});
