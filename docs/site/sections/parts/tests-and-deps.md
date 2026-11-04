# Tests and dependencies

**Who this is for:** a contributor adding tests, or a reviewer checking what the project depends on.
**Last verified commit:** `abf08cd`

## Tests

There are 344 files under `test/`, in 35 folders. The unit run is `npm run test:unit`, which starts vitest through `scripts/run-guarded.mjs`. Vitest picks up every `test/**/*.test.ts` file and runs them in a Node environment with a 30-second per-test timeout. `docs/STATE.md` records 3,169 tests green with one Linux-only test skipped on macOS.

`test/golden` is by far the largest folder (148 files, mostly reference SVG and output files that only `npm run snapshots:update` may change). Next come `test/helpers` (23 shared helpers), `test/e2e` (18 black-box tool runs), `test/trace` and `test/trials` (15 each). Several folders carry milestone codes (`m5`, `m6`, `m7a`, `m7b`, `m9` to `m13`); the naming cleanup plan covers them.

P3 shows files per folder: `diagram-out/2026-11-04/parts-tests-per-folder-bar-69805d6c8c8c.svg`. The counts come from the `test_folders` list in `docs/site/_inventory/facts.json`.

## Dependencies

Runtime has nine direct dependencies, all pinned to exact versions: the MCP SDK, resvg WASM (PNG), viz-js (Graphviz WASM), the VS Code Tree-sitter WASM bundle, elkjs (layout), fast-xml-parser, ignore (`.gitignore` rules), yaml and zod. Nine dev dependencies cover linting, formatting, types and tests (eslint, prettier, typescript, vitest, fast-check, tsx and their helpers). Node 24 or newer is required.

The software bill of materials `docs/evidence/sbom.cdx.json` lists 110 components. Licenses: 97 MIT, 8 ISC, 2 BSD-3-Clause, 1 BSD-2-Clause, 1 MPL-2.0 (the resvg WASM package) and 1 under the expression "EPL-2.0 OR GPL-3.0-or-later". P4 is the pie: `diagram-out/2026-11-04/parts-licenses-pie-ce8e07f56109.svg`. These counts came from tallying license ids in the file, not from a tool that checks them.

## Claims

| Claim                                          | Source                           | Identifier                |
| ---------------------------------------------- | -------------------------------- | ------------------------- |
| Tests are every test file under test/          | vitest.config.ts:5               | include                   |
| Tests run in a Node environment                | vitest.config.ts:6               | environment               |
| The per-test timeout is 30 seconds             | vitest.config.ts:10              | testTimeout               |
| Unit tests run through a guard script          | package.json:14                  | vitest                    |
| Node 24 or newer is required                   | package.json:8                   | node                      |
| The MCP SDK is a pinned runtime dependency     | package.json:71                  | @modelcontextprotocol/sdk |
| PNG output uses resvg WASM                     | package.json:72                  | @resvg/resvg-wasm         |
| Graphviz runs as WASM through viz-js           | package.json:73                  | @viz-js/viz               |
| Tree-sitter parsers ship as WASM               | package.json:74                  | @vscode/tree-sitter-wasm  |
| ELK layout comes from elkjs                    | package.json:75                  | elkjs                     |
| zod validates the Graph IR                     | package.json:79                  | zod                       |
| Vitest is a dev dependency                     | package.json:68                  | vitest                    |
| The bill of materials is CycloneDX             | docs/evidence/sbom.cdx.json:3    | CycloneDX                 |
| One component is MPL-2.0 licensed              | docs/evidence/sbom.cdx.json:142  | MPL-2.0                   |
| One component has a dual EPL or GPL expression | docs/evidence/sbom.cdx.json:624  | expression                |
| One component is BSD-2-Clause                  | docs/evidence/sbom.cdx.json:1358 | BSD-2-Clause              |
| About 3,169 tests are green                    | docs/STATE.md:4                  | tests                     |
