// analyze_calls against hand-derived ground truth (docs/knowledge/spec/analyze_calls.md).
import { afterEach, describe, expect, it } from 'vitest';
import {
  JAVA_CALLS,
  PY_CALLS,
  TS_CALLS,
  edgeKeys,
  makeRepo,
  runCalls,
  short,
  type CallGround,
  type Fixture,
} from '../helpers/m7b.ts';

let fx: Fixture | undefined;
afterEach(() => fx?.cleanup());

const cases: [string, CallGround][] = [
  ['TypeScript', TS_CALLS],
  ['Python', PY_CALLS],
  ['Java', JAVA_CALLS],
];

describe.each(cases)('%s call graph ground truth', (_name, gt) => {
  it('has exactly the expected edges, unresolved flags, counts and skip counters', async () => {
    fx = makeRepo(gt.files, 'm7b-');
    const { result, graph } = await runCalls(fx);
    expect(short(edgeKeys(graph))).toEqual(gt.edges);
    const flagged = graph.edges
      .filter((e) => e.unresolved)
      .map((e) => `${e.source}>${e.target}`.replaceAll('fn:', '').replaceAll('ctor:', ''))
      .sort();
    expect(flagged).toEqual([...gt.unresolved].sort());
    for (const e of graph.edges) {
      const key = `${e.source}>${e.target}`.replaceAll('fn:', '').replaceAll('ctor:', '');
      expect(e.attrs.count, key).toBe(gt.counts?.[key] ?? 1);
      expect(e.kind).toBe('call');
    }
    expect(result.summary.callSites.total).toBe(gt.total);
    expect(result.summary.callSites.skipped).toEqual(gt.skipped);
    const unresolvedSites = graph.edges
      .filter((e) => e.unresolved)
      .reduce((a, e) => a + (e.attrs.count as number), 0);
    expect(result.summary.callSites.unresolved + result.summary.callSites.external).toBe(
      unresolvedSites,
    );
    expect(result.truncated).toEqual([]);
  });

  it('is deterministic: same tree, byte-identical IR file name', async () => {
    fx = makeRepo(gt.files, 'm7b-');
    const a = await runCalls(fx);
    const b = await runCalls(fx);
    expect(b.result.graphFile.name).toBe(a.result.graphFile.name);
    expect(JSON.stringify(b.graph)).toBe(JSON.stringify(a.graph));
  });
});

describe('graph structure', () => {
  it('groups nodes by file and class, labels with qualified names, never with file contents', async () => {
    fx = makeRepo(TS_CALLS.files, 'm7b-');
    const { graph } = await runCalls(fx);
    const group = (id: string) => graph.nodes.find((n) => n.id === id)?.group;
    expect(group('fn:src/service.ts#Service.put')).toBe('class:src/service.ts#Service');
    expect(group('fn:src/repo.ts#helper')).toBe('file:src/repo.ts');
    const classGroup = graph.groups.find((g) => g.id === 'class:src/service.ts#Service');
    expect(classGroup?.parent).toBe('file:src/service.ts');
    expect(graph.nodes.find((n) => n.id === 'fn:src/service.ts#Service.put')?.label).toBe(
      'Service.put',
    );
    const sink = graph.nodes.find((n) => n.id === 'unresolved:dynamic-receiver:go')!;
    expect(sink).toMatchObject({
      unresolved: true,
      reason: 'dynamic-receiver',
      kind: 'unresolved',
    });
    const ext = graph.nodes.find((n) => n.id === 'ext:lodash')!;
    expect(ext).toMatchObject({ unresolved: true, reason: 'external-package', kind: 'external' });
    // every node id is a name, never code
    expect(JSON.stringify(graph)).not.toMatch(/this\.repo|new Repo|JSON\.stringify|mystery/);
  });

  it('keeps functions that make and receive no calls (mode all)', async () => {
    fx = makeRepo({ 'a.ts': 'export function lonely() { return 1; }\n' }, 'm7b-');
    const { graph, result } = await runCalls(fx);
    expect(graph.nodes.map((n) => n.id)).toEqual(['fn:a.ts#lonely']);
    expect(graph.edges).toEqual([]);
    expect(result.summary.functions).toBe(1);
  });
});

