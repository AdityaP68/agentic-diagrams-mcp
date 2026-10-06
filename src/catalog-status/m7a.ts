// Catalog ids this milestone has made supported (must match ids in src/catalog.ts).
// "Supported" means an analyzer emits the Graph IR for it, tested against hand-verified ground truth
// (analyze_schema, analyze_openapi, analyze_infra, analyze_bpmn); render through render_graph / the render option.
export const SUPPORTED_IDS: string[] = [
  'schema-dependency',
  'openapi-endpoint-tree',
  'helm-topology',
  'k8s-topology',
  'docker-compose',
  'terraform-graph',
  'ci-cd-dag',
  'bpmn',
  'swimlane',
];
