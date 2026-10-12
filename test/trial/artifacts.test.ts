// What a run left behind, read as a diagram: nodes and edges out of our Graph IR, Mermaid, DOT and Graphviz SVG, then
// scored against the truth by edge and node, independently of what the agent says in its ANSWER line.
import { describe, expect, it } from 'vitest';
import { parseDiagramFiles, scoreArtifacts } from '../../scripts/trial/artifacts.mjs';

const doc = (path: string, text: string) => ({ path, text });
const edgesOf = (text: string, path = 'x.mmd') =>
  parseDiagramFiles([doc(path, text)]).edges.map(
    (e: { s: string[]; t: string[] }) => `${e.s[0]}->${e.t[0]}`,
  );

describe('Graph IR', () => {
  const ir = JSON.stringify({
    version: 1,
    nodes: [{ id: 'lib/a.js', label: 'a.js' }, { id: 'lib/b.js' }],
    edges: [{ source: 'lib/a.js', target: 'lib/b.js', label: 'import' }],
  });
  it('reads nodes and edges, with id and label as names', () => {
    const p = parseDiagramFiles([doc('graph-1.json', ir)]);
    expect(p.edges).toHaveLength(1);
    expect(p.edges[0].s).toEqual(expect.arrayContaining(['lib/a.js', 'a.js']));
    expect(p.nodes.has('lib/b.js')).toBe(true);
  });
  it('ignores JSON that is not a graph and invalid JSON', () => {
    for (const t of [
      '{"a":1}',
      '[1,2]',
      'not json',
      '{"nodes":3,"edges":[]}',
      '{"nodes":[],"edges":[{"source":1}]}',
    ])
      expect(parseDiagramFiles([doc('x.json', t)]).edges).toEqual([]);
  });
});

describe('Mermaid', () => {
  it('flowchart: labels become names, chains and edge labels work', () => {
    const e = edgesOf(`flowchart LR
  A[Client] --> B(API)
  B -->|calls| C{{DB}}
  C -.-> D
  A --> B --> C
  subgraph s
    D ==> E["Cache"]
  end`);
    expect(e).toEqual(expect.arrayContaining(['Client->API', 'API->DB', 'DB->D', 'D->Cache']));
    expect(e).not.toContain('s->D');
  });

  it('sequence: participants with aliases, sync and reply arrows', () => {
    const e = edgesOf(`sequenceDiagram
  participant A as Alice
  participant B as Bob
  A->>B: hi
  B-->>A: ok
  A->>+B: more`);
    expect(e).toEqual(expect.arrayContaining(['Alice->Bob', 'Bob->Alice']));
  });

  it('er and class relations', () => {
    expect(
      edgesOf('erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER ||--|{ LINE : has'),
    ).toEqual(expect.arrayContaining(['CUSTOMER->ORDER', 'ORDER->LINE']));
    const c = edgesOf(
      'classDiagram\n  Animal <|-- Dog\n  Order "1" --> "*" Item\n  Cat --|> Animal',
    );
    expect(c).toEqual(expect.arrayContaining(['Dog->Animal', 'Order->Item', 'Cat->Animal']));
  });

  it('is found in markdown fences too', () => {
    const md = 'text\n```mermaid\nflowchart TD\n  X --> Y\n```\nmore';
    expect(edgesOf(md, 'er.md')).toEqual(['X->Y']);
  });
});

describe('DOT and Graphviz SVG', () => {
  it('reads plain, quoted, chained and attributed edges', () => {
    const e = edgesOf(
      'digraph g {\n  a -> b;\n  "c d" -> e [label="x"];\n  a -> b -> c;\n}',
      'g.dot',
    );
    expect(e).toEqual(expect.arrayContaining(['a->b', 'c d->e', 'b->c']));
  });
  it('reads edge titles of a Graphviz SVG', () => {
    const svg =
      '<svg><g class="edge"><title>a&#45;&gt;b</title></g><g class="node"><title>a</title></g></svg>';
    expect(edgesOf(svg, 'g.svg')).toEqual(['a->b']);
  });
});

describe('bounds and hostile input', () => {
  it('a huge or hostile file cannot hang or flood: long lines skipped, edge count capped', () => {
    const t0 = Date.now();
    const long = `A --> B ${'x'.repeat(100_000)}\n`;
    const many = Array.from({ length: 120_000 }, (_, i) => `n${i} --> n${i + 1}`).join('\n');
    const p = parseDiagramFiles([doc('a.mmd', `flowchart\n${long}${many}`)]);
    expect(p.edges.length).toBeLessThanOrEqual(100_000);
    expect(p.truncated).toBe(true);
    expect(Date.now() - t0).toBeLessThan(5_000);
  });
  it('names are plain strings: control characters are dropped', () => {
    const e = parseDiagramFiles([
      doc('a.mmd', `flowchart\n  A[${String.fromCodePoint(7)}bad] --> B`),
    ]);
    for (const x of e.edges) for (const n of [...x.s, ...x.t]) expect(n).not.toMatch(/\p{Cc}/u);
  });
});

