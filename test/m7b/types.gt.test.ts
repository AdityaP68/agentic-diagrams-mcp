// analyze_types against hand-derived ground truth (docs/knowledge/spec/analyze_types.md).
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { makeRepo, runCalls, runTypes, type Fixture } from '../helpers/m7b.ts';
import { JAVA_TYPES, PY_TYPES, TS_TYPES, type TypeGround } from '../helpers/m7b-types.ts';

let fx: Fixture | undefined;
afterEach(() => fx?.cleanup());

const strip = (s: string): string => s.replaceAll('type:', '');
const isMember = (k: string): boolean => k.startsWith('field:') || k.startsWith('method:');
const cases: [string, TypeGround][] = [
  ['TypeScript', TS_TYPES],
  ['Python', PY_TYPES],
  ['Java', JAVA_TYPES],
];

describe.each(cases)('%s type diagram ground truth', (_name, gt) => {
  it('has exactly the expected nodes, edges, flags and members', async () => {
    fx = makeRepo(gt.files, 'm7b-');
    const { graph, result } = await runTypes(fx);
    const nodes = Object.fromEntries(graph.nodes.map((n) => [strip(n.id), n.kind]));
    expect(nodes).toEqual(gt.nodes);
    const edgeKey = (e: (typeof graph.edges)[number]) =>
      `${strip(e.source)}>${strip(e.target)}:${e.kind}`;
    expect(graph.edges.map(edgeKey).sort()).toEqual(gt.edges);
    expect(
      graph.edges
        .filter((e) => e.unresolved)
        .map(edgeKey)
        .sort(),
    ).toEqual([...gt.unresolved].sort());
    for (const [id, want] of Object.entries(gt.members)) {
      const node = graph.nodes.find((n) => strip(n.id) === id)!;
      const got = Object.fromEntries(Object.entries(node.attrs).filter(([k]) => isMember(k)));
      expect(got, id).toEqual(want);
    }
    expect(result.truncated).toEqual([]);
    expect(result.summary.nodes).toBe(graph.nodes.length);
    expect(result.summary.edges).toBe(graph.edges.length);
  });

  it('is deterministic and every sink node says why it is unresolved', async () => {
    fx = makeRepo(gt.files, 'm7b-');
    const a = await runTypes(fx);
    const b = await runTypes(fx);
    expect(b.result.graphFile.name).toBe(a.result.graphFile.name);
    for (const n of a.graph.nodes.filter((x) => x.unresolved)) expect(n.reason).toBeTruthy();
  });
});

describe('details', () => {
  it('records declared kinds, outer types and decorator marks', async () => {
    fx = makeRepo({ ...PY_TYPES.files, ...JAVA_TYPES.files }, 'm7b-');
    const { graph } = await runTypes(fx);
    const node = (id: string) => graph.nodes.find((n) => n.id === id)!;
    expect(node('type:app/models.py#Greeter').attrs.declaredKind).toBe('protocol');
    expect(node('type:app/models.py#Owner').attrs.marks).toBe('dataclass');
    expect(node('type:j/p/Circle.java#Circle.Pair').attrs).toMatchObject({
      declaredKind: 'record',
      outer: 'Circle',
    });
    // two types in j/p (Circle and its nested record): the folder group (default groupBy)
    expect(node('type:j/p/Circle.java#Circle').group).toBe('dir:j/p');
  });

  it('includeSignatureTypes adds uses edges, memberLimit counts what it drops', async () => {
    fx = makeRepo(TS_TYPES.files, 'm7b-');
    const uses = await runTypes(fx, { includeSignatureTypes: true });
    const keys = uses.graph.edges
      .filter((e) => e.kind === 'uses')
      .map((e) => `${e.source}>${e.target}`);
    expect(keys).toContain('type:src/shapes.ts#Circle>type:src/shapes.ts#Point');
    const lean = await runTypes(fx, { memberLimit: 1 });
    const circle = lean.graph.nodes.find((n) => n.id === 'type:src/shapes.ts#Circle')!;
    expect(Object.keys(circle.attrs).filter(isMember)).toHaveLength(1);
    expect(circle.attrs.membersTruncated).toBe(4);
    expect(lean.result.truncated).toContain('members');
    expect(lean.result.summary.members.dropped).toBeGreaterThan(0);
  });

  it('externals false and unresolved false drop those nodes and edges', async () => {
    fx = makeRepo(TS_TYPES.files, 'm7b-');
    const { graph } = await runTypes(fx, { externals: false, unresolved: false });
    expect(graph.nodes.some((n) => n.unresolved)).toBe(false);
    expect(graph.edges.some((e) => e.unresolved)).toBe(false);
  });

  it('mermaid: true writes a valid classDiagram next to the IR', async () => {
    fx = makeRepo(TS_TYPES.files, 'm7b-');
    const { result } = await runTypes(fx, { mermaid: true, name: 'shapes' });
    expect(result.mermaid?.validate.ok).toBe(true);
    const text = readFileSync(result.mermaid!.path, 'utf8');
    expect(text.startsWith('classDiagram')).toBe(true);
    expect(text).toContain('<|--');
    expect(text).toContain('Circle');
    expect(result.mermaid!.path).toMatch(/shapes-types-[0-9a-f]+\.mmd$/);
  });

  it('never puts values, literals or comments into labels, ids or attrs', async () => {
    fx = makeRepo(
      {
        'a.ts': `// SECRET-COMMENT-9
export class A { token: string = "SECRET-VALUE-1"; run(p = "SECRET-DEFAULT-2") { return "SECRET-RETURN-3"; } }
`,
        'a.py': `class B:
    # SECRET-COMMENT-4
    token: str = "SECRET-VALUE-5"
    def run(self, p="SECRET-DEFAULT-6"):
        return "SECRET-RETURN-7"
`,
        'A.java': `public class A2 { String token = "SECRET-VALUE-8"; void run(String p) { String q = "SECRET-LOCAL-9"; } }
`,
      },
      'm7b-',
    );
    const t = await runTypes(fx);
    const c = await runCalls(fx);
    expect(JSON.stringify(t.graph)).not.toMatch(/SECRET/);
    expect(JSON.stringify(c.graph)).not.toMatch(/SECRET/);
  });
});
