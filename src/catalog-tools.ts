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
const mermaidOnly = (id: string): Support => ({
  tools: ['export_mermaid'],
  guide: `mermaid-${id}`,
  evidence: [`test/golden/m8.${id}.mmd`],
});
const mermaidGraph = (id: string, evidence: string[]): Support => ({
  tools: ['render_graph', 'export_mermaid'],
  guide: `mermaid-${id}`,
  evidence: [`test/golden/m8.${id}.mmd`, ...evidence],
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
});
const analyzer = (tool: string, evidence: string[]): Support => ({
  tools: [tool],
  guide: 'analyzers',
  evidence,
});

export const SUPPORT: Record<string, Support> = {
  // filesystem and code analyzers
  'folder-tree': analyzer('analyze_filesystem', ['test/golden/fs.tree.size.svg']),
  treemap: analyzer('analyze_filesystem', ['test/golden/fs.treemap.size.svg']),
  sunburst: analyzer('analyze_filesystem', ['test/golden/fs.sunburst.size.svg']),
  'import-graph': analyzer('analyze_imports', ['test/golden/m4.imports.ts-repo.ir.txt']),
  'call-graph': analyzer('analyze_calls', ['test/golden/m7b.calls.ts.ir.txt']),
  'class-diagram': {
    tools: ['analyze_types', 'export_mermaid'],
    guide: 'mermaid-class-diagram',
    evidence: ['test/golden/m7b.types.ts.ir.txt', 'test/golden/m8.class-diagram.mmd'],
  },
  'git-graph': {
    tools: ['analyze_git', 'export_mermaid'],
    guide: 'mermaid-git-graph',
    evidence: ['test/golden/m8.git-graph.mmd', 'test/m7a/gt-git.e2e.test.ts'],
  },
  // data and infra analyzers
  'er-diagram': {
    tools: ['analyze_schema', 'export_mermaid'],
    guide: 'mermaid-er-diagram',
    evidence: ['test/golden/m7a.schema.er.txt', 'test/golden/m8.er-diagram.mmd'],
  },
  'schema-dependency': analyzer('analyze_schema', ['test/golden/m7a.schema.dependency.txt']),
  'openapi-endpoint-tree': analyzer('analyze_openapi', ['test/golden/m7a.openapi.txt']),
  'helm-topology': analyzer('analyze_infra', ['test/golden/m7a.infra.txt']),
  'k8s-topology': analyzer('analyze_infra', ['test/golden/m7a.infra.txt']),
  'docker-compose': analyzer('analyze_infra', ['test/golden/m7a.infra.txt']),
  'terraform-graph': analyzer('analyze_infra', ['test/golden/m7a.infra.txt']),
  'ci-cd-dag': analyzer('analyze_infra', ['test/golden/m7a.infra.txt']),
  bpmn: analyzer('analyze_bpmn', ['test/golden/m7a.bpmn.txt']),
  swimlane: analyzer('analyze_bpmn', ['test/golden/m7a.bpmn.txt']),
  // Graph IR diagrams drawn by render_graph (flowcharts, architecture maps, org charts, networks, trees)
  flowchart: mermaidGraph('flowchart', ['test/m9/graph-types.test.ts']),
  'state-machine': mermaidGraph('state-machine', ['test/m9/graph-types.test.ts']),
  'mind-map': mermaidGraph('mind-map', ['test/m9/graph-types.test.ts']),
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
  sequence: custom('sequence'),
  fishbone: custom('fishbone'),
  swot: custom('swot'),
  venn: custom('venn'),
  'comparison-matrix': custom('comparison-matrix'),
  timeline: custom('timeline'),
  railroad: custom('railroad'),
  'two-by-two': custom('two-by-two'),
  pyramid: custom('pyramid'),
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
  'bfs-dfs-trace',
  'recursion-tree',
  'dp-table',
  'sorting-frames',
  'call-stack-snapshot',
])
  SUPPORT[id] = trace(id);

const CHARTS: Planned = {
  reason: 'no chart renderer in v1',
  plannedFor: 'v1.1 (custom SVG on the M6 kit; sankey and chord to be decided)',
};
const NO_PLAN = (reason: string): Planned => ({ reason, plannedFor: 'no plan yet' });

export const PLANNED: Record<string, Planned> = {
  ...Object.fromEntries(
    [
      'bar',
      'line',
      'area',
      'scatter',
      'pie',
      'donut',
      'heatmap',
      'histogram',
      'boxplot',
      'radar',
      'chart-treemap',
      'chart-sunburst',
      'sankey',
      'chord',
      'waterfall',
      'chart-funnel',
    ].map((id) => [id, CHARTS]),
  ),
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
  funnel: NO_PLAN('no renderer (use pyramid)'),
  storyboard: NO_PLAN('no renderer'),
};
