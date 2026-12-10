// Which tool draws each catalog type, which syntax note explains it, and the evidence (a golden or ground-truth
// test file) that makes `supported` honest. Types without a renderer carry a reason instead. Checked by
// test/m9/catalog.test.ts, which also generates docs/knowledge/diagram-catalog.md.

export interface Support {
  /** Tools that produce this diagram (first is the primary one). */
  tools: string[];
  /** Syntax note under docs/knowledge/syntax (file name without `.md`). */
  guide: string;
  /** Repository files that prove it works (goldens, ground-truth tests); all must exist. */
  evidence: string[];
  /** Pattern that at least one evidence file must contain, so the evidence is about THIS type. */
  proof?: string;
  /** Caveat shown in listings and the matrix (for example: drawn as plain boxes). */
  note?: string;
  /** How to author this type from an inline spec, when `tools` has no good way: ask diagram_catalog for `type`. */
  inline?: Inline;
  /** Why there is no inline route. */
  noInline?: string;
}
export interface Inline {
  tool: 'render_graph' | 'render_diagram';
  /** The render_diagram kind. */
  kind?: string;
  /** Catalog id whose guide has the format. */
  type: string;
}
export interface Planned {
  reason: string;
  plannedFor: string;
}

const custom = (id: string): Support => ({
  tools: ['render_diagram', ...(MERMAID_ALSO.has(id) ? ['export_mermaid'] : [])],
  guide: id,
  evidence: [`test/golden/m6.${id}.light.svg`],
});
/** Custom kinds that also have a Mermaid text form. */
const MERMAID_ALSO = new Set(['sequence', 'gantt', 'timeline']);
/** Charts (v1.1): custom SVG kinds of render_diagram; the golden is the evidence. */
const chart = (id: string): Support => ({
  tools: ['render_diagram'],
  guide: id,
  evidence: [`test/golden/m11.${id}.light.svg`],
});
const mermaidOnly = (id: string): Support => ({
  tools: ['export_mermaid'],
  guide: `mermaid-${id}`,
  evidence: [`test/golden/m8.${id}.mmd`],
});
/** An inline route through the Graph IR; `type` names the graph-ir type to ask the guide for. */
const asGraph = (type: string): { inline: Inline } => ({
  inline: { tool: 'render_graph', type },
});
/** An inline route through a render_diagram kind (also its catalog id). */
const asKind = (kind: string): { inline: Inline } => ({
  inline: { tool: 'render_diagram', kind, type: kind },
});
const SHAPES_BY_DRAW =
  'draw.shape (diamond, circle, bullseye, person, cylinder, ...); kind alone only picks the fill';
/** Graph IR types that also have a Mermaid notation export. */
const mermaidGraph = (id: string, evidence: string[]): Support => ({
  tools: ['export_mermaid', 'render_graph'],
  guide: 'graph-ir',
  evidence: [`test/golden/m8.${id}.mmd`, ...evidence],
  note: `export_mermaid draws the notation; render_graph draws the shapes set in ${SHAPES_BY_DRAW}`,
});
const ds = (id: string): Support => ({
  tools: ['render_data_structure'],
  guide: 'data-structure',
  evidence: [`test/golden/m5.ds.${id}.svg`],
});
const trace = (id: string): Support => ({
  tools: ['render_algorithm_trace'],
  guide: 'algorithm-trace',
  evidence: [`test/golden/m5.trace.${id}.svg`],
});
const graphIr = (): Support => ({
  tools: ['render_graph'],
  guide: 'graph-ir',
  evidence: ['test/m9/graph-types.test.ts'],
  note: `boxes and edges by default (groups as clusters); other shapes come from ${SHAPES_BY_DRAW}`,
});
const analyzer = (tool: string, evidence: string[], proof?: string): Support => ({
  tools: [tool],
  guide: 'analyzers',
  evidence,
  ...(proof ? { proof } : {}),
});

