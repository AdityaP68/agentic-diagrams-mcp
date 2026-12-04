# Engine notes

Quirks learned during the build. Append as discovered.

## MCP SDK 1.31 + zod 4

- Use `McpServer.registerTool(name, { title, description, inputSchema: <zod raw shape>, annotations }, handler)`; the SDK validates arguments against the shape before the handler runs. Argument errors surface as protocol errors; handler errors should be returned as `isError` results (see `safe()` in `src/server.ts`).
- Import deep paths with `.js` suffix: `@modelcontextprotocol/sdk/server/mcp.js`, `.../server/stdio.js`, `.../client/index.js`, `.../client/stdio.js`.
- `StdioClientTransport` replaces the child's environment unless `env` is passed; tests pass a cleaned `process.env`.

## Node / TypeScript

- Source uses `.ts` import specifiers; the build (`tsconfig.build.json`) rewrites them with `rewriteRelativeImportExtensions`. `dist/` is gitignored.
- `module.registerHooks` (Node 24) sees both ESM and CJS resolution; `test/helpers/trace-modules.cjs` uses it to prove which modules load.
- macOS: `sandbox-exec -p '(version 1)(allow default)(deny network*)' ...` works for the whole stdio server (pipes are not network).

## Graphviz (@viz-js/viz 3.31)

- `const viz = await instance(); viz.render(dot, { format: 'svg', engine: 'dot' })` returns `{ status, output, errors }` (no throw on bad DOT). The WASM is embedded in the package; no fetch is needed.
- Graphviz uses its own font estimates. We emit `fixedsize=true` with node width/height computed from the bundled DejaVu metrics (`src/render/font.ts`), so text cannot overflow its box in either SVG or PNG.
- Output carries an XML prolog, DOCTYPE and a version comment; `normalizeSvg` strips them (version strings would change bytes across upgrades) and swaps the font family for the system stack.
- DOT ids are never user text: nodes are `n0..`, clusters `cluster_0..`; the original id appears only inside a quoted `tooltip`.

## ELK (elkjs 0.12, bundled build)

- `import ELK from 'elkjs/lib/elk.bundled.js'`: under native ESM the default import is `module.exports` (the class); the code handles both shapes. It runs on the calling thread (FakeWorker), so we run it inside our worker thread.
- Compound graphs: `elk.hierarchyHandling: INCLUDE_CHILDREN` plus `elk.json.edgeCoords: ROOT` gives root-relative edge and label coordinates; node coordinates are parent-relative and are accumulated while drawing.
- Results contain `$H` hash fields; we never serialize the laid-out graph, only our own input graph (saved as the `.json` source).
- Determinism: `elk.randomSeed=1` and `considerModelOrder` (nodes and edges) keep layouts stable.

## resvg-wasm (@resvg/resvg-wasm 2.6.2)

- `initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')))` once per worker; never pass a URL (it would fetch).
- No system fonts: pass `fontBuffers` (DejaVu Sans) with `loadSystemFonts: false` and set default/sans/serif/monospace families to it. PNG output is therefore identical on every machine.
- A `font-family` attribute containing double quotes inside a double-quoted attribute makes the SVG invalid XML ("expected space"); the system stack is written unquoted (`Segoe UI`).
- PNG size policy: full PNG up to 2400x4000 px and 5 MB; the inline preview is capped at 800 px width and 150 KB and is downscaled in steps of 0.8 until it fits.

## Workers

- Every render runs in a throwaway `worker_threads` Worker (timeout, `terminate()`, 1 GB old-space limit). The worker entry requires `scripts/no-network.cjs` before importing any engine, because workers started by a launcher-installed guard do not inherit it from `NODE_OPTIONS`.
- Worker code runs unbundled under Node type stripping in tests (`src/render/*.ts`): it must not use enums, parameter properties or value imports of `errors.ts`.

## Performance (M1 MacBook, seeded random graphs)

