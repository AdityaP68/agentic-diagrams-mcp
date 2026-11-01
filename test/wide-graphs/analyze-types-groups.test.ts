// analyze_types `groupBy`: folder groups (default) and file groups (v1 output).
import { afterAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';
import { makeRepo, runTypes, type Fixture } from '../helpers/m7b.ts';
import { JAVA_FILES, JAVA_ROOT, PY_FILES, TRUNCATION_FILES, TS_FILES } from './fixtures.ts';

const fixtures: Fixture[] = [];
const repo = (files: Record<string, string>) => {
  const fx = makeRepo(files, 'wide-types-');
  fixtures.push(fx);
  return fx;
};
afterAll(() => fixtures.forEach((f) => f.cleanup()));

const groupOf = (g: Graph, label: string) => g.nodes.find((n) => n.label === label)?.group;
const typeNodes = (g: Graph) =>
  g.nodes.filter((n) => n.kind !== 'external' && n.kind !== 'unresolved');
const ir = (r: { result: { graphFile: { path: string } } }) =>
  readFileSync(r.result.graphFile.path, 'utf8');
// `groupBy` is a new input, so the typed helper may not know it yet
type Over = Parameters<typeof runTypes>[1];
const over = (o: Record<string, unknown>) => o as Over;

describe('analyze_types groupBy folder (default)', () => {
  const fx = repo(JAVA_FILES);
  const run = (o: Record<string, unknown> = {}) =>
    runTypes(fx, over({ path: join(fx.root, JAVA_ROOT), ...o }));

  it('makes one flat group per directory with at least two types', async () => {
    const { graph } = await run();
    expect(graph.groups.map((g) => g.id)).toEqual(['dir:org/acme/model', 'dir:org/acme/owner']);
    expect(graph.groups.map((g) => g.label)).toEqual(['org/acme/model', 'org/acme/owner']);
    for (const g of graph.groups) expect(g.parent).toBeUndefined();
    expect(groupOf(graph, 'BaseEntity')).toBe('dir:org/acme/model');
    expect(groupOf(graph, 'NamedEntity')).toBe('dir:org/acme/model');
    for (const n of ['Owner', 'Pet', 'PetController'])
      expect(groupOf(graph, n)).toBe('dir:org/acme/owner');
  });

  it('leaves lone types, types in the analyzed directory, and external or unresolved nodes ungrouped', async () => {
    const { graph } = await run();
    expect(groupOf(graph, 'Vet')).toBeUndefined();
    expect(groupOf(graph, 'App')).toBeUndefined();
    expect(groupOf(graph, 'Top')).toBeUndefined();
    expect(groupOf(graph, 'Top2')).toBeUndefined();
    const odd = graph.nodes.filter((n) => n.unresolved);
    expect(odd.length).toBeGreaterThan(0);
    for (const n of odd) expect(n.group).toBeUndefined();
  });

  it('is the default; every group has at least two members; the IR passes GraphSchema', async () => {
    const a = await run();
    const b = await run({ groupBy: 'folder' });
    expect(ir(a)).toBe(ir(b));
    expect(() => GraphSchema.parse(a.graph)).not.toThrow();
    for (const g of a.graph.groups)
      expect(a.graph.nodes.filter((n) => n.group === g.id).length).toBeGreaterThanOrEqual(2);
  });

  it('is deterministic: two runs give byte-identical IR', async () => {
    expect(ir(await run())).toBe(ir(await run()));
  });
});

describe('analyze_types groupBy file', () => {
  it('keeps v1 file groups, single-member ones included', async () => {
    const fx = repo(JAVA_FILES);
    const { graph } = await runTypes(fx, over({ path: join(fx.root, JAVA_ROOT), groupBy: 'file' }));
    expect(graph.groups.length).toBe(typeNodes(graph).length); // one type per file in this tree
    for (const g of graph.groups) {
      expect(g.id.startsWith('file:')).toBe(true);
      expect(g.label).toBe(g.id.slice('file:'.length));
    }
    const vet = graph.groups.find((g) => g.label?.endsWith('Vet.java'));
    expect(vet).toBeDefined();
    expect(groupOf(graph, 'Vet')).toBe(vet!.id);
    for (const n of graph.nodes.filter((x) => x.unresolved)) expect(n.group).toBeUndefined();
    expect(() => GraphSchema.parse(graph)).not.toThrow();
  });
});

describe('grouping is language independent', () => {
  it('Python', async () => {
    const { graph } = await runTypes(repo(PY_FILES));
    expect(graph.groups.map((g) => g.id)).toEqual(['dir:pkg/a']);
    expect(graph.groups[0]!.label).toBe('pkg/a');
    expect(groupOf(graph, 'X')).toBe('dir:pkg/a');
    expect(groupOf(graph, 'Y')).toBe('dir:pkg/a');
    expect(groupOf(graph, 'Z')).toBeUndefined();
    expect(groupOf(graph, 'Top')).toBeUndefined();
  });
  it('TypeScript', async () => {
    const { graph } = await runTypes(repo(TS_FILES));
    expect(graph.groups.map((g) => g.id)).toEqual(['dir:src/a']);
    expect(groupOf(graph, 'X')).toBe('dir:src/a');
    expect(groupOf(graph, 'Z')).toBeUndefined();
    expect(groupOf(graph, 'Top')).toBeUndefined();
  });
});

describe('membership is counted after maxNodes truncation', () => {
  it('a directory that falls to one kept type gets no group', async () => {
    const fx = repo(TRUNCATION_FILES);
    const full = await runTypes(fx);
    expect(full.graph.groups.map((g) => g.id)).toEqual(['dir:h', 'dir:l']);
    // keeps the most connected: Hub (2 edges), H2 and L1 (1 each); L2 and Z (0) are cut
    const cut = await runTypes(fx, { maxNodes: 3 });
    expect(cut.graph.nodes.length).toBe(3);
    expect(cut.graph.groups.map((g) => g.id)).toEqual(['dir:h']);
    expect(groupOf(cut.graph, 'L1')).toBeUndefined();
    expect(() => GraphSchema.parse(cut.graph)).not.toThrow();
  });
});
