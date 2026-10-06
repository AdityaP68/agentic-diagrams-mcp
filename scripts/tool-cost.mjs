#!/usr/bin/env node
// Measures what the tool surface costs a model's context: the size of each tool's name, description and input
// schema as returned by tools/list (what clients put in the prompt), as characters and as rough tokens
// (4 characters per token). Run: npm run tools:cost
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const env = {};
for (const [k, v] of Object.entries(process.env))
  if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(root, 'bin/diagram-mcp.mjs')],
  env,
  cwd: root,
  stderr: 'pipe',
});
const client = new Client({ name: 'tool-cost', version: '0.0.0' });
await client.connect(transport);
const { tools } = await client.listTools();
await client.close();

const rows = tools.map((t) => {
  const description = (t.description ?? '').length;
  const schema = JSON.stringify(t.inputSchema).length;
  const total = JSON.stringify({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: t.annotations,
  }).length;
  const props = Object.keys(t.inputSchema?.properties ?? {}).length;
  return { name: t.name, description, schema, props, total, tokens: Math.round(total / 4) };
});
rows.sort((a, b) => b.total - a.total);
const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
const pad = (s, n) => String(s).padEnd(n);
process.stdout.write(
  `${pad('tool', 26)}${pad('desc', 8)}${pad('schema', 8)}${pad('params', 8)}${pad('chars', 8)}~tokens\n`,
);
for (const r of rows)
  process.stdout.write(
    `${pad(r.name, 26)}${pad(r.description, 8)}${pad(r.schema, 8)}${pad(r.props, 8)}${pad(r.total, 8)}${r.tokens}\n`,
  );
process.stdout.write(
  `${pad(`${rows.length} tools`, 26)}${pad(sum('description'), 8)}${pad(sum('schema'), 8)}${pad(sum('props'), 8)}${pad(sum('total'), 8)}${sum('tokens')}\n`,
);
