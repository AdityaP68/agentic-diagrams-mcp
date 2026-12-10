/* eslint-disable @typescript-eslint/no-explicit-any */
// Every catalog row names a tool and kind that accepts an inline spec, or says why not (queue row 32; contract:
// docs/knowledge/spec/agent-friction.md section 2, C1-C6).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { guideFor } from '../../src/authoring/guides.ts';
import { CATALOG } from '../../src/catalog.ts';
import { PLANNED, SUPPORT } from '../../src/catalog-tools.ts';
import { KIND_IDS } from '../../src/diagrams/index.ts';
import { registerAll } from '../../src/tools/index.ts';
import { callTool, startServer, type Server } from '../helpers/draw.ts';

const INLINE_TOOLS = [
  'render_graph',
  'render_diagram',
  'render_data_structure',
  'render_algorithm_trace',
  'export_mermaid',
];
// Rows that keep their inline-accepting primary tool and still gain a better route (C4 against C2, plan O2).
const BETTER_ROUTE = ['state-machine', 'er-diagram', 'class-diagram'];

const rows = Object.entries(SUPPORT) as [string, any][];
const supported = CATALOG.filter((c) => c.status === 'supported').map((c) => c.id);
const row = (id: string): any => (SUPPORT as Record<string, any>)[id];
const hasInlineTool = (id: string): boolean =>
  row(id).tools.some((t: string) => INLINE_TOOLS.includes(t));

// tools and guide of every row at 04ff2e5: this change only adds keys (C5).
const BASELINE: [string, string][] = [
  ['analyze_filesystem|analyzers', 'folder-tree treemap sunburst'],
  ['analyze_imports|analyzers', 'import-graph'],
  ['analyze_calls|analyzers', 'call-graph'],
  ['analyze_types,export_mermaid|analyzers', 'class-diagram'],
  ['analyze_git,export_mermaid|analyzers', 'git-graph'],
  ['analyze_schema,export_mermaid|analyzers', 'er-diagram'],
  ['analyze_schema|analyzers', 'schema-dependency'],
  ['analyze_openapi|analyzers', 'openapi-endpoint-tree'],
  [
    'analyze_infra|analyzers',
    'helm-topology k8s-topology docker-compose terraform-graph ci-cd-dag',
  ],
  ['analyze_bpmn|analyzers', 'bpmn swimlane'],
  [
    'export_mermaid,render_graph|graph-ir',
    'flowchart state-machine mind-map c4-context c4-container c4-component',
  ],
  [
    'render_graph|graph-ir',
    'layered-architecture component-diagram deployment-diagram network-topology queue-topology microservice-map decision-tree org-chart process-flow concept-map family-tree relationship-network taxonomy-tree learning-path',
  ],
  ['render_diagram,export_mermaid|sequence', 'sequence'],
  ['render_diagram,export_mermaid|timeline', 'timeline'],
  ['render_diagram,export_mermaid|gantt', 'gantt'],
  ['render_diagram,validate_diagram|lifecycle', 'lifecycle'],
  ['render_diagram,validate_diagram|canvas', 'canvas'],
  ['render_diagram,validate_diagram|process', 'process'],
  ['export_mermaid|mermaid-roadmap', 'roadmap'],
  ['export_mermaid|mermaid-kanban', 'kanban'],
  ['export_mermaid|mermaid-quadrant-chart', 'quadrant-chart'],
  ['export_mermaid|mermaid-user-journey', 'user-journey'],
  ...(
    'fishbone swot venn comparison-matrix railroad two-by-two pyramid layer-stack cycle bar line area ' +
    'scatter pie donut histogram boxplot heatmap radar waterfall chart-funnel chart-treemap ' +
    'chart-sunburst sankey chord'
  )
    .split(' ')
    .map((id): [string, string] => [`render_diagram|${id}`, id]),
  [
    'render_data_structure|data-structure',
    'array singly-linked-list doubly-linked-list circular-linked-list stack queue deque bst avl-tree red-black-tree heap trie b-tree segment-tree graph adjacency-list adjacency-matrix union-find hash-table lru-cache skip-list',
  ],
  [
    'render_algorithm_trace|algorithm-trace',
    'bfs-dfs-trace recursion-tree dp-table sorting-frames call-stack-snapshot',
  ],
];
const PLANNED_BASELINE =
  'package-dependency-tree microfrontend-module-map react-component-tree churn-heatmap data-lineage requirements-traceability petri-net request-path-trace packet-layout raci stakeholder-map value-chain funnel storyboard';

