// Catalog ids this milestone has made supported (must match ids in src/catalog.ts).
// "Supported" for these M-engine entries means the Mermaid text export (export_mermaid) exists, is validated
// structurally and has goldens; rendering Mermaid is not part of the default path.
export const SUPPORTED_IDS: string[] = [
  'flowchart',
  'state-machine',
  'class-diagram',
  'er-diagram',
  'c4-context',
  'c4-container',
  'c4-component',
  'sequence',
  'gantt',
  'timeline',
  'roadmap',
  'kanban',
  'quadrant-chart',
  'user-journey',
  'mind-map',
  'git-graph',
];
