// One sample per Graph IR catalog type, rendered through render_graph (evidence for the `supported` status of those
// types in src/catalog-tools.ts) and, where a Mermaid form exists, exported as Mermaid text.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { validateAuthoring } from '../../src/authoring/validate.ts';
import { CATALOG } from '../../src/catalog.ts';
import { SUPPORT } from '../../src/catalog-tools.ts';
import { exportMermaid, MERMAID_TYPES, type MermaidTypeId } from '../../src/mermaid/index.ts';
import { renderGraph } from '../../src/render/index.ts';
import { parseGraph } from '../../src/tools/context.ts';
import { makeRepo, setup, type Fixture } from '../helpers/m7b.ts';

type N = [id: string, label: string, kind?: string, group?: string];
type E = [from: string, to: string, label?: string];
interface Sample {
  nodes: N[];
  edges: E[];
  groups?: [string, string, string?][];
  directed?: boolean;
  rankdir?: 'TB' | 'LR';
}

const SAMPLES: Record<string, Sample> = {
  'layered-architecture': {
    nodes: [
      ['ui', 'UI', 'component', 'l1'],
      ['svc', 'Service', 'component', 'l2'],
      ['db', 'DB', 'database', 'l3'],
    ],
    edges: [
      ['ui', 'svc'],
      ['svc', 'db'],
    ],
    groups: [
      ['l1', 'Presentation'],
      ['l2', 'Domain'],
      ['l3', 'Data'],
    ],
  },
  'component-diagram': {
    nodes: [
      ['a', 'Orders', 'component'],
      ['b', 'Billing', 'component'],
      ['i', 'Pay', 'interface'],
    ],
    edges: [
      ['a', 'i', 'uses'],
      ['b', 'i', 'provides'],
    ],
  },
  'deployment-diagram': {
    nodes: [
      ['app', 'app.jar', 'artifact', 'h1'],
      ['db', 'pg', 'artifact', 'h2'],
    ],
    edges: [['app', 'db', 'TCP 5432']],
    groups: [
      ['h1', 'Host A'],
      ['h2', 'Host B'],
    ],
  },
  'network-topology': {
    nodes: [
      ['r', 'Router'],
      ['s', 'Switch'],
      ['p', 'PC'],
    ],
    edges: [
      ['r', 's', 'vlan 10'],
      ['s', 'p'],
    ],
    directed: false,
  },
  'queue-topology': {
    nodes: [
      ['p', 'Producer'],
      ['q', 'orders', 'queue'],
      ['c', 'Consumer'],
    ],
    edges: [
      ['p', 'q', 'publish'],
      ['q', 'c', 'consume'],
    ],
    rankdir: 'LR',
  },
  'microservice-map': {
    nodes: [
      ['gw', 'Gateway', 'service', 'g'],
      ['u', 'Users', 'service', 'g'],
      ['o', 'Orders', 'service', 'g'],
    ],
    edges: [
      ['gw', 'u', 'gRPC'],
      ['gw', 'o', 'REST'],
    ],
    groups: [['g', 'Platform team']],
  },
  'decision-tree': {
    nodes: [
      ['q', 'Raining?', 'decision'],
      ['y', 'Umbrella', 'end'],
      ['n', 'Sunglasses', 'end'],
    ],
    edges: [
      ['q', 'y', 'yes'],
      ['q', 'n', 'no'],
    ],
  },
  'org-chart': {
    nodes: [
      ['ceo', 'CEO'],
      ['cto', 'CTO'],
      ['cfo', 'CFO'],
    ],
    edges: [
      ['ceo', 'cto'],
      ['ceo', 'cfo'],
    ],
  },
  'process-flow': {
    nodes: [
      ['s', 'Start', 'start'],
      ['a', 'Check', 'subroutine'],
      ['e', 'Done', 'end'],
    ],
    edges: [
      ['s', 'a'],
      ['a', 'e'],
    ],
  },
  'concept-map': {
    nodes: [
      ['c1', 'Cache'],
      ['c2', 'Latency'],
      ['c3', 'Memory'],
    ],
    edges: [
      ['c1', 'c2', 'reduces'],
      ['c1', 'c3', 'uses'],
    ],
  },
  'family-tree': {
    nodes: [
      ['a', 'Ada'],
      ['b', 'Ben'],
      ['c', 'Cy'],
    ],
    edges: [
      ['a', 'b'],
      ['a', 'c'],
    ],
  },
  'relationship-network': {
    nodes: [
      ['x', 'Xi'],
      ['y', 'Yu'],
      ['z', 'Zed'],
    ],
    edges: [
      ['x', 'y', 'friend'],
      ['y', 'z', 'colleague'],
      ['z', 'x', 'rival'],
    ],
    directed: false,
  },
  'taxonomy-tree': {
    nodes: [
      ['an', 'Animal'],
      ['ma', 'Mammal'],
      ['bi', 'Bird'],
    ],
    edges: [
      ['an', 'ma'],
      ['an', 'bi'],
    ],
  },
  'learning-path': {
    nodes: [
      ['a', 'Basics', 'step', 'l1'],
      ['b', 'Intermediate', 'step', 'l2'],
      ['c', 'Advanced', 'step', 'l3'],
    ],
    edges: [
      ['a', 'b'],
      ['b', 'c'],
    ],
    groups: [
      ['l1', 'Level 1'],
      ['l2', 'Level 2'],
      ['l3', 'Level 3'],
    ],
  },
  flowchart: {
    nodes: [
      ['s', 'Start', 'start'],
      ['d', 'OK?', 'decision'],
      ['e', 'End', 'end'],
    ],
    edges: [
      ['s', 'd'],
      ['d', 'e', 'yes'],
    ],
  },
  'state-machine': {
    nodes: [
      ['i', 'Idle', 'start'],
      ['r', 'Running'],
      ['x', 'Stopped', 'end'],
    ],
    edges: [
      ['i', 'r', 'start'],
      ['r', 'x', 'stop'],
    ],
  },
  'mind-map': {
    nodes: [
      ['r', 'Plan'],
      ['a', 'Scope'],
      ['b', 'Risks'],
    ],
    edges: [
      ['r', 'a'],
      ['r', 'b'],
    ],
    rankdir: 'LR',
  },
  'c4-context': {
    nodes: [
      ['u', 'Customer', 'person'],
      ['s', 'Shop', 'system'],
    ],
    edges: [['u', 's', 'buys']],
  },
  'c4-container': {
    nodes: [
      ['w', 'Web', 'container', 'sys'],
      ['a', 'API', 'container', 'sys'],
    ],
    edges: [['w', 'a', 'JSON/HTTPS']],
    groups: [['sys', 'Shop']],
  },
  'c4-component': {
    nodes: [
      ['c', 'Controller', 'component', 'api'],
      ['r', 'Repository', 'component', 'api'],
    ],
    edges: [['c', 'r']],
    groups: [['api', 'API']],
  },
};

