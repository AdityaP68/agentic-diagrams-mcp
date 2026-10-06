#!/usr/bin/env node
// Plugin launcher: finds the diagram-mcp checkout and starts its stdio server. The server code lives in the
// repository (bin/diagram-mcp.mjs installs the zero-network guard before anything else loads), so this file only
// locates it. Set DIAGRAM_MCP_HOME to the repository root when the plugin directory was copied elsewhere.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// 1. DIAGRAM_MCP_HOME, 2. the runtime packed next to this file (npm run plugin:pack; survives Claude Code copying the
// plugin into its cache), 3. the repository this plugin directory sits in.
const packed = join(here, 'runtime');
const override = process.env.DIAGRAM_MCP_HOME;
if (override && !isAbsolute(override)) {
  process.stderr.write('[diagram-mcp plugin] DIAGRAM_MCP_HOME must be an absolute path\n');
  process.exit(2);
}
const home = resolve(override || (existsSync(join(packed, 'bin')) ? packed : join(here, '..')));
const isOurs = (dir) => {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name === 'diagram-mcp';
  } catch {
    return false;
  }
};
const bin = join(home, 'bin', 'diagram-mcp.mjs');
const built = join(home, 'dist', 'index.js');
const modules = join(home, 'node_modules');

const problem = !existsSync(bin)
  ? `no server found at ${bin}; set DIAGRAM_MCP_HOME to the diagram-mcp repository`
  : !isOurs(home)
    ? `${home} is not a diagram-mcp checkout (package.json name must be diagram-mcp)`
    : !existsSync(modules)
      ? `dependencies are not installed in ${home}; run: npm ci --ignore-scripts`
      : !existsSync(built)
        ? `the server is not built in ${home}; run: npm run build`
        : undefined;

if (problem) {
  process.stderr.write(`[diagram-mcp plugin] ${problem}\n`);
  process.exit(2);
}
await import(pathToFileURL(bin).href);