const SEQUENCE_NOTE =
  'alt, opt, loop and other frames, activation bars, colour and legend, time marks; live checks; Mermaid export takes flat messages only';

let server: Server;
let listed: Map<string, any>;
beforeAll(async () => {
  server = await startServer();
  const r = await callTool(server, 'diagram_catalog', {});
  listed = new Map(r.structuredContent.types.map((t: any) => [t.id, t]));
}, 60_000);
afterAll(async () => server?.close());

describe('every row has an inline route or a reason (C1, C2)', () => {
  it('names the inline-accepting tools among the registered ones', () => {
    const names: string[] = [];
    registerAll({
      server: { registerTool: (n: string) => names.push(n) },
      config: {},
      sandbox: {},
    } as never);
    for (const t of INLINE_TOOLS) expect(names).toContain(t);
    expect(names.filter((n) => n.startsWith('analyze_')).length).toBeGreaterThan(5);
  });

  it.each(CATALOG.map((c) => c.id))('%s', (id) => {
    const s = row(id);
    if (!s) {
      expect(
        (PLANNED as Record<string, { reason: string }>)[id]?.reason.length,
        `${id} has neither a tool mapping nor a reason`,
      ).toBeGreaterThan(5);
      return;
    }
    const inline = s.inline !== undefined;
    const reason = s.noInline !== undefined;
    if (!hasInlineTool(id))
      expect(
        [inline, reason].filter(Boolean),
        `${id}: exactly one of inline, noInline`,
      ).toHaveLength(1);
    else {
      expect(reason, `${id} has an inline tool, so no noInline`).toBe(false);
      if (!BETTER_ROUTE.includes(id)) expect(inline, `${id} needs no inline pointer`).toBe(false);
    }
    if (reason) {
      expect(typeof s.noInline).toBe('string');
      expect(s.noInline.trim().length).toBeGreaterThan(10);
    }
  });
});

describe('inline pointers are usable (C3)', () => {
  const routes = () => rows.filter(([, s]) => s.inline !== undefined);

  it('tool accepts inline specs, kind exists for render_diagram only, type is a supported id that has the tool', () => {
    expect(routes().length).toBeGreaterThanOrEqual(6);
    for (const [id, s] of routes()) {
      const r = s.inline;
      expect(INLINE_TOOLS, id).toContain(r.tool);
      if (r.tool === 'render_diagram') {
        expect(KIND_IDS as readonly string[], id).toContain(r.kind);
        expect(Object.keys(r).sort(), id).toEqual(['kind', 'tool', 'type']);
      } else expect(Object.keys(r).sort(), id).toEqual(['tool', 'type']);
      expect(supported, id).toContain(r.type);
      expect(row(r.type).tools, `${id} to ${r.type}`).toContain(r.tool);
    }
  });

  it('the guide of the pointed type gives an example the pointed tool accepts', async () => {
    expect(routes().length).toBeGreaterThanOrEqual(6);
    for (const [id, s] of routes()) {
      const r = s.inline;
      if (r.tool !== 'render_diagram' && r.tool !== 'render_graph') continue;
      const g = guideFor(r.type);
      const kind = r.tool === 'render_graph' ? 'graph' : r.kind;
      expect(g.validateKind, `${id}: guide of ${r.type}`).toBe(kind);
      const v = await callTool(server, 'validate_diagram', { kind, source: g.example });
      expect(v.isError, `${id}: ${JSON.stringify(v.structuredContent).slice(0, 300)}`).toBeFalsy();
    }
  }, 60_000);
});

