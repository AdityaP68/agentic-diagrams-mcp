# Network denial: what is proven and how

1. **In-process guard** (scripts/no-network.cjs): installed by bin/diagram-mcp.mjs before any dependency loads, and by every worker; makes net, tls, dgram, dns, http(s), fetch, WebSocket and EventSource fail with ENETBLOCKED. Tests: test/harness/no-network.test.ts (including loopback, dns Resolver, unix sockets handled).
2. **OS level, macOS**: the e2e suites run the real server under `sandbox-exec -p "(version 1)(allow default)(deny network*)"` (test/e2e/server.e2e.test.ts, m4, m7b, plugin). Linux: the same under `unshare -n` (test is skipped on macOS; run `npm run net:linux` on Linux, see docs/evidence/exit-criteria.md).
3. **Empirical capture**: `npm run net:capture` drives every tool while sampling the server process for open internet sockets (lsof) and fails on any.
4. **Module-load trace** (this file, generated): the packages and builtins loaded after starting the server and calling the main tool families.

Banned modules loaded on the stdio path: **none** (checked: http, https, http2, net, tls, dns, dgram, express, hono, @hono/node-server, cors, eventsource, jose, express-rate-limit, raw-body, pkce-challenge).

Packages loaded (22): @modelcontextprotocol/sdk, @resvg/resvg-wasm, @viz-js/viz, @vscode/tree-sitter-wasm, ajv, ajv-formats, child_process, crypto, elkjs, fast-deep-equal, fast-uri, fs, ignore, json-schema-traverse, module, os, path, process, url, worker_threads, zod, zod-to-json-schema.

The MCP SDK ships HTTP, SSE and auth transports (express, hono, eventsource, jose, ...) as dependencies; they are present on disk and in the SBOM but never loaded on the stdio path, which the trace above and the test in test/e2e/server.e2e.test.ts verify.
