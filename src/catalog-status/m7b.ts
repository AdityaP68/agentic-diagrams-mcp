// Catalog ids this milestone has made supported (must match ids in src/catalog.ts).
// "Supported" means an analyzer emits the Graph IR for it, tested against hand-verified ground truth
// (analyze_calls, analyze_types); render through the tools' render option or render_graph.
export const SUPPORTED_IDS: string[] = ['call-graph', 'class-diagram'];
