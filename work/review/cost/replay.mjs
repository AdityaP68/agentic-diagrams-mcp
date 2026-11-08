// W6 replay of the Stage 1 failure classes and the W13h picture-maker failures: what error text does an agent get back?
const big = { version: 1, directed: true, nodes: Array.from({ length: 300 }, (_, i) => ({ id: "n" + i, label: "node " + i })), edges: Array.from({ length: 600 }, (_, i) => ({ source: "n" + (i % 300), target: "n" + ((i * 7 + 3) % 300) })) };
export default [
  { id: "bar-wrong-keys", tool: "render_diagram", args: { type: "bar", spec: { data: [{ x: "a", y: 1 }], horizontal: true } } },
  { id: "pie-wrong-keys", tool: "render_diagram", args: { type: "pie", spec: { slices: { a: 1 } } } },
  { id: "edge-style-key", tool: "render_graph", args: { graph: { version: 1, directed: true, nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ source: "a", target: "b", style: "dashed" }] } } },
  { id: "group-node-collision", tool: "render_graph", args: { graph: { version: 1, directed: true, nodes: [{ id: "lm", label: "Line manager", group: "lm" }], edges: [], groups: [{ id: "lm", label: "Line manager" }] } } },
  { id: "oversized-graph", tool: "render_graph", args: { graph: big } },
  { id: "wrong-rankdir", tool: "render_graph", args: { graph: { version: 1, directed: true, nodes: [{ id: "a", label: "A" }], edges: [] }, rankdir: "left-to-right" } },
  { id: "calls-no-entry", tool: "analyze_calls", args: { path: "src/server", mode: "forward" } },
];
