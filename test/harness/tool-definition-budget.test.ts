// Gate on what the tool surface costs a model's context. Measured exactly as scripts/tool-cost.mjs does:
// per tool, JSON of name, description, inputSchema and annotations; characters / 4, rounded per tool, summed.
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '../..');

// Raise only by owner decision O9 (docs/plans/phase6-design-review.md); never to make a build pass.
const TOKEN_CAP = 9400;
// A floor so a broken measurement (empty schemas, wrong fields) shows up instead of passing silently.
const TOKEN_FLOOR = 7000;
const TOOL_COUNT = 18;

async function listTools() {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(repo, 'bin/diagram-mcp.mjs')],
    env,
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'tool-budget', version: '0.0.0' });
  await client.connect(transport);
  try {
    return (await client.listTools()).tools;
  } finally {
    await client.close();
  }
}

describe('tool definition budget', () => {
  it('exposes the expected tools within the token budget', async () => {
    const tools = await listTools();
    const names = tools.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toHaveLength(TOOL_COUNT);

    const tokens = tools.reduce(
      (sum, t) =>
        sum +
        Math.round(
          JSON.stringify({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
            annotations: t.annotations,
          }).length / 4,
        ),
      0,
    );
    expect(tokens).toBeLessThanOrEqual(TOKEN_CAP);
    expect(tokens).toBeGreaterThanOrEqual(TOKEN_FLOOR);
  }, 60_000);
});