describe('modes and entries', () => {
  it('forward from an entry follows resolved calls to the depth and keeps sinks of expanded nodes', async () => {
    fx = makeRepo(TS_CALLS.files, 'm7b-');
    const d1 = await runCalls(fx, { mode: 'forward', entry: 'Service.run', depth: 1 });
    expect(short(edgeKeys(d1.graph))).toEqual([
      'src/service.ts#Service.run>src/repo.ts#Repo',
      'src/service.ts#Service.run>src/repo.ts#Repo.save',
      'src/service.ts#Service.run>unresolved:computed-callee:',
      'src/service.ts#Service.run>unresolved:dynamic-receiver:go',
    ]);
    // Repo.save is on the boundary and calls Repo.log
    expect(d1.graph.nodes.find((n) => n.id === 'fn:src/repo.ts#Repo.save')?.attrs.hasMore).toBe(
      true,
    );
    const d2 = await runCalls(fx, { mode: 'forward', entry: 'Service.run', depth: 2 });
    expect(short(edgeKeys(d2.graph))).toContain('src/repo.ts#Repo.save>src/repo.ts#Repo.log');
    expect(d2.graph.nodes.find((n) => n.id === 'fn:src/repo.ts#Repo.save')?.attrs.hasMore).toBe(
      undefined,
    );
    expect(d2.result.summary.entry).toEqual({ id: expect.any(String), count: 1 });
  });

  it('reverse lists callers up to the depth, resolved edges only', async () => {
    fx = makeRepo(TS_CALLS.files, 'm7b-');
    const r1 = await runCalls(fx, { mode: 'reverse', entry: 'Repo.log', depth: 1 });
    expect(short(edgeKeys(r1.graph))).toEqual(['src/repo.ts#Repo.save>src/repo.ts#Repo.log']);
    const r3 = await runCalls(fx, { mode: 'reverse', entry: 'Repo.log', depth: 4 });
    expect(short(edgeKeys(r3.graph))).toEqual(
      [
        'src/main.ts#main>src/service.ts#Service.put',
        'src/main.ts#main>src/service.ts#Service.run',
        'src/main.ts#main2>src/main.ts#main',
        'src/repo.ts#Repo.save>src/repo.ts#Repo.log',
        'src/service.ts#Service.put>src/repo.ts#Repo.save',
        'src/service.ts#Service.run>src/repo.ts#Repo.save',
      ].sort(),
    );
  });

  it('shows recursion cycles without expanding twice', async () => {
    fx = makeRepo(TS_CALLS.files, 'm7b-');
    const { graph } = await runCalls(fx, { mode: 'forward', entry: 'main', depth: 20 });
    const keys = short(edgeKeys(graph));
    expect(keys).toContain('src/main.ts#main>src/main.ts#main2');
    expect(keys).toContain('src/main.ts#main2>src/main.ts#main');
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('accepts the full id, a class name (its constructors) and rejects unknown or ambiguous entries', async () => {
    fx = makeRepo({ ...TS_CALLS.files, ...PY_CALLS.files }, 'm7b-');
    const byId = await runCalls(fx, { mode: 'forward', entry: 'src/repo.ts#Repo.save', depth: 1 });
    expect(short(edgeKeys(byId.graph))).toEqual(['src/repo.ts#Repo.save>src/repo.ts#Repo.log']);
    const byClass = await runCalls(fx, { mode: 'forward', entry: 'User', depth: 1 });
    expect(byClass.result.summary.entry?.count).toBe(1);
    await expect(runCalls(fx, { mode: 'forward', entry: 'nothingLikeThis' })).rejects.toMatchObject(
      { code: 'INVALID_INPUT', detail: { path: 'entry' } },
    );
    // `helper` exists in src/repo.ts and app/util.py
    await expect(runCalls(fx, { mode: 'forward', entry: 'helper' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      detail: { path: 'entry', hint: expect.stringContaining('app/util.py#helper') },
    });
    await expect(runCalls(fx, { mode: 'forward' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      detail: { path: 'entry' },
    });
  });
});

describe('flags', () => {
  it('externals false and unresolved false drop those nodes and edges but keep the counts', async () => {
    fx = makeRepo(TS_CALLS.files, 'm7b-');
    const full = await runCalls(fx);
    const lean = await runCalls(fx, { externals: false, unresolved: false });
    expect(lean.graph.nodes.some((n) => n.unresolved)).toBe(false);
    expect(lean.graph.edges.some((e) => e.unresolved)).toBe(false);
    expect(lean.result.summary.callSites).toEqual(full.result.summary.callSites);
    expect(lean.result.summary.unresolved.byReason).toEqual(
      full.result.summary.unresolved.byReason,
    );
  });

  it('maxNodes keeps the most connected internal nodes and reports truncation', async () => {
    fx = makeRepo(TS_CALLS.files, 'm7b-');
    const { graph, result } = await runCalls(fx, { maxNodes: 10 });
    expect(graph.nodes.length).toBe(10);
    expect(result.truncated).toContain('nodes');
    const ids = new Set(graph.nodes.map((n) => n.id));
    for (const e of graph.edges) {
      expect(ids.has(e.source)).toBe(true);
      expect(ids.has(e.target)).toBe(true);
    }
  });
});