export const SUPPORT: Record<string, Support> = {
  // filesystem and code analyzers
  'folder-tree': {
    ...analyzer('analyze_filesystem', ['test/golden/fs.tree.size.svg']),
    ...asGraph('taxonomy-tree'),
  },
  treemap: {
    ...analyzer('analyze_filesystem', ['test/golden/fs.treemap.size.svg']),
    ...asKind('chart-treemap'),
  },
  sunburst: {
    ...analyzer('analyze_filesystem', ['test/golden/fs.sunburst.size.svg']),
    ...asKind('chart-sunburst'),
  },
  'import-graph': {
    ...analyzer('analyze_imports', ['test/golden/m4.imports.ts-repo.ir.txt']),
    ...asGraph('component-diagram'),
  },
  'call-graph': {
    ...analyzer('analyze_calls', ['test/golden/m7b.calls.ts.ir.txt']),
    ...asGraph('component-diagram'),
  },
  'class-diagram': {
    tools: ['analyze_types', 'export_mermaid'],
    guide: 'analyzers',
    evidence: [
      'test/golden/m7b.types.ts.ir.txt',
      'test/golden/m8.class-diagram.mmd',
      'test/golden/types.java-tree.readable.svg',
    ],
    note: 'analyze_types pictures draw field and method rows with UML ends (rows up to 40 boxes, 40 per box)',
    ...asGraph('component-diagram'),
  },
  'git-graph': {
    tools: ['analyze_git', 'export_mermaid'],
    guide: 'analyzers',
    evidence: ['test/golden/m8.git-graph.mmd', 'test/m7a/gt-git.e2e.test.ts'],
  },
  // data and infra analyzers
  'er-diagram': {
    tools: ['analyze_schema', 'export_mermaid'],
    guide: 'analyzers',
    evidence: [
      'test/golden/m7a.schema.er.txt',
      'test/golden/m8.er-diagram.mmd',
      'test/golden/schema.shop.rows.svg',
    ],
    note: "analyze_schema pictures draw column rows with key marks and crow's-foot ends (rows up to 40 boxes, 40 per box)",
    ...asGraph('component-diagram'),
  },
  'schema-dependency': {
    ...analyzer('analyze_schema', ['test/golden/m7a.schema.dependency.txt']),
    ...asGraph('component-diagram'),
  },
  'openapi-endpoint-tree': {
    ...analyzer('analyze_openapi', ['test/golden/m7a.openapi.txt']),
    ...asGraph('taxonomy-tree'),
  },
  'helm-topology': {
    ...analyzer('analyze_infra', ['test/m7a/gt-infra-b.e2e.test.ts'], 'helm'),
    ...asGraph('deployment-diagram'),
  },
  'k8s-topology': {
    ...analyzer('analyze_infra', ['test/m7a/gt-infra-b.e2e.test.ts'], 'kubernetes'),
    ...asGraph('deployment-diagram'),
  },
  'docker-compose': {
    ...analyzer(
      'analyze_infra',
      ['test/golden/m7a.infra.txt', 'test/golden/infra.compose-ports.rows.svg'],
      'compose',
    ),
    note: 'compose services list their port numbers as rows (up to 40 boxes, 40 per box)',
    ...asGraph('deployment-diagram'),
  },
  'terraform-graph': {
    ...analyzer('analyze_infra', ['test/m7a/gt-infra-b.e2e.test.ts'], 'terraform'),
    ...asGraph('deployment-diagram'),
  },
  'ci-cd-dag': {
    ...analyzer('analyze_infra', ['test/m7a/gt-infra-b.e2e.test.ts'], 'github-actions'),
    ...asGraph('process-flow'),
  },
  bpmn: {
    ...analyzer('analyze_bpmn', ['test/golden/m7a.bpmn.txt']),
    noInline: 'reads BPMN XML; for a hand-drawn process use flowchart or canvas',
  },
  swimlane: { ...analyzer('analyze_bpmn', ['test/golden/m7a.bpmn.txt']), ...asKind('canvas') },
  // Graph IR diagrams drawn by render_graph (flowcharts, architecture maps, org charts, networks, trees)
  flowchart: mermaidGraph('flowchart', ['test/m9/graph-types.test.ts']),
  'state-machine': {
    ...mermaidGraph('state-machine', ['test/m9/graph-types.test.ts']),
    ...asKind('lifecycle'),
  },
  'mind-map': {
    ...mermaidGraph('mind-map', ['test/m9/graph-types.test.ts']),
    note: 'export_mermaid draws the notation; render_graph draws every node as a plain box (kind only changes the fill)',
  },
  'c4-context': mermaidGraph('c4-context', ['test/m9/graph-types.test.ts']),
  'c4-container': mermaidGraph('c4-container', ['test/m9/graph-types.test.ts']),
  'c4-component': mermaidGraph('c4-component', ['test/m9/graph-types.test.ts']),
  'layered-architecture': graphIr(),
  'component-diagram': graphIr(),
  'deployment-diagram': graphIr(),
  'network-topology': graphIr(),
  'queue-topology': graphIr(),
  'microservice-map': graphIr(),
  'decision-tree': graphIr(),
  'org-chart': graphIr(),
  'process-flow': graphIr(),
  'concept-map': graphIr(),
  'family-tree': graphIr(),
  'relationship-network': graphIr(),
  'taxonomy-tree': graphIr(),
  'learning-path': graphIr(),
  // custom SVG kit (render_diagram)
  sequence: {
    ...custom('sequence'),
    note: 'alt, opt, loop and other frames, activation bars, colour and legend, time marks; live checks; Mermaid export takes flat messages only',
  },
  fishbone: custom('fishbone'),
  swot: custom('swot'),
  venn: custom('venn'),
  'comparison-matrix': custom('comparison-matrix'),
  timeline: custom('timeline'),
  railroad: custom('railroad'),
  'two-by-two': custom('two-by-two'),
  pyramid: custom('pyramid'),
  'layer-stack': {
    tools: ['render_diagram'],
    guide: 'layer-stack',
    evidence: ['test/golden/layer-stack.light.svg'],
  },
  lifecycle: {
    tools: ['render_diagram', 'validate_diagram'],
    guide: 'lifecycle',
    evidence: ['test/golden/lifecycle.order.light.svg'],
    note: 'states, transitions and live checks (reachable, dead ends, deterministic, trigger stated); drawn through the graph pipeline',
  },
  canvas: {
    tools: ['render_diagram', 'validate_diagram'],
    guide: 'canvas',
    evidence: ['test/golden/canvas.base.light.svg'],
    note: 'authored grid of lanes and time columns with boxes, arrows, zones and a legend; live checks; edit a saved picture with a patch {base, ops}',
  },
  process: {
    tools: ['render_diagram', 'validate_diagram'],
    guide: 'process',
    evidence: ['test/golden/process.purchase.light.svg'],
    note: 'business process in lanes with BPMN-style events, tasks, gateways, boundary events and queues, placed for you; live checks; not BPMN XML',
  },
  cycle: custom('cycle'),
  gantt: custom('gantt'),
  // Mermaid text only
  roadmap: mermaidOnly('roadmap'),
  kanban: mermaidOnly('kanban'),
  'quadrant-chart': mermaidOnly('quadrant-chart'),
  'user-journey': mermaidOnly('user-journey'),
};