- Cost depends on structure far more than size. Sparse DAG-like graphs: Graphviz 500 nodes 0.4 s, 1000 nodes 1.1 s, 2000 nodes 3 s; ELK 500 nodes 1.8 s, 1000 nodes 8.9 s, 2000 nodes 44 s. Random cyclic graphs are much worse: Graphviz flat 1000 nodes / 2500 edges 30 s, ELK grouped 250 / 600 21 s, 400 / 1000 over 60 s and over 1 GB heap.
- Above 400 nodes+edges (`LARGE_GRAPH`) both engines use a cheaper profile: Graphviz `mclimit=0.2, nslimit=4, nslimit1=4, splines=line` (grouped 500 / 1000: 53 s down to 1.7 s); ELK POLYLINE routing and `thoroughness=1`.
- Hence the render caps (`RENDER_LIMITS`) and the worker timeout as the backstop. Group nesting beyond ~2000 levels crashes Graphviz (wasm assertion); the schema caps depth at 32.
- ELK `elk.nodeSize.minimum` for compound nodes is in layout space, so it is transposed for TB/BT (`minSize()` in `elk.ts`); without it ELK ignores long group labels.
- Graphviz decodes HTML entities and `\N`-style escapes in labels and tooltips; we escape `&` and replace backslashes in tooltips so both engines show the same text.

- Canvas layout (M-series Mac, worst case: 24 x 24 grid, 120 boxes, 200 far edges with labels): about 0.6 s, 3,300 crossings (the 30a router had 4,586). Crossing cost is 1,000 per run passing a junction, plus 600 per run passing a junction where the new route turns and 60 per earlier run on a lattice interval (capped at 30); tracks are then ordered per gutter line by moving whole tracks until no move cuts the pairwise crossings. A route that needs more than 5 runs is searched again with the run count in the state (R8).

## Filesystem analyzer (M3)

- `.gitignore` matching uses the `ignore` package (7.x): `ig.test(path)` returns `{ ignored, unignored }`; directories need a trailing `/`; paths must be relative and non-empty or it throws (we count a throw as `hostileName`). Git precedence is reproduced by testing each level's file from outermost to innermost, so deeper files override shallower ones; an ignored directory is never entered.
- Walker performance (M1 MacBook): 100,000 files in one directory: 0.5 s without render, 1.8 s treemap, 2.4 s tree view, 9 s with LOC (each file is resolved and opened through the Sandbox). A 64-level chain renders in under 0.7 s. The walker yields to the event loop every 200 directories; one huge directory is still a single synchronous readdir+lstat loop.
- Draw cap: at most 4,000 nodes (the root included) are drawn; `limitNodes` selects the largest nodes parent-first with a heap and folds the rest into one `(other N)` leaf per drawn directory. A budget of 0 is valid (only the root and one `(other)` entry).
- Treemap: squarified (Bruls) with nested headers up to 6 levels; labels are truncated or omitted by available width, tiles keep a `<title>` tooltip. Sunburst: 5 rings, arcs narrower than 0.004 rad are not drawn (they stay in the parent's angle); tangential labels are `rotate(angle)` flipped on the lower half.
- `toLocaleString('en-US')` is used for thousands separators (deterministic in Node with full ICU).

## Per-milestone notes (index)

Each milestone keeps its own notes under `docs/knowledge/engine-notes/`; read them when working in that area. One line per file:

- `m4.md`: import resolution rules (tsconfig, package.json, Python roots, Java), cycle highlighting, benchmarks and limits.
- `m5.md`: data-structure builders and algorithm traces: invariants by construction, frame accounting, drawing geometry.
- `m6.md`: the custom SVG kit: text measurement, per-kind layout rules, overflow checks.
- `m7a.md`: schema, infra, BPMN, OpenAPI and git analyzers: supported syntax, parser limits, the git threat model.
- `m7b.md`: symbol extraction and name-based call resolution: tree-sitter node shapes, budgets, review hardening.
- `m8.md`: Mermaid export: pinned syntax subset, escaping rules, unverified risks.

Contracts per tool: `docs/knowledge/spec/*.md` (indexed in `docs/knowledge/spec.md`). The evidence pack (SBOM, licenses, network proof, threat model, exit criteria) is `docs/evidence/`.