describe('scoreArtifacts', () => {
  const truth = ['lib/a.js->lib/b.js', 'lib/b.js->lib/c.js', 'lib/a.js->lib/c.js'];
  const parsed = (text: string) => parseDiagramFiles([doc('x.mmd', `flowchart\n${text}`)]);

  it('a perfect diagram scores 1 on precision, recall and node coverage', () => {
    const s = scoreArtifacts(truth, parsed('a[a.js] --> b[b.js]\nb --> c[c.js]\na --> c'));
    expect(s).toMatchObject({
      edgePrecision: 1,
      edgeRecall: 1,
      edgeF1: 1,
      nodeCoverage: 1,
      edgesFound: 3,
    });
  });
  it('a missing edge lowers recall, an invented one lowers precision', () => {
    const s = scoreArtifacts(truth, parsed('a[a.js] --> b[b.js]\nb --> c[c.js]\nc --> d[d.js]'));
    expect(s.edgeRecall).toBeCloseTo(2 / 3);
    expect(s.edgePrecision).toBeCloseTo(2 / 3);
  });
  it('direction matters', () => {
    const s = scoreArtifacts(['lib/a.js->lib/b.js'], parsed('b[b.js] --> a[a.js]'));
    expect(s).toMatchObject({ edgePrecision: 0, edgeRecall: 0 });
  });
  it('full paths and bare names match each other; duplicates count once', () => {
    const ir = JSON.stringify({
      version: 1,
      nodes: [{ id: 'lib/core/a.js' }, { id: 'lib/core/b.js' }],
      edges: [
        { source: 'lib/core/a.js', target: 'lib/core/b.js' },
        { source: 'lib/core/a.js', target: 'lib/core/b.js' },
      ],
    });
    const s = scoreArtifacts(
      ['lib/core/a.js->lib/core/b.js'],
      parseDiagramFiles([doc('g.json', ir)]),
    );
    expect(s).toMatchObject({ edgePrecision: 1, edgeRecall: 1, edgesFound: 1 });
  });
  it('a truth without edges gives node coverage only; nothing parsed gives zeros', () => {
    const s = scoreArtifacts(['table:owners', 'table:pets'], parsed('owners --> pets'));
    expect(s.edgeRecall).toBeUndefined();
    expect(s.nodeCoverage).toBe(1);
    expect(scoreArtifacts(truth, parseDiagramFiles([]))).toMatchObject({
      edgePrecision: 0,
      edgeRecall: 0,
      edgeF1: 0,
      nodeCoverage: 0,
      edgesFound: 0,
    });
  });
});

describe('names that differ between a diagram and the truth', () => {
  const parsed = (text: string) => parseDiagramFiles([doc('x.mmd', text)]);
  it('a label that starts with the id matches the id (T2 Finish payment retries)', () => {
    const s = scoreArtifacts(
      ['T1->T2'],
      parsed('flowchart\n  a["T1 Freeze scope"] --> b["T2 Finish payment retries"]'),
    );
    expect(s).toMatchObject({ edgePrecision: 1, edgeRecall: 1 });
  });
  it('module-qualified class names in the truth match the class names in the diagram', () => {
    const s = scoreArtifacts(
      ['flask.app:Flask->flask.sansio.app:App'],
      parsed('classDiagram\n  App <|-- Flask'),
    );
    expect(s).toMatchObject({ edgePrecision: 1, edgeRecall: 1 });
  });
  it('a foreign key matches in either direction (a diagram draws the one-to-many the other way)', () => {
    const s = scoreArtifacts(
      ['fk:pets.owner_id->owners'],
      parsed('erDiagram\n  owners ||--o{ pets : has'),
    );
    expect(s).toMatchObject({ edgePrecision: 1, edgeRecall: 1 });
  });
  it('reads our sequence spec and ignores the tooltips of a chart SVG', () => {
    const spec = JSON.stringify({
      title: 't',
      participants: [{ id: 'web', label: 'Web app' }, { id: 'api' }],
      messages: [{ from: 'web', to: 'api', text: 'POST' }],
    });
    expect(
      scoreArtifacts(['api->web'], parseDiagramFiles([doc('seq.json', spec)])).edgeRecall,
    ).toBe(0);
    expect(
      scoreArtifacts(['web->api'], parseDiagramFiles([doc('seq.json', spec)])).edgeRecall,
    ).toBe(1);
    const chart =
      '<svg><g><title>2026-10-07 -- 2026-10-13</title></g><g class="bar"><title>a-&gt;b</title></g></svg>';
    expect(parseDiagramFiles([doc('c.svg', chart)]).edges).toEqual([]);
  });
});
