# Tests and borrowed components

**Who this is for:** anyone who wants to know how the project checks itself and which outside software it relies on, including a reviewer checking licenses.
**Last verified commit:** `abf08cd`

## Tests

A test is a small program that runs part of the project and checks the result. There are 344 files under `test/`, in 35 folders. The fast run is `npm run test:unit`, which starts a test runner called vitest through a guard script. It picks up every file ending `.test.ts`, runs them in a Node environment (the engine that runs the program) and gives each test at most 30 seconds. The project's status file records 3,169 tests passing, with one Linux-only test skipped on macOS.

![Bar chart of test file counts in nine groups; golden is largest at 148, other folders 60, build-stage folders 46.](../../img/P3.png)

How are the 344 test files spread over folders? The golden folder (saved reference outputs) towers over the rest; "build-stage folders" and "other folders" each add up several small folders. The bar tool has no horizontal option, so the bars are vertical with short labels.

Reading the chart: `golden` (148 files) mostly holds saved reference pictures and outputs that only `npm run snapshots:update` may change. Next come `helpers` (23 shared helpers, not tests themselves), `end-to-end` (18 runs of whole tools), `trace` and `trials` (15 each), `docs-guards` (10) and `trial` (9). "Build-stage folders" is nine folders (46 files) whose names are old build-stage codes, which a naming-cleanup plan covers. "Other folders" is the remaining 60 files in about 20 small folders. Counts come from the `test_folders` list in `docs/site/_inventory/facts.json`.

## Borrowed components

Running the program needs nine direct dependencies (outside packages), all pinned to exact versions: the MCP SDK (talks to the assistant), resvg (turns pictures into PNG), viz-js (runs Graphviz), the VS Code Tree-sitter bundle (understands code), elkjs (lays out diagrams), fast-xml-parser (reads XML), ignore (follows `.gitignore` rules), yaml (reads YAML files) and zod (checks data shapes). Nine more are used only while developing: for linting, formatting, types and tests (eslint, prettier, typescript, vitest, fast-check, tsx and their helpers). Node 24 or newer is required.

The software bill of materials, `docs/evidence/sbom.cdx.json`, lists 110 components including indirect ones. Their licenses: 97 MIT, 8 ISC, 2 BSD-3-Clause, 1 BSD-2-Clause, 1 MPL-2.0 (the resvg WASM package) and 1 under the expression "EPL-2.0 OR GPL-3.0-or-later".

![Pie chart: 97 MIT, 8 ISC and a slice labelled Other (4) holding the 5 components with rarer licenses.](../../img/P4.png)

Under which licenses do the project's 110 borrowed components come? Almost all are MIT; the four licenses with only a few components each are merged into "Other (4)", which counts 5 components, and are named in the text.

The merged four licenses are BSD-3-Clause (2 components), BSD-2-Clause, MPL-2.0 and the EPL-2.0 OR GPL-3.0-or-later expression. These counts came from tallying license ids in the file, not from a tool that checks them, and this page gives no legal advice.

## Glossary

- **Test / unit test:** a small automatic check of one piece of the program.
- **vitest:** the tool that runs the tests.
- **Node:** the engine that runs the program (JavaScript outside a browser).
- **Golden file:** a saved correct output that tests compare against; changing one is a deliberate act.
- **End-to-end test:** a test that uses a whole tool the way a user would.
- **Dependency:** outside software the project uses; "direct" means chosen by the project, otherwise it came along with another.
- **Pinned version:** an exact version number, so a surprise upgrade cannot change behavior.
- **WebAssembly (WASM):** a compact format that lets software written in other languages run inside this program with nothing extra to install.
- **License:** the legal terms under which software may be used and shared.
- **MIT, ISC, BSD, MPL, EPL, GPL:** common license families; MIT, ISC and BSD are very permissive, MPL, EPL and GPL add conditions to sharing changes.
- **Software bill of materials (SBOM):** a list of every component in a piece of software, with its version and license.
- **CycloneDX:** a standard format for such a list.

## For maintainers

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
