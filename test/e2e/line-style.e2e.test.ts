/* eslint-disable @typescript-eslint/no-explicit-any */
// The line style through the real server: the same tools, a different drawing, a different file identity.
import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');

async function connect(style: 'classic' | 'line') {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  const out = join(realpathSync(mkdtempSync(join(tmpdir(), 'line-style-'))), 'out');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [launcher],
    env: {
      ...env,
      DIAGRAM_MCP_OUT_DIR: out,
      DIAGRAM_MCP_READ_ROOTS: repo,
      DIAGRAM_MCP_STYLE: style,
    },
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'line-style-test', version: '0.0.0' });
  await client.connect(transport);
  return client;
}

const graph = {
  version: 1,
  directed: true,
  nodes: [
    { id: 'a', label: 'Alpha', group: 'g' },
    { id: 'b', label: 'Beta', group: 'g' },
    { id: 'c', label: 'Gamma' },
  ],
  edges: [
    { source: 'a', target: 'b' },
    { source: 'b', target: 'c', label: 'uses' },
  ],
  groups: [{ id: 'g', label: 'Core' }],
  meta: {},
};
const files = (r: any) => r.structuredContent.files as { kind: string; path: string }[];
const svgOf = (r: any) => readFileSync(files(r).find((f) => f.kind === 'svg')!.path, 'utf8');

describe('line style over stdio', () => {
  it('changes the drawing and the file names, not the tools', async () => {
    const classic = await connect('classic');
    const line = await connect('line');
    try {
      expect(JSON.stringify((await line.listTools()).tools)).toBe(
        JSON.stringify((await classic.listTools()).tools),
      );
      const args = { graph, theme: 'dark', format: 'both' };
      const a = (await classic.callTool({ name: 'render_graph', arguments: args })) as any;
      const b = (await line.callTool({ name: 'render_graph', arguments: args })) as any;
      expect(a.isError).toBeFalsy();
      expect(b.isError).toBeFalsy();
      expect(svgOf(a)).toContain('#0f172a'); // the classic navy page
      const svg = svgOf(b);
      expect(svg).toContain('fill="#000000"'); // the line style's black page
      expect(svg).toContain('url(#tone-dots)'); // dotted group container
      expect(svg).toContain('ui-monospace'); // mono labels
      expect(svgOf(a)).not.toContain('url(#tone-'); // classic has no tone patterns
      expect(svg).not.toContain('#0f172a');
      const name = (r: any) => files(r)[0]!.path.split('/').pop();
      expect(name(a)).not.toBe(name(b)); // a style switch never reuses a file name
      expect(b.content.some((p: any) => p.type === 'image')).toBe(true); // the PNG preview still comes back
    } finally {
      await classic.close();
      await line.close();
    }
  });

  it('theme light and dark map to the two line variants for custom diagrams too', async () => {
    const line = await connect('line');
    try {
      const spec = { title: 't', strengths: ['a'], weaknesses: [], opportunities: [], threats: [] };
      const light = (await line.callTool({
        name: 'render_diagram',
        arguments: { kind: 'swot', spec, theme: 'light' },
      })) as any;
      const dark = (await line.callTool({
        name: 'render_diagram',
        arguments: { kind: 'swot', spec, theme: 'dark' },
      })) as any;
      expect(svgOf(light)).toContain('fill="#ffffff"');
      expect(svgOf(dark)).toContain('fill="#000000"');
      expect(svgOf(dark)).not.toContain('#0f172a');
    } finally {
      await line.close();
    }
  });
});
