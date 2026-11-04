// Tool-surface hash and token cost (R9). Same token formula as scripts/tool-cost.mjs.
import { sha256 } from './lib.ts';

export interface Tool {
  name: string;
  description?: string;
  inputSchema?: unknown;
  annotations?: unknown;
}

function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .filter((k) => o[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canon(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

const view = (t: Tool) => ({
  name: t.name,
  description: t.description,
  inputSchema: t.inputSchema,
  annotations: t.annotations,
});

export function surfaceHash(tools: Tool[]): string {
  const sorted = [...tools].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return sha256(canon(sorted.map(view)));
}

export const surfaceTokens = (tools: Tool[]): number =>
  tools.reduce((s, t) => s + Math.round(JSON.stringify(view(t)).length / 4), 0);

/** tools/list from the built server (needs `npm run build`). */
export async function liveTools(root: string): Promise<Tool[]> {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const { join } = await import('node:path');
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(root, 'bin/diagram-mcp.mjs')],
    env,
    cwd: root,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'docs-preflight', version: '0.0.0' });
  await client.connect(transport);
  const { tools } = await client.listTools();
  await client.close();
  return tools as Tool[];
}
