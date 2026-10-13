// Regression tests for the review of the artifact parser: hand-written Mermaid that is correct must score, the
// server's own class source must not read as junk, matching is one to one, and hostile input stays bounded.
import { describe, expect, it } from 'vitest';
import { parseDiagramFiles, scoreArtifacts } from '../../scripts/trial/artifacts.mjs';

const mmd = (text: string, path = 'x.mmd') => parseDiagramFiles([{ path, text }]);
const pairs = (text: string, path?: string) =>
  mmd(text, path).edges.map((e: { s: string[]; t: string[] }) => `${e.s[0]}->${e.t[0]}`);

describe('hand-written Mermaid that is correct', () => {
  it('arrows without spaces, ids that start with a digit, hyphenated ids', () => {
    expect(pairs('flowchart LR\n  A-->B\n  50 --> 30\n  api-gateway --> auth-service')).toEqual([
      'A->B',
      '50->30',
      'api-gateway->auth-service',
    ]);
  });
  it('text on the arrow, groups with &, bidirectional arrows', () => {
    expect(pairs('flowchart LR\n  A -- yes --> B')).toEqual(['A->B']);
    expect(pairs('flowchart LR\n  A & B --> C')).toEqual(['A->C', 'B->C']);
    expect(pairs('flowchart LR\n  A <--> B')).toEqual(['A->B', 'B->A']);
    expect(pairs('flowchart LR\n  A <-- B')).toEqual(['B->A']);
  });
  it('keywords need a word boundary: End, Style and Click are ordinary ids', () => {
    expect(pairs('flowchart LR\n  Start --> End\n  End2 --> Styles\n  Clicks --> Class1')).toEqual([
      'Start->End',
      'End2->Styles',
      'Clicks->Class1',
    ]);
    expect(
      pairs('flowchart LR\n  subgraph s\n  A --> B\n  end\n  style A fill:#fff\n  class A,B x'),
    ).toEqual(['A->B']);
  });
  it('state diagrams: aliases and descriptions give multi-word names', () => {
    const e = pairs(
      'stateDiagram-v2\n  state "In progress" as IP\n  state "In review" as IR\n  IP : Working\n  [*] --> Open\n  Open --> IP\n  IP --> IR',
    );
    expect(e).toEqual(expect.arrayContaining(['Open->Working', 'Working->In review']));
    const s = scoreArtifacts(
      ['Open->In progress', 'In progress->In review'],
      mmd(
        'stateDiagram-v2\n  state "In progress" as IP\n  state "In review" as IR\n  Open --> IP\n  IP --> IR',
      ),
    );
    expect(s).toMatchObject({ edgePrecision: 1, edgeRecall: 1 });
  });
  it('front matter before the header does not hide the diagram', () => {
    expect(pairs('---\ntitle: t\n---\nsequenceDiagram\n  A->>B: hi')).toEqual(['A->B']);
    expect(pairs('---\ntitle: t\n---\nflowchart LR\n  A --> B')).toEqual(['A->B']);
  });
});

describe('the server own class source', () => {
  it('labels declared with class n0["Flask"] are used, not the ids', () => {
    const p = pairs(
      'classDiagram\n  class n0["Flask"]\n  class n1["App"]\n  n1 <|-- n0\n  n0 --> n1',
    );
    expect(p).toEqual(['Flask->App', 'Flask->App']);
    const s = scoreArtifacts(
      ['Flask->App'],
      mmd('classDiagram\n  class n0["Flask"]\n  class n1["App"]\n  n1 <|-- n0'),
    );
    expect(s).toMatchObject({ edgePrecision: 1, edgeRecall: 1 });
  });
});

describe('one to one matching', () => {
  it('one parsed edge cannot satisfy three truth edges that share a basename', () => {
    const truth = ['a/index.js->a/utils.js', 'b/index.js->b/utils.js', 'c/index.js->c/utils.js'];
    const s = scoreArtifacts(truth, mmd('flowchart LR\n  index --> utils'));
    expect(s.edgeRecall).toBeCloseTo(1 / 3);
    expect(s.edgePrecision).toBe(1);
  });
  it('an exact name wins over a suffix match', () => {
    const truth = ['lib/a.js->lib/b.js', 'lib/x/a.js->lib/x/b.js'];
    const ir = JSON.stringify({
      nodes: [{ id: 'lib/x/a.js' }, { id: 'lib/x/b.js' }],
      edges: [{ source: 'lib/x/a.js', target: 'lib/x/b.js' }],
    });
    const s = scoreArtifacts(truth, parseDiagramFiles([{ path: 'g.json', text: ir }]));
    expect(s.edgeRecall).toBe(0.5);
  });
  it('a multi-word truth name is not matched by a shorter label (Order for Order service)', () => {
    const s = scoreArtifacts(
      ['Order service->Payment service'],
      mmd('flowchart LR\n  Order --> Payment'),
    );
    expect(s.edgeRecall).toBe(0);
  });
  it('same-name classes in different modules are different truths and self loops are kept', () => {
    const s = scoreArtifacts(
      ['flask.blueprints:Blueprint->flask.sansio.blueprints:Blueprint'],
      mmd('classDiagram\n  Blueprint <|-- Blueprint'),
    );
    expect(s.edgeRecall).toBe(1);
  });
});

describe('bounded on hostile text', () => {
  it('thousands of unclosed comment openers and svg-like text finish quickly', () => {
    const t0 = Date.now();
    parseDiagramFiles([
      { path: 'x.dot', text: `digraph G {\n${'/* '.repeat(500_000)}` },
      { path: 'y.svg', text: `<g class="edge" ${'x'.repeat(2_000_000)}` },
      { path: 'z.svg', text: '<title>a</title>'.repeat(100_000) },
    ]);
    expect(Date.now() - t0).toBeLessThan(3_000);
  });
  it('a one-line DOT graph has no false edge from its header', () => {
    expect(pairs('digraph G { a -> b; b -> c; }', 'g.dot')).toEqual(['a->b', 'b->c']);
  });
});

describe('a tree drawn by render_data_structure', () => {
  const model = {
    tool: 'render_data_structure',
    kind: 'bst',
    model: {
      nodes: [
        { key: 50, left: 1, right: 2 },
        { key: 30, left: -1, right: -1 },
        { key: 70, left: -1, right: 3 },
        { key: 80, left: -1, right: -1 },
      ],
    },
  };
  it('gives parent to child edges named by key', () => {
    const s = scoreArtifacts(
      ['50->30', '50->70', '70->80'],
      parseDiagramFiles([{ path: 'bst-ds-bst-1.json', text: JSON.stringify(model) }]),
    );
    expect(s).toMatchObject({ edgePrecision: 1, edgeRecall: 1, nodeCoverage: 1 });
  });
  it('a wrong tree scores below 1', () => {
    const s = scoreArtifacts(
      ['50->30', '50->70', '30->80'],
      parseDiagramFiles([{ path: 'b.json', text: JSON.stringify(model) }]),
    );
    expect(s.edgeRecall).toBeLessThan(1);
  });
});