const toGraph = (s: Sample) => ({
  version: 1,
  directed: s.directed ?? true,
  nodes: s.nodes.map(([id, label, kind, group]) => ({
    id,
    label,
    ...(kind ? { kind } : {}),
    ...(group ? { group } : {}),
  })),
  edges: s.edges.map(([source, target, label]) => ({
    source,
    target,
    ...(label ? { label } : {}),
  })),
  groups: (s.groups ?? []).map(([id, label, parent]) => ({
    id,
    label,
    ...(parent ? { parent } : {}),
  })),
});

let fx: Fixture | undefined;
afterEach(() => fx?.cleanup());

const graphTypes = Object.keys(SAMPLES);

describe('Graph IR catalog types', () => {
  it('has a sample for every type that claims render_graph in the catalog', () => {
    const claimed = CATALOG.filter((c) => SUPPORT[c.id]?.tools.includes('render_graph')).map(
      (c) => c.id,
    );
    expect(graphTypes.sort()).toEqual(expect.arrayContaining(claimed.sort()));
  });

  it.each(graphTypes)(
    '%s: validates, renders to SVG and PNG with both engines',
    async (id) => {
      fx = makeRepo({}, 'm9g-');
      const { config, sandbox } = setup(fx);
      const sample = SAMPLES[id]!;
      const g = toGraph(sample);
      expect(validateAuthoring('graph', g, config)).toMatchObject({
        valid: true,
        nodes: sample.nodes.length,
      });
      for (const engine of ['graphviz', 'elk'] as const) {
        const r = await renderGraph(
          parseGraph(g, config),
          {
            engine,
            format: 'both',
            theme: 'light',
            rankdir: sample.rankdir ?? 'TB',
            preview: false,
            timeoutMs: 60_000,
          },
          sandbox,
        );
        expect(r.engine).toBe(engine);
        expect(r.files.map((f) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
        expect(r.stats.nodes).toBe(sample.nodes.length);
        // the picture carries every label (nodes, edges and groups), not just any graph
        const svg = readFileSync(r.files.find((f) => f.kind === 'svg')!.path, 'utf8');
        for (const [, label] of sample.nodes)
          expect(svg, `${id}/${engine}: ${label}`).toContain(label);
        for (const [, , label] of sample.edges)
          if (label) expect(svg, `${id}/${engine}: edge ${label}`).toContain(label);
        for (const [, label] of sample.groups ?? [])
          expect(svg, `${id}/${engine}: group ${label}`).toContain(label);
      }
    },
    120_000,
  );

  it.each(graphTypes.filter((id) => (MERMAID_TYPES as readonly string[]).includes(id)))(
    '%s: exports Mermaid text that passes the structural check',
    (id) => {
      fx = makeRepo({}, 'm9g-');
      const { config } = setup(fx);
      const r = exportMermaid({ type: id as MermaidTypeId, spec: toGraph(SAMPLES[id]!), config });
      expect(r.validate.ok).toBe(true);
      expect(r.text.length).toBeGreaterThan(10);
    },
  );
});
