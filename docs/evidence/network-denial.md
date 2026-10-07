# Network denial: what is proven and how

1. **In-process guard** (scripts/no-network.cjs): installed by bin/diagram-mcp.mjs before any dependency loads, and by every worker; makes net, tls, dgram, dns, http(s), fetch, WebSocket and EventSource fail with ENETBLOCKED. Tests: test/harness/no-network.test.ts (including loopback, dns Resolver, unix sockets handled).
2. **OS level, macOS**: the e2e suites run the real server under `sandbox-exec -p "(version 1)(allow default)(deny network*)"` (test/e2e/server.e2e.test.ts, m4, m7b, plugin). Linux: the same under `unshare -n` (test is skipped on macOS; run `npm run net:linux` on Linux, see docs/evidence/exit-criteria.md).
3. **Empirical capture**: `npm run net:capture` drives every tool while sampling the server process for open internet sockets (lsof) and fails on any.
4. **Module-load trace** (this file, generated): every module resolved in the server process and its workers while a tour calls ALL tools (scripts/tool-tour.mjs; the generator fails if a listed tool is not driven or a call fails). Not covered: anything loaded after the server closes, and native bindings reached without a module specifier.

Banned modules loaded by anything other than the guard: **none** (checked: http, https, http2, net, tls, dns, dgram, express, hono, @hono/node-server, cors, eventsource, jose, express-rate-limit, raw-body, pkce-challenge).

The guard itself (scripts/no-network.cjs) requires dgram, dns, http, http2, https, net, tls in the main thread and in every worker, in order to replace their entry points; that is why they are excluded above.

Packages loaded (33): @modelcontextprotocol/sdk, @nodable/entities, @resvg/resvg-wasm, @viz-js/viz, @vscode/tree-sitter-wasm, ajv, ajv-formats, anynum, async_hooks, buffer, child_process, crypto, elkjs, fast-deep-equal, fast-uri, fast-xml-builder, fast-xml-parser, fs, ignore, is-unsafe, json-schema-traverse, module, os, path, path-expression-matcher, process, strnum, url, worker_threads, xml-naming, yaml, zod, zod-to-json-schema.

The MCP SDK ships HTTP, SSE and auth transports (express, hono, eventsource, jose, ...) as dependencies; they are present on disk and in the SBOM but never loaded on the stdio path, which the trace above and the test in test/e2e/server.e2e.test.ts verify.
