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
