// Diagram catalog (brief §5). Engines: G Graphviz/ELK, C custom SVG kit (also all charts), M Mermaid text export. No Vega engine ships.
import { SUPPORTED } from './catalog-status/index.ts';
import { RENDER_LIMITS } from './render/index.ts';
// Status is `planned` until the owning milestone ships a renderer; diagram_catalog reports it honestly.
export type Engine = 'G' | 'C' | 'M';
export type Status = 'planned' | 'supported';

export interface CatalogEntry {
  id: string;
  title: string;
  category: string;
  engines: Engine[];
  milestone: string;
  status: Status;
}

const title = (id: string) => id.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

function rows(
  category: string,
  engines: Engine[],
  milestone: string,
  ids: string[],
): CatalogEntry[] {
  return ids.map((id) => ({
    id,
    title: title(id),
    category,
    engines,
    milestone,
    status: 'planned' as const,
  }));
}

export const CATALOG: CatalogEntry[] = [
  ...rows('code', ['C'], 'M3', ['folder-tree', 'treemap', 'sunburst']),
  ...rows('code', ['G'], 'M4', [
    'import-graph',
    'package-dependency-tree',
    'microfrontend-module-map',
    'react-component-tree',
  ]),
  ...rows('code', ['G'], 'M7', ['call-graph']),
  ...rows('code', ['G', 'M'], 'M7', ['class-diagram']),
  ...rows('code', ['C', 'M'], 'M7', ['git-graph']),
  ...rows('code', ['C'], 'M7', ['churn-heatmap']),
  ...rows('architecture', ['C'], 'layer-stack', ['layer-stack']),
  ...rows('architecture', ['G'], 'M2', [
    'layered-architecture',
    'component-diagram',
    'deployment-diagram',
    'network-topology',
    'queue-topology',
    'microservice-map',
  ]),
  ...rows('architecture', ['G', 'M'], 'M2', ['c4-context', 'c4-container', 'c4-component']),
  ...rows('behavior', ['C', 'M'], 'M6', ['sequence']),
  ...rows('behavior', ['G', 'M'], 'M2', ['flowchart', 'state-machine']),
  ...rows('behavior', ['G', 'C'], 'M7', ['bpmn', 'swimlane']),
  ...rows('behavior', ['C'], 'M6', ['request-path-trace']),
  ...rows('behavior', ['G'], 'M2', ['decision-tree']),
  ...rows('behavior', ['G'], 'lifecycle', ['lifecycle']),
  ...rows('behavior', ['C'], 'canvas', ['canvas']),
  ...rows('behavior', ['C'], 'process', ['process']),
  ...rows('data', ['G', 'M'], 'M7', ['er-diagram']),
  ...rows('data', ['G'], 'M7', ['schema-dependency', 'openapi-endpoint-tree', 'data-lineage']),
  ...rows('infra', ['G'], 'M7', [
    'helm-topology',
    'k8s-topology',
    'docker-compose',
    'terraform-graph',
    'ci-cd-dag',
  ]),
  ...rows('data-structure', ['C', 'G'], 'M5', [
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
  ]),
  ...rows('algorithm-trace', ['C'], 'M5', [
    'bfs-dfs-trace',
    'recursion-tree',
    'dp-table',
    'sorting-frames',
    'call-stack-snapshot',
  ]),
  ...rows('other', ['C', 'M'], 'M6', ['gantt', 'roadmap', 'timeline']),
  ...rows('other', ['C'], 'M6', ['railroad', 'packet-layout']),
  ...rows('other', ['G'], 'M7', ['requirements-traceability', 'petri-net']),
  ...rows('business', ['G'], 'M2', ['org-chart', 'process-flow']),
  ...rows('business', ['C', 'M'], 'M6', ['kanban']),
  ...rows('business', ['C'], 'M6', ['raci', 'stakeholder-map']),
  ...rows('business', ['C'], 'M6', ['value-chain', 'funnel']),
  ...rows('thinking', ['G', 'M'], 'M2', ['mind-map']),
  ...rows('thinking', ['G'], 'M2', ['concept-map']),
  ...rows('thinking', ['C'], 'M6', [
    'fishbone',
    'swot',
    'two-by-two',
    'venn',
    'pyramid',
    'cycle',
    'comparison-matrix',
  ]),
  ...rows('thinking', ['C', 'M'], 'M6', ['quadrant-chart']),
  ...rows('people', ['C', 'M'], 'M6', ['user-journey']),
  ...rows('people', ['G'], 'M2', ['family-tree', 'relationship-network']),
  ...rows('people', ['C'], 'M6', ['storyboard']),
  ...rows('chart', ['C'], 'M3', [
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
  ]),
  ...rows('education', ['G', 'C'], 'M6', ['taxonomy-tree', 'learning-path']),
].map((e) => (SUPPORTED.has(e.id) ? { ...e, status: 'supported' as const } : e));

export const NOT_SUPPORTED = [
  'illustration, logos, icons, photo-style art',
  'pixel-accurate UI mockups',
  'floor plans, maps/GIS, CAD, circuits, 3D, TikZ',
  'animation or video (step frames only)',
  'editing or exporting draw.io, Visio or Lucidchart files',
  'interactive pan/zoom (static output only)',
  'live DB introspection (DDL files only)',
  'live profiling and flamegraphs (v2)',
  `graphs above the render caps are summarized or must be reduced first (Graphviz ${RENDER_LIMITS.graphviz.nodes.toLocaleString('en-US')} nodes / ${RENDER_LIMITS.graphviz.edges.toLocaleString('en-US')} edges, ELK ${RENDER_LIMITS.elk.nodes.toLocaleString('en-US')} nodes / ${RENDER_LIMITS.elk.edges.toLocaleString('en-US')} edges)`,
];