describe('required routes (C4)', () => {
  const ROUTES: [string, string, string, string][] = [
    ['state-machine', 'render_diagram', 'lifecycle', 'lifecycle'],
    ['swimlane', 'render_diagram', 'canvas', 'canvas'],
  ];
  it.each(ROUTES)('%s goes to %s kind %s', (id, tool, kind, type) => {
    expect(row(id).inline).toEqual({ tool, kind, type });
  });

  it.each([
    ['treemap', 'chart-treemap'],
    ['sunburst', 'chart-sunburst'],
  ])('%s goes to the %s chart', (id, kind) => {
    expect(row(id).inline).toMatchObject({ tool: 'render_diagram', kind });
  });

  it.each(['er-diagram', 'class-diagram'])(
    '%s goes to render_graph, and that guide documents member rows',
    (id) => {
      const r = row(id).inline;
      expect(r).toBeDefined();
      expect(r.tool).toBe('render_graph');
      expect(r.kind).toBeUndefined();
      expect(row(r.type).guide).toBe('graph-ir');
      expect(guideFor(r.type).markdown).toContain('compartments');
    },
  );

  it('bpmn says why not', () => {
    expect(row('bpmn').inline).toBeUndefined();
    expect(row('bpmn').noInline).toMatch(/BPMN/i);
  });
});

describe('diagram_catalog carries the pointers (C5)', () => {
  const same = (got: any, s: any, id: string) => {
    for (const k of ['inline', 'noInline']) {
      if (s[k] === undefined) expect(Object.hasOwn(got, k), `${id}: stray ${k}`).toBe(false);
      else expect(got[k], `${id}: ${k}`).toEqual(s[k]);
    }
  };

  it('list items and guideFor results', () => {
    expect(rows.some(([, s]) => s.inline)).toBe(true);
    expect(rows.some(([, s]) => s.noInline)).toBe(true);
    for (const [id, s] of rows) {
      expect(listed.get(id), `${id} is not listed`).toBeDefined();
      same(listed.get(id), s, id);
      same(guideFor(id), s, id);
    }
    for (const id of Object.keys(PLANNED)) same(listed.get(id), {}, id);
  });

  it('the single-type answer over the protocol, twice the same bytes', async () => {
    const call = () => callTool(server, 'diagram_catalog', { type: 'state-machine' });
    const a = await call();
    expect(a.structuredContent.inline).toEqual({
      tool: 'render_diagram',
      kind: 'lifecycle',
      type: 'lifecycle',
    });
    expect(JSON.stringify((await call()).structuredContent)).toBe(
      JSON.stringify(a.structuredContent),
    );
    const plain = await callTool(server, 'diagram_catalog', { type: 'swot' });
    expect(Object.keys(plain.structuredContent)).not.toContain('inline');
    expect(Object.keys(plain.structuredContent)).not.toContain('noInline');
  });

  it('tools, guide and status of every row are unchanged', () => {
    const want = new Map(
      BASELINE.flatMap(([k, ids]) => ids.split(' ').map((id): [string, string] => [id, k])),
    );
    const got = new Map(rows.map(([id, s]) => [id, `${s.tools.join(',')}|${s.guide}`]));
    expect([...got].sort()).toEqual([...want].sort());
    expect(Object.keys(PLANNED).sort()).toEqual(PLANNED_BASELINE.split(' ').sort());
    expect([...supported].sort()).toEqual([...want.keys()].sort());
  });
});

describe('notes (C6)', () => {
  it.each([
    'flowchart',
    'decision-tree',
    'state-machine',
    'c4-context',
    'c4-container',
    'c4-component',
  ])('%s says render_graph draws draw.shape and kind only picks the fill', (id) => {
    const note = row(id).note as string;
    expect(note).toMatch(/draw\.shape/);
    expect(note).toMatch(/diamond|circle|bullseye|person|cylinder/);
    expect(note).toMatch(/fill/);
    expect(note).not.toMatch(/plain box|labelled box/i);
  });

  it('mind-map keeps its box note', () => {
    expect(row('mind-map').note).toMatch(/box/);
  });

  it('sequence keeps its note byte for byte and needs no pointer', () => {
    expect(row('sequence').note).toBe(SEQUENCE_NOTE);
    expect(row('sequence').inline).toBeUndefined();
    expect(row('sequence').noInline).toBeUndefined();
  });
});
