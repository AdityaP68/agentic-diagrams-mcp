// MCP server (stdio). Tools live in src/tools; handlers never throw: all failures are structured results.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Config } from './config.ts';
import { createContext } from './tools/context.ts';
import { registerAll } from './tools/index.ts';

export const SERVER_NAME = 'diagram-mcp';
export const SERVER_VERSION = '0.1.0';

export function createServer(config: Config): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  registerAll(createContext(server, config));
  return server;
}
