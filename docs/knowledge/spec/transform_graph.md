# `transform_graph` (M4)

Applies a pipeline of operations to a Graph IR and saves the result as a new IR.

## Input

`{ graph?, graphFile?, operations: Op[] (1..8, applied in order), inline?: boolean (true), name?: /^[A-Za-z0-9._-]{1,48}$/, render?, engine?, format?, theme?, rankdir?, highlightCycles?, renderExternals?, collapseDepth?, preview? }` (render options as in `analyze_imports`). Input rules for `graph`/`graphFile` as in `query_graph`.

## Operations

- `collapse { by: "path"|"group" ("path"), depth: int 1..64 }`: every node (except external/unresolved ones) is replaced by its folder. `path`: the folder is the first `depth` segments of the directory part of the node id (a node id without `/` stays as it is). `group`: the ancestor of the node's group at `depth` (the node's own group when shallower; nodes without a group stay). Nodes of `kind` `package` or `unresolved`, with `unresolved: true`, or with an id starting `ext:`/`unresolved:` are preserved unchanged. A folder node: `id` = folder path (with a trailing `/` appended if a preserved node already has that id), `label` = last segment, `kind: "folder"`, `attrs: { files, loc (sum of numeric loc attrs), internalEdges, collapsed: true }`. Edges are aggregated per (source folder, target folder): `attrs.count` = sum of the merged edges' weights (the weight is `attrs.count` when that is a positive safe integer, else 1; sums stop at `Number.MAX_SAFE_INTEGER`), `typeOnly`/`dynamic` true when all merged edges have it, `reexport` when any, `kind` the common kind (or `mixed`). An aggregated edge is `unresolved` (with the first reason) when all merged edges are; otherwise `attrs.unresolvedCount` says how many were. Edges inside one folder disappear from the edge list and are counted (by weight) in the folder's `internalEdges`; a self-loop on a preserved or folderless node is not drawn either and is counted in `stats.keptSelfLoops` (present only above 0). The result has no groups (the folder nodes are flat) and kept nodes lose their `group` reference and `meta.collapsedBy`, `meta.collapseDepth`.
- `filter { include?, exclude?, nodeKinds?, excludeNodeKinds?, edgeKinds?, excludeEdgeKinds?, hideExternals?, hideUnresolved?, excludeTypeOnly?, dropIsolated? }`: keeps nodes whose id matches `include` (when given), does not match `exclude`, whose kind passes the kind lists, that are not packages (`hideExternals`) or unresolved nodes (`hideUnresolved`); keeps edges whose endpoints are kept, whose kind passes, that are not unresolved (`hideUnresolved`) or type-only (`excludeTypeOnly`); `dropIsolated` then removes nodes without edges. Groups with no remaining node (directly or through descendants) are removed.
- `focus { node, hops = 1 (0..1000), direction = "both"|"in"|"out" }`: the nodes at distance at most `hops` from `node` following out edges, in edges, or both; the result is the induced subgraph (all edges between kept nodes). `meta.focus` and `meta.focusHops` are set. Unknown node: `INVALID_INPUT`.
- `reduce { edgeKinds? }`: transitive reduction. On a DAG an edge u->v is removed when another path u->...->v exists. With cycles the reduction is not unique, so it works on the condensation (strongly connected components): all edges inside a component are kept, and all edges between two components are removed when the condensation has another path between them. Unresolved edges and edges outside `edgeKinds` are never removed. More than 20,000 components: `LIMIT_EXCEEDED`.

As in `query_graph`, nodes, edges and groups always carry `attrs` (possibly `{}`). Glob rules and errors are those of `query_graph`.

Output ordering: nodes by id, edges by (source, target, kind), group order preserved.

## Output

`{ graphFile: { name, path, bytes }, before: { nodes, edges, groups }, after: {...}, steps: [{ op, nodesBefore, nodesAfter, edgesBefore, edgesAfter, ...op-specific }], graph?, render?, durationMs }`. The IR is saved as `[<name>-]transform-<12 hex>.json` (always valid per `GraphSchema`); `graph` is also returned inline when `inline` and the result has at most 300 nodes plus edges. `render` as in `analyze_imports`: the rendered graph is the result with externals hidden (unless `renderExternals`), collapsed to fit when too big, cycles highlighted.

Errors: `INVALID_INPUT` (bad input or IR, unknown node, bad glob), `NOT_FOUND`/`PATH_DENIED` (graphFile), `LIMIT_EXCEEDED`, `TIMEOUT`.
