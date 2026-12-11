# Static scan for network and process APIs

Pattern scan (not a proof) of JavaScript in the production dependency tree and in our own sources. A match means the code mentions the API; whether it is loaded at runtime is shown by the module-load trace in network-denial.md. Our runtime guard (scripts/no-network.cjs) blocks net, tls, dgram, dns, http(s), fetch, WebSocket and EventSource at the process level before any dependency loads.

## Our sources (src/, bin/)

- **child_process**: 1 file(s); first: `src/gitlog/exec.ts`

- **worker_threads**: 7 file(s); first: `src/m7a/pool.ts`, `src/m7a/worker.ts`, `src/parse/pool.ts`

## Production packages (110 scanned)

- **child_process in cross-spawn**: 1 file(s); first: `node_modules/cross-spawn/index.js`

- **fetch/XHR/WebSocket in @modelcontextprotocol/sdk**: 9 file(s); first: `node_modules/@modelcontextprotocol/sdk/dist/cjs/client/websocket.js`, `node_modules/@modelcontextprotocol/sdk/dist/cjs/examples/server/elicitationUrlExample.js`, `node_modules/@modelcontextprotocol/sdk/dist/cjs/examples/server/simpleStreamableHttp.js`

- **fetch/XHR/WebSocket in @resvg/resvg-wasm**: 3 file(s); first: `node_modules/@resvg/resvg-wasm/index.js`, `node_modules/@resvg/resvg-wasm/index.min.js`, `node_modules/@resvg/resvg-wasm/index.mjs`

- **fetch/XHR/WebSocket in @viz-js/viz**: 4 file(s); first: `node_modules/@viz-js/viz/dist/viz-global.js`, `node_modules/@viz-js/viz/dist/viz.cjs`, `node_modules/@viz-js/viz/dist/viz.js`

- **fetch/XHR/WebSocket in @vscode/tree-sitter-wasm**: 1 file(s); first: `node_modules/@vscode/tree-sitter-wasm/wasm/tree-sitter.js`

- **fetch/XHR/WebSocket in eventsource**: 2 file(s); first: `node_modules/eventsource/dist/index.cjs`, `node_modules/eventsource/dist/index.js`

- **fetch/XHR/WebSocket in hono**: 6 file(s); first: `node_modules/hono/dist/cjs/client/client.js`, `node_modules/hono/dist/cjs/request.js`, `node_modules/hono/dist/cjs/utils/jwt/jwt.js`

- **http/https/http2 in @hono/node-server**: 2 file(s); first: `node_modules/@hono/node-server/dist/index.cjs`, `node_modules/@hono/node-server/dist/index.mjs`

- **http/https/http2 in @modelcontextprotocol/sdk**: 4 file(s); first: `node_modules/@modelcontextprotocol/sdk/dist/cjs/examples/client/elicitationUrlExample.js`, `node_modules/@modelcontextprotocol/sdk/dist/cjs/examples/client/simpleOAuthClient.js`, `node_modules/@modelcontextprotocol/sdk/dist/esm/examples/client/elicitationUrlExample.js`

- **http/https/http2 in express**: 4 file(s); first: `node_modules/express/lib/application.js`, `node_modules/express/lib/request.js`, `node_modules/express/lib/response.js`

- **http/https/http2 in router**: 2 file(s); first: `node_modules/router/index.js`, `node_modules/router/lib/route.js`

- **net/tls/dgram/dns in @modelcontextprotocol/sdk**: 2 file(s); first: `node_modules/@modelcontextprotocol/sdk/dist/cjs/server/sse.js`, `node_modules/@modelcontextprotocol/sdk/dist/esm/server/sse.js`

- **net/tls/dgram/dns in express**: 1 file(s); first: `node_modules/express/lib/request.js`

- **net/tls/dgram/dns in express-rate-limit**: 2 file(s); first: `node_modules/express-rate-limit/dist/index.cjs`, `node_modules/express-rate-limit/dist/index.mjs`

Files over 3 MB are not scanned: `node_modules/elkjs/lib/elk-worker.js`.
