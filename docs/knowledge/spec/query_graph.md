# `query_graph` (M4)

Read-only structural queries over a Graph IR.

## Input

`{ graph?: <Graph IR>, graphFile?: string, query: <Query>, edgeKinds?: string[], ignoreTypeOnly?: boolean (false), ignoreUnresolved?: boolean (false), limit?: int 1..1000 (50), maxMembers?: int 1..500 (50) }`.

Exactly one of `graph` (inline IR) or `graphFile` (the name of a saved IR `.json` in the output directory, for example from `analyze_imports`; read with `Sandbox.readOutFile`) must be given, else `INVALID_INPUT`. The IR is validated with `GraphSchema` and the hard IR caps (50,000 nodes / 200,000 edges), not the 2,000-node tool default. A `graphFile` that does not exist is `NOT_FOUND`, a name that is not a plain output file name is `PATH_DENIED`, a file that is not a valid IR is `INVALID_INPUT`.

The edge view: only edges of `edgeKinds` (when given), without `attrs.typeOnly` edges when `ignoreTypeOnly`, without unresolved edges when `ignoreUnresolved`. Parallel edges count once; self-loops are not adjacency but make a node cyclic. Results report `edges` as the number of distinct (source, target) pairs including self-loops. All ordering is by node id in code-unit order.

## Queries (`query.type`)

- `cycles`: cyclic strongly connected components (more than one node, or a self-loop), largest first (ties by smallest member id). Result `{ nodes, edges, cycleCount, nodesInCycles, edgesInCycles, sccs: [{ size, members, membersTruncated, cyclic: true, backEdges: [{source, target}], backEdgesTruncated?, cycle: [ids] }], truncated }`. `members` are sorted ids (at most `maxMembers`); `backEdges` are the DFS back edges when walking the component from its smallest member visiting neighbours in id order (removing them makes the component acyclic); `cycle` is a shortest cycle through the smallest member (first id repeated at the end).
- `sccs` `{ minSize = 2 }`: all strongly connected components of at least `minSize` nodes (1 lists every node), same entry shape (`cyclic` says whether it is a cycle) with `{ componentCount, matching }`.
- `fan` `{ top = 10, node?, nodeKinds? }`: `topFanIn` and `topFanOut`: `[{ id, in, out }]` sorted by that degree descending then id; degrees are counts of distinct neighbour nodes; nodes with degree 0 are omitted; `nodeKinds` restricts which nodes are ranked. With `node`: `node: { id, in, out, inNeighbors, outNeighbors, truncated }`. Unknown node: `INVALID_INPUT` (`path: "query.node"`, hint with similar ids).
- `path` `{ from, to, maxPaths = 3 (1..50) }`: `{ reachable, length, shortestPathCount, paths: [[ids]], truncated }`, shortest paths in lexicographic order of their id sequences; `reachable: false` with `paths: []` when there is none. `from == to` gives length 0 and one path.
- `orphans` `{ nodeKinds? }`: nodes without any in or out edge (and no self-loop): `{ orphanCount, orphans, truncated }`.
- `reachability` `{ from, direction = "out"|"in", maxDepth? }`: `{ reachableCount, byDepth: { "1": n, ... }, reachable: [{id, depth}], truncated }` (the start node is not included), by depth then id.
- `layers` `{ layers: [{ name, patterns: [glob] }] (2..32, top layer first), strict = false }`: each node is assigned the first layer with a matching glob (globs match node ids; `*`/`?` stay within a path segment, `**` crosses segments, `**/` also matches zero directories, `[a-z]`, `{a,b}`, a trailing `/` means everything below). An edge from a layer to an earlier (higher) layer is a violation `upward`; with `strict`, an edge that skips a layer (to a layer more than one below) is a violation `skip`. Nodes matching no layer are `unassigned`; nodes matching several layers are `ambiguous` (first wins). Result `{ layers: [{name, nodes}], unassigned, ambiguous, violationCount, violations: [{ source, target, from, to, kind }], byLayerPair: [{from, to, count}], truncated, ok }`.

Every list is bounded by `limit` and reports `truncated`. `INVALID_INPUT` for unknown node ids and bad globs (unterminated `[` or `{`, empty, longer than 256 characters, or too complex: at most 1,024 tokens per pattern over all brace alternatives and 4,096 per pattern list). Deadlines are checked per node. Deterministic: same input, byte-identical output.
