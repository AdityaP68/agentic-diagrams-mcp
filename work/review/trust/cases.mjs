const H = "/Users/adityaprakash/Documents/Agentic Diagram Generation Plugin/work/review/trust/hostile";
const c = String.fromCodePoint;
const labels = [`rlo${c(0x202e)}x`, `zw${c(0x200b)}x`, `c0${c(1)}${c(7)}x`, `ls${c(0x2028)}x`, `q"uote'`, `<script>alert(1)</script>`, `]]>`, `"]; click A call x`, `-->`, `}`, `__proto__`, `constructor`, `a\\nb "x" & <y>`, `end`, `A[x]`, `%%{init}%%`, `subgraph`];
const nodes = labels.map((l, i) => ({ id: "n" + i, label: l, group: i % 2 ? "g1" : undefined }));
const edges = labels.slice(1).map((l, i) => ({ source: "n" + i, target: "n" + (i + 1), label: l }));
const ir = { version: 1, nodes, edges, groups: [{ id: "g1", label: `grp "]; ${c(0x202e)}-->}` }] };
const flatIr = { version: 1, nodes: nodes.map(({ group, ...n }) => n), edges };
const P = (name, extra = {}) => ({ id: name, tool: name, args: { path: H, render: "svg", preview: false, ...extra } });
export default [
  { id: "fs", tool: "analyze_filesystem", args: { path: H, loc: true, render: "tree", name: "fs" } },
  { id: "fs-deep", tool: "analyze_filesystem", args: { path: H, maxDepth: 64, name: "fsdeep", render: "treemap" } },
  { id: "imports", tool: "analyze_imports", args: { path: H, render: true, inline: true, name: "imp" } },
  { id: "calls", tool: "analyze_calls", args: { path: H, render: true, name: "calls" } },
  { id: "types", tool: "analyze_types", args: { path: H, render: true, name: "types" } },
  { id: "schema", tool: "analyze_schema", args: { path: H, render: "both", name: "schema" } },
  { id: "infra", tool: "analyze_infra", args: { path: H, render: "both", name: "infra" } },
  { id: "openapi", tool: "analyze_openapi", args: { path: H, render: "both", name: "openapi" } },
  { id: "bpmn", tool: "analyze_bpmn", args: { path: H, render: "both", name: "bpmn" } },
  { id: "git", tool: "analyze_git", args: { path: H, render: "both", name: "git" } },
  { id: "git-hash", tool: "analyze_git", args: { path: H, authors: "hash", subjects: false, name: "githash" } },
  { id: "symlink-direct", tool: "analyze_filesystem", args: { path: H + "/link-outside", name: "symdir" } },
  { id: "symlink-file", tool: "analyze_imports", args: { path: H + "/link-hosts.ts", name: "symfile" } },
  { id: "outside-abs", tool: "analyze_filesystem", args: { path: "/etc", name: "etc" } },
  { id: "traversal", tool: "analyze_filesystem", args: { path: H + "/../../../../../../etc", name: "trav" } },
  { id: "render-graph", tool: "render_graph", args: { graph: ir, format: "both", name: "rg-elk", preview: false } },
  { id: "render-graph-flat", tool: "render_graph", args: { graph: flatIr, format: "both", engine: "graphviz", name: "rg-dot", preview: false } },
  { id: "render-graph-dark", tool: "render_graph", args: { graph: ir, format: "svg", theme: "dark", name: "rg-dark", preview: false } },
  { id: "mermaid-flow", tool: "export_mermaid", args: { type: "flowchart", spec: ir, name: "mm-flow" } },
  { id: "mermaid-class", tool: "export_mermaid", args: { type: "class-diagram", spec: ir, name: "mm-class" } },
  { id: "mermaid-state", tool: "export_mermaid", args: { type: "state-machine", spec: ir, name: "mm-state" } },
];