for (const id of [
  'array',
  'singly-linked-list',
  'doubly-linked-list',
  'circular-linked-list',
  'stack',
  'queue',
  'deque',
  'bst',
  'avl-tree',
  'red-black-tree',
  'heap',
  'trie',
  'b-tree',
  'segment-tree',
  'graph',
  'adjacency-list',
  'adjacency-matrix',
  'union-find',
  'hash-table',
  'lru-cache',
  'skip-list',
])
  SUPPORT[id] = ds(id);
for (const id of [
  'bar',
  'line',
  'area',
  'scatter',
  'pie',
  'donut',
  'histogram',
  'boxplot',
  'heatmap',
  'radar',
  'waterfall',
  'chart-funnel',
  'chart-treemap',
  'chart-sunburst',
  'sankey',
  'chord',
])
  SUPPORT[id] = chart(id);

for (const id of [
  'bfs-dfs-trace',
  'recursion-tree',
  'dp-table',
  'sorting-frames',
  'call-stack-snapshot',
])
  SUPPORT[id] = trace(id);

const NO_PLAN = (reason: string): Planned => ({ reason, plannedFor: 'no plan yet' });

export const PLANNED: Record<string, Planned> = {
  'package-dependency-tree': NO_PLAN(
    'needs a package.json workspace analyzer; analyze_imports with externals covers imports only',
  ),
  'microfrontend-module-map': NO_PLAN('needs a module-federation analyzer'),
  'react-component-tree': {
    reason: 'the extractor records JSX usage but no tool builds the component tree yet',
    plannedFor: 'v1.1',
  },
  'churn-heatmap': NO_PLAN('analyze_git reports churn numbers; no heatmap renderer'),
  'data-lineage': NO_PLAN('no analyzer'),
  'requirements-traceability': NO_PLAN('no analyzer'),
  'petri-net': NO_PLAN(
    'no renderer (a Graph IR with places and transitions can be drawn with render_graph, unverified)',
  ),
  'request-path-trace': NO_PLAN('no renderer (use sequence)'),
  'packet-layout': NO_PLAN('no renderer'),
  raci: NO_PLAN('no renderer (use comparison-matrix)'),
  'stakeholder-map': NO_PLAN('no renderer (use two-by-two)'),
  'value-chain': NO_PLAN('no renderer'),
  funnel: NO_PLAN(
    'no renderer for the business funnel (use chart-funnel for stage counts, or pyramid)',
  ),
  storyboard: NO_PLAN('no renderer'),
};
