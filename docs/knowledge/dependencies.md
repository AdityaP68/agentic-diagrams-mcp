# Dependencies (vetted)

Process: `node scripts/vet-deps.mjs --out <report.md> <pkg@ver> ...` installs into a temp dir with `--ignore-scripts`, then reports licenses, install scripts and network-API references. Installs into the repo go through the owner (hooks block `npm install`).

## Runtime

| Package                   | Version | License                     | Verdict                           | Notes                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------- | ------- | --------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| @modelcontextprotocol/sdk | 1.31.0  | MIT                         | GO (owner chose the official SDK) | Pulls 85 transitive packages including express, hono, @hono/node-server, cors, eventsource, jose. These implement HTTP/SSE/auth transports and are never loaded on the stdio path. Enforced by a test (module-load trace) and by the in-process guard plus the macOS sandbox-exec run. They still appear in the static grep; listed here for the evidence pack. |
| zod                       | 4.6.5   | MIT                         | GO                                | Native `z.toJSONSchema`, so `zod-to-json-schema` is not added.                                                                                                                                                                                                                                                                                                  |
| @viz-js/viz               | 3.31.0  | MIT                         | GO                                | Graphviz compiled to WASM (embedded). `fetch(` appears only in URL-loader paths we do not use.                                                                                                                                                                                                                                                                  |
| elkjs                     | 0.12.0  | EPL-2.0 OR GPL-3.0-or-later | GO (owner accepted EPL-2.0)       | Unmodified library; layered layout for grouped graphs.                                                                                                                                                                                                                                                                                                          |
| @resvg/resvg-wasm         | 2.6.2   | MPL-2.0                     | GO (owner accepted MPL-2.0)       | Unmodified; SVG to PNG. `fetch(` only in the URL init path we do not use (we pass bytes).                                                                                                                                                                                                                                                                       |

Vetting result (2026-10-02): 94 packages total (84 MIT, 7 ISC, 2 BSD-3-Clause, 1 BSD-2-Clause), no install scripts. Network-API references found only in: @hono/node-server, @modelcontextprotocol/sdk (sse/websocket clients), cross-spawn (child_process), eventsource, express, express-rate-limit, fast-uri (test file), hono, router.

Vetting reports: `docs/knowledge/vet-m2-report.md` (4 packages, no transitive deps, no install scripts), `docs/knowledge/vet-fast-check.md`.

Bundled asset (not an npm dependency): `assets/fonts/DejaVuSans.ttf` v2.37 with `LICENSE-DejaVu.txt` (DejaVu/Bitstream Vera license, permissive), used for text measurement and PNG output.

## Development (exact-pinned)

typescript 6.0.3, vitest 5.0.3, eslint 10.11.0, @eslint/js 10.0.1, typescript-eslint 8.71.0, prettier 3.9.9, tsx 4.23.15, @types/node 26.6.4, fast-check 4.10.2 (MIT, one dependency: pure-rand). Install-script packages: `esbuild`, `fsevents` (dev-only, scripts disabled by `.npmrc`).
