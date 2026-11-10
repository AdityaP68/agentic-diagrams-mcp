// Entry point: stdio MCP server. stdout is the protocol channel; log only to stderr.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config.ts';
import { DiagramError } from './errors.ts';
import { createServer } from './server.ts';

async function main() {
  let config;
  try {
    config = loadConfig();
  } catch (e) {
    const msg = e instanceof DiagramError ? `${e.code}: ${e.message}` : String(e);
    process.stderr.write(`[diagram-mcp] configuration error: ${msg}\n`);
    process.exit(2);
  }
  for (const w of config.warnings ?? []) process.stderr.write(`[diagram-mcp] warning: ${w}\n`);
  await createServer(config).connect(new StdioServerTransport());
  process.stderr.write('[diagram-mcp] ready (stdio)\n');
}

main().catch((e) => {
  process.stderr.write(`[diagram-mcp] fatal: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
