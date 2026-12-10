/* eslint-disable @typescript-eslint/no-explicit-any */
// The tool surface does not change: no tool gains an input, `theme` stays "light" | "dark", and the tool-definition
// cost is the same before and after this change and at most 9,400 tokens.
// Contract: docs/knowledge/spec/style-registry.md ("Choosing a style (unchanged surface)").
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import { repo } from '../helpers/styles.ts';

// `npm run tools:cost` on tag readable-code-graphs (the code before the style registry: it added the `detail` input
// to three tools, 8,835 on draw-block): 18 tools, 8,971 tokens. Shapes and ends then lengthened the render_graph
// description (node shape, role, tone; edge head, tail), deliberately: 8,982. Member rows then named the compartments
// and end labels there, deliberately: 8,988. The lifecycle kind then added one word to the render_diagram kind list,
// deliberately: 8,994. The canvas kind then added its name to the same list, deliberately: 8,998. The process kind then
// did the same, deliberately: 9,003.
const TOKENS_BEFORE = 9003;
const TOOLS_BEFORE = 18;
const TOKEN_CAP = 9400;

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
  const client = new Client({ name: 'style-tool-surface', version: '0.0.0' });
  await client.connect(transport);
  try {
    return (await client.listTools()).tools;
  } finally {
    await client.close();
  }
}

describe('tool definitions', () => {
  it('cost exactly what they cost before (no tool gained an input) and at most 9,400 tokens', async () => {
    const tools = await listTools();
    expect(tools).toHaveLength(TOOLS_BEFORE);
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
    expect(tokens).toBe(TOKENS_BEFORE);
  }, 60_000);

  it('no tool has a style input; every theme input is exactly "light" | "dark"', async () => {
    const tools = await listTools();
    let themes = 0;
    const walk = (schema: any, where: string) => {
      if (schema === null || typeof schema !== 'object') return;
      const props = schema.properties as Record<string, any> | undefined;
      if (props) {
        for (const [name, sub] of Object.entries(props)) {
          expect(name.toLowerCase(), `${where}.${name}`).not.toBe('style');
          expect(name, `${where}.${name}`).not.toBe('styleId');
          if (name === 'theme') {
            themes++;
            expect([...(sub.enum as string[])].sort(), `${where}.theme`).toEqual(['dark', 'light']);
          }
          walk(sub, `${where}.${name}`);
        }
      }
      for (const key of ['items', 'anyOf', 'oneOf', 'allOf'])
        for (const sub of Array.isArray(schema[key])
          ? schema[key]
          : schema[key]
            ? [schema[key]]
            : [])
          walk(sub, `${where}.${key}`);
    };
    for (const t of tools) walk(t.inputSchema, t.name);
    expect(themes, 'some tools take a theme').toBeGreaterThan(3);
  }, 60_000);
});
