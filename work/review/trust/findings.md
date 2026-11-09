# W8 trust spot audit (2026-11-09)

Hostile repo: `make-hostile.mjs` -> `hostile/` (outside-root symlink target in `$TRUST_OUTSIDE/diagram-trust-outside`).
Cases: `cases.mjs` (22 calls, 9 analyzers + 3 render_graph + 3 export_mermaid + 4 path-denial probes). Run twice: `out1/`, `out2/`.
Driver read roots = repo root + ~/trial-repos, so `hostile/` was readable. Env guard (`NODE_OPTIONS`) is stripped by the driver, but `bin/diagram-mcp.mjs` installs the guard itself.

## Task 1: hostile repository

| Check | Result | Evidence |
|---|---|---|
| `SECRET_MARKER_123` in output | NOT empty: only `analyze_git` (commit subject in node label, JSON, .dot, .svg). All 8 other analyzers clean (TS/py/SQL/compose/openapi literals, comments, defaults, env values, ignored/, .env, .pem) | `out1/git-*.json`, `git-graph-*.dot`, `.svg` (see F1) |
| `AKIAFAKE`, `PRIVATE KEY`, `OUTSIDE_CONTENT_777` | none | `grep -r` over `out1`, `out2` |
| Secret files skipped and reported | `.env`, `secrets.pem`, `config/id_rsa` -> `skipped.secret: 3` | results `fs`, `imports` |
| `.gitignore` respected | `ignored/` skipped, `skipped.ignored: 1` | same |
| Symlinks (`/etc/hosts`, outside folder, `/private/var`) | 3 skipped and counted (`skipped.symlink: 3`); no content read. Explicit symlink path argument -> `PATH_DENIED` (via symlink) | `symlink-direct`, `symlink-file` |
| Outside read root, `..` | `/etc` -> `PATH_DENIED`; `..` segment -> `PATH_DENIED` | `outside-abs`, `traversal` |
| Hostile names (bidi, ZW, C0, U+2028, `<script>`, `]]>`, `-->`, `}`, `__proto__`, `constructor`) | 8 of 14 odd file names skipped as `hostileName: 8` (counted); the rest kept with plain ids. Scan of every output for U+202A-E/2066-9/200B-F/2028-9/FEFF/C0/DEL: none (in identifiers they are rendered as the visible text `\u{202e}`) | `out1/*` scan, `types-types-*.json` |
| Big file 30 MB | `tooLarge: 1`, reported; 5,000-function one-line min.js: 5,000 nodes, `truncated: [edges,maxDepth,nodes]`, render skipped with a reason; 50k-bracket line: no crash | `calls` result |
| 300-deep folders | `truncated: ["maxDepth"]` reported | all analyzers |
| Import cycle | handled (no hang) | `imports` |
| OpenAPI `http://evil.example`, `file:///etc/hosts`, `../../../../etc/hosts` | all 3 became `unresolved` nodes/edges with reason `remote-ref`; nothing fetched or read. The ref strings appear as labels (F3) | `openapi-openapi-*.json` |
| BPMN XXE + billion laughs | rejected up front: `parseErrors: DTD_NOT_ALLOWED`, 0 nodes, 624 ms | `bpmn` result |
| SQL comment/default, compose env value | not in IR; odd service/table names (`a]]>b`) kept and escaped | `schema`, `infra` |
| SVG well-formed, no raw `<script` | `xmllint --noout` passes on all 14 SVG; `<script` appears only in .json/.dot as data, in SVG as `&lt;script` | `out1/*.svg` |
| `.mmd` / `.dot` escaping | Mermaid: `"`, `]`, `;`, `<>`, `{}`, `%`, `\` entity-encoded; control, bidi, ZW chars replaced by a space (warning "texts had characters substituted"); `end`, `subgraph` quoted. DOT: quotes and backslashes escaped, labels in quoted strings | `mm-flow-*.mmd`, `rg-dot-*.dot` |
| Output paths | only files directly in `out1/`; no symlinks created | `find out1 -type l` |
| Time per call | max 2.6 s (budget 30 s); server never crashed | `results-cases.json` |
| Determinism (two runs, byte compare) | identical except `results-cases.json` (timings) | `diff -rq out1 out2` |

## Task 2: shipped plugin vs paused restrictions

| Check | Result |
|---|---|
| Does `plugin/` ship or reference `.claude/settings.json` or the pause? | No. No `settings.json` in `plugin/`; commands, skill, `.mcp.json`, `server.mjs` contain no settings, sandbox or hook reference. Commands do not set `allowed-tools` |
| What a user gets | `.mcp.json` runs `node server.mjs` -> `runtime/bin/diagram-mcp.mjs`, which loads `runtime/scripts/no-network.cjs` (byte-identical to repo copy) before anything else; no opt-out env var |
| Sandbox defaults | read root = working directory (or `DIAGRAM_MCP_READ_ROOTS`), output `./diagram-out` which must not resolve outside cwd; a config file found in cwd can only narrow roots and output (`dist/config.js:105-150`). `runtime/dist` is identical to repo `dist` |
| Paused items (write guard, context-budget deny, Bash sandbox) | Claude Code development settings for this repo only; they never governed the plugin's server, and the user's own Claude Code settings apply instead |

## Task 3: SBOM and licences (`plugin/runtime/node_modules`, 105 unique packages, full list `sbom.tsv`)

| Check | Result |
|---|---|
| Licences | MIT 97, ISC 8, BSD-3 2, BSD-2 1, MPL-2.0 1 (`@resvg/resvg-wasm`), **EPL-2.0 OR GPL-3.0-or-later 1 (`elkjs` 0.12.0)** |
| Install scripts | none of `preinstall/install/postinstall`; `prepare` in 5 packages (`content-type`, `eventsource`, `express-rate-limit`, `ip-address`, `path-to-regexp`), not run by `npm ci --ignore-scripts` nor for registry installs. No `.node` or `binding.gyp` |
| Network modules in server `dist` | none (2 grep hits are a comment and a name list) |
| In dependencies | `hono`, `express`, `router`, `@hono/node-server`, `express-rate-limit`, `eventsource`, `jose`: HTTP/SSE transports of the MCP SDK, never imported (dist imports only `sdk/server/mcp.js` and `sdk/server/stdio.js`). `fetch(` in `@resvg/resvg-wasm/index.js` and `@vscode/tree-sitter-wasm` only on the default-URL wasm init path (the code passes bytes). `fast-uri`, `@viz-js/viz`, `elkjs`: string hits, not network use |
| Dynamic check | `lsof` run: `npm run net:capture`: 20 calls over 18 of 18 tools, 0 failures, 148 samples, 0 non-loopback sockets. Guard test: `fetch('http://example.com')` -> `ENETBLOCKED` |
| Earlier audit | `audits/2026-11-07/security/REPORT.md` not re-read in full; no contradiction found |

## Findings

1. **medium: commit text reaches output by default.** `analyze_git` has `subjects: true`; the subject of a hostile commit (`SECRET_MARKER_123 subject <script> --> }`) is in the node label, JSON, .dot and .svg. It is escaped (SVG valid), but it is attacker-controlled free text delivered to the model (prompt injection channel) and contradicts "no file contents in labels" in spirit. Repro: `analyze_git` on `hostile/` with defaults; `grep -r SECRET_MARKER_123 out1`. `subjects:false` removes it; author names are also on by default (`authors:"name"`, bidi shown escaped). Suggest default `false`, or document it in the tool description.
2. **medium: licence needs a recorded decision.** `elkjs` is `EPL-2.0 OR GPL-3.0-or-later`; EPL-2.0 is weak copyleft (file-level) and outside the permissive list, and the plugin manifest says `UNLICENSED`. Check `docs/decisions.md` records choosing the EPL option and the notice obligation when shipping `runtime/`.
3. **low: hostile strings as labels.** Unresolved `$ref` targets (`http://evil.example/x.json#/Foo`, `file:///etc/hosts`) are shown verbatim as node labels and in SVG text. Not fetched, escaped, but is text from the file (URL privacy redaction exists; paths and non-http schemes are not redacted).
4. **low: homoglyphs.** Cyrillic `А` in a class name renders identical to Latin `A` (`type:src/unicode.ts#Аdmin...`); no mapping or flag. Zero-width joiner and bidi in identifiers are shown as visible `\u{...}`, which is good.
5. **low: a BPMN with any DTD yields an empty graph** (reported as `DTD_NOT_ALLOWED`, safe). Legit files with a harmless DOCTYPE will be lost; message is clear.
6. **low (note): `plugin/runtime/` is in `.gitignore`.** A plugin installed from a git checkout has no packed runtime and falls back to the repo (`server.mjs` checks and prints a fix). Fine for "installed from local path"; run `plugin:pack` before any copy.
7. **info: my probe gap.** `export_mermaid` er-diagram needs a native spec, not Graph IR, so that type was not run with breakers (class, flowchart, state were). `dns.promises.lookup` under the guard threw (blocked), not asserted further.

## What holds

- Zero secret leakage from files (literals, comments, env values, ignored and secret files, outside targets): 0 hits for `AKIAFAKE`, `PRIVATE KEY`, `OUTSIDE_CONTENT_777`; marker only via the documented git subject.
- Every skip and cut is counted (`secret`, `symlink`, `ignored`, `tooLarge`, `hostileName`, `maxDepth`, node/edge caps); remote refs and XXE are `unresolved`/parse errors, never followed.
- Path denial for symlinks, absolute outside paths and `..`; no output outside the out dir.
- SVG always valid XML with no raw script; Mermaid and DOT breakers neutralized; control and bidi characters never reach output.
- Output byte-identical across runs; all calls 0.01-2.6 s; no crash.
- Zero network: guard blocks, 0 non-loopback sockets across the 18-tool tour, no network code in server dist; HTTP libraries in node_modules are dead code for the stdio path.
