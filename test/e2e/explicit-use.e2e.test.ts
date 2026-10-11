/* eslint-disable @typescript-eslint/no-explicit-any */
// Retries seen by the server itself: a failed call leaves one line, an aliased edge list renders and is recorded as a
// correction, a call the SDK rejects (wrong enum) is recorded too, and the tool results the agent sees are unchanged.
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');

async function connect(layout: 'daily' | 'flat') {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  const out = join(realpathSync(mkdtempSync(join(tmpdir(), 'explicit-use-'))), 'out');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [launcher],
    env: {
      ...env,
      DIAGRAM_MCP_OUT_DIR: out,
      DIAGRAM_MCP_READ_ROOTS: repo,
      DIAGRAM_MCP_OUT_LAYOUT: layout,
    },
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'explicit-use-test', version: '0.0.0' });
  await client.connect(transport);
  return { client, out };
}

const nodes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
const graph = (edges: unknown[]) => ({ version: 1, nodes, edges, groups: [], meta: {} });
const lines = (file: string) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as any);
const dayDir = (out: string) => join(out, readdirSync(out)[0]!);

describe('failures and corrections through the real server', () => {
  it('renders a from/to graph, and says so in the record (not in the result)', async () => {
    const { client, out } = await connect('daily');
    try {
      const r = (await client.callTool({
        name: 'render_graph',
        arguments: {
          graph: graph([
            { from: 'a', to: 'b' },
            { source: 'b', target: 'c' },
          ]),
          format: 'svg',
        },
      })) as any;
      expect(r.isError).toBeFalsy();
      expect(JSON.stringify(r)).not.toMatch(/fixup|from-to|alias/i);
      const rec = lines(join(dayDir(out), 'index.jsonl'));
      expect(rec).toHaveLength(1);
      expect(rec[0].fixups).toEqual(['edge-from-to']);
      expect(existsSync(join(dayDir(out), 'failures.jsonl'))).toBe(false);
    } finally {
      await client.close();
    }
  });

  it('a graph the schema rejects leaves one failure line with a counted pattern and no labels', async () => {
    const { client, out } = await connect('daily');
    try {
      const secret = 'SECRET-LABEL-4711';
      const r = (await client.callTool({
        name: 'render_graph',
        arguments: { graph: graph([{ from: 'a', to: secret }]) },
      })) as any;
      expect(r.isError).toBe(true);
      const rec = lines(join(dayDir(out), 'failures.jsonl'));
      expect(rec).toHaveLength(1);
      expect(rec[0]).toMatchObject({
        v: 1,
        tool: 'render_graph',
        error: 'INVALID_INPUT',
        fixups: ['edge-from-to'],
      });
      expect(rec[0].issues.length).toBeGreaterThan(0);
      expect(JSON.stringify(rec[0])).not.toContain(secret);
      expect(existsSync(join(dayDir(out), 'index.jsonl'))).toBe(false);
    } finally {
      await client.close();
    }
  });

  it('records a call the SDK rejects before the handler (wrong enum) as INVALID_PARAMS', async () => {
    const { client, out } = await connect('daily');
    try {
      const r = (await client
        .callTool({
          name: 'render_graph',
          arguments: { graph: graph([]), theme: 'purple' },
        })
        .catch((e) => ({ isError: true, thrown: String(e) }))) as any;
      expect(r.isError).toBe(true);
      const rec = lines(join(dayDir(out), 'failures.jsonl'));
      expect(rec).toHaveLength(1);
      expect(rec[0]).toMatchObject({ tool: 'render_graph', error: 'INVALID_PARAMS' });
    } finally {
      await client.close();
    }
  });

  it('a sequence diagram that names an unknown participant leaves no participant names in the record', async () => {
    const { client, out } = await connect('daily');
    try {
      const r = (await client.callTool({
        name: 'render_diagram',
        arguments: {
          kind: 'sequence',
          spec: {
            title: 't',
            participants: [{ id: 'AcmeBank' }, { id: 'ProjectFalcon' }],
            messages: [{ from: 'AcmeBank', to: 'Nobody', text: 'hi' }],
          },
        },
      })) as any;
      expect(r.isError).toBe(true);
      const text = readFileSync(join(dayDir(out), 'failures.jsonl'), 'utf8');
      expect(text).not.toMatch(/AcmeBank|ProjectFalcon|Nobody/);
      expect(lines(join(dayDir(out), 'failures.jsonl'))[0].issues).toEqual([
        'spec.messages[].to: invalid',
      ]);
    } finally {
      await client.close();
    }
  });

  it('a failure inside a handler is recorded once, not twice', async () => {
    const { client, out } = await connect('daily');
    try {
      await client.callTool({
        name: 'render_diagram',
        arguments: { kind: 'swot', spec: { title: 5 } },
      });
      expect(lines(join(dayDir(out), 'failures.jsonl'))).toHaveLength(1);
    } finally {
      await client.close();
    }
  });

  it('keeps nothing in the flat layout, and a call that succeeds without files leaves no folder', async () => {
    const { client, out } = await connect('flat');
    try {
      await client.callTool({
        name: 'render_graph',
        arguments: { graph: graph([{ from: 'a', to: 'zzz' }]) },
      });
      expect((existsSync(out) ? readdirSync(out) : []).filter((n) => n.endsWith('.jsonl'))).toEqual(
        [],
      );
    } finally {
      await client.close();
    }
    const d = await connect('daily');
    try {
      await d.client.callTool({ name: 'diagram_catalog', arguments: {} });
      expect(existsSync(d.out) ? readdirSync(d.out) : []).toEqual([]);
    } finally {
      await d.client.close();
    }
  });
});
