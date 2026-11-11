/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec test list 1 and 20: the `detail` input of the three code analyzers, and the tool-definition budget.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  errorOf,
  openWorkspace,
  pictureOf,
  tinyFilesFor,
  type Workspace,
} from '../helpers/readable-fixtures.ts';

const TOOLS = ['analyze_imports', 'analyze_calls', 'analyze_types'] as const;
const OTHER_RENDER_TOOLS = [
  'render_graph',
  'transform_graph',
  'analyze_schema',
  'analyze_infra',
  'analyze_bpmn',
  'analyze_openapi',
  'analyze_git',
];

let ws: Workspace;
const roots = new Map<string, string>();
beforeAll(async () => {
  ws = await openWorkspace();
  for (const tool of TOOLS) roots.set(tool, ws.tree(`detail-${tool}`, tinyFilesFor(tool)));
});
afterAll(async () => ws.close());

describe('detail input (spec test 1)', () => {
  const bad: [string, unknown][] = [
    ['an unknown word', 'x'],
    ['an empty string', ''],
    ['the wrong case', 'Readable'],
    ['a number', 5],
    ['null', null],
    ['an object', { mode: 'full' }],
  ];
  describe.each(TOOLS)('%s', (tool) => {
    const root = () => roots.get(tool)!;
    it.each(bad)('%s is INVALID_INPUT at path detail', async (_name, value) => {
      const r = await ws.run(tool, { path: root(), render: true, detail: value });
      expect(r.isError).toBe(true);
      const e = errorOf(r);
      // the schema layer may report the bad value either as a structured error or as an MCP validation error text
      if (e) {
        expect(e.code).toBe('INVALID_INPUT');
        expect(e.path).toBe('detail');
      } else {
        expect(JSON.stringify(r)).toMatch(/Invalid|validation|-32602/i);
        expect(JSON.stringify(r)).toContain('detail');
      }
    });

    it('fails without rendering too: a bad value never passes silently', async () => {
      const r = await ws.run(tool, { path: root(), detail: 'x' });
      expect(r.isError).toBe(true);
    });

    it.each(['readable', 'full'])('%s is accepted', async (value) => {
      const r = await ws.run(tool, { path: root(), render: true, detail: value, preview: false });
      expect(r.isError, JSON.stringify(r.structuredContent?.error)).toBeFalsy();
      expect(r.structuredContent.render.status).toBe('rendered');
    });

    it('matters only when the call renders: same saved IR and no render block without render', async () => {
      const a = await ws.run(tool, { path: root(), detail: 'readable' });
      const b = await ws.run(tool, { path: root(), detail: 'full' });
      const c = await ws.run(tool, { path: root() });
      expect(a.isError).toBeFalsy();
      for (const r of [a, b, c]) expect(r.structuredContent.render).toBeUndefined();
      expect(pictureOf(a).irText).toBe(pictureOf(b).irText);
      expect(pictureOf(a).irText).toBe(pictureOf(c).irText);
    });
  });
});

describe('tool definition budget (spec test 20)', () => {
  it('detail is on the three code analyzers only, an enum with default readable', async () => {
    const tools = (await ws.server.client.listTools()).tools;
    for (const name of TOOLS) {
      const t = tools.find((x) => x.name === name)!;
      const d = (t.inputSchema as any).properties?.detail;
      expect(d, `${name} has detail`).toBeDefined();
      expect([...d.enum].sort()).toEqual(['full', 'readable']);
      expect(d.default).toBe('readable');
    }
    for (const name of OTHER_RENDER_TOOLS) {
      const t = tools.find((x) => x.name === name);
      expect(t, name).toBeDefined();
      expect((t!.inputSchema as any).properties?.detail, `${name} has no detail`).toBeUndefined();
    }
  });

  it('the whole tool surface stays within 9,400 tokens (measured as scripts/tool-cost.mjs does)', async () => {
    const tools = (await ws.server.client.listTools()).tools;
    expect(tools).toHaveLength(18);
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
    expect(tokens).toBeLessThanOrEqual(9400);
  });
});
