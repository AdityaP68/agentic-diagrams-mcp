/* eslint-disable @typescript-eslint/no-explicit-any */
// Same input, same bytes (spec "Determinism"): SVG, PNG and file names are identical across separate server
// processes, in the light, dark and line themes. Nothing in the frame depends on time or locale.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { callTool, cp, edge, errorOf, ir, node, startServer } from '../helpers/draw.ts';

/** Every draw feature in one picture, plus some hostile text. */
function everything(): any {
  const g = ir(
    [
      node('a', {
        label: 'Alpha',
        kind: 'svc',
        draw: {
          subtitle: 'Gateway',
          description: 'Terminates TLS',
          badge: 'v2',
          emphasis: 'highlight',
        },
      }),
      node('b', { label: 'Beta', kind: 'db', draw: { emphasis: 'muted' } }),
      node('c', { label: 'Gamma', kind: 'svc', group: 'g' }),
      node('x', { label: 'Missing', unresolved: true, reason: 'r' }),
    ],
    [
      edge('a', 'b', { id: 'e1', kind: 'call', draw: { style: 'dashed', step: 1 } }),
      edge('b', 'c', { kind: 'import', draw: { style: 'dotted', step: 2, emphasis: 'highlight' } }),
      edge('a', 'c', { draw: { style: 'thick' } }),
      edge('c', 'x', { unresolved: true, reason: 'r', draw: { style: 'dashed' } }),
    ],
    {
      groups: [{ id: 'g', label: 'Group' }],
      draw: {
        title: 'Everything at once',
        takeaway: `One picture, every field ${cp(0x202e)}<b>&]]>`,
        notes: [{ text: 'whole' }, { text: 'node', on: 'a' }, { text: 'edge', edge: 'e1' }],
      },
    },
  );
  return g;
}

async function once(env: Record<string, string>, theme: 'light' | 'dark') {
  const s = await startServer(env);
  try {
    const r = await callTool(s, 'render_graph', {
      graph: everything(),
      theme,
      format: 'both',
      engine: 'auto',
      preview: false,
    });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    return r.structuredContent.files
      .map((f: any) => `${f.path.split('/').pop()}:${readFileSync(f.path).toString('base64')}`)
      .sort()
      .join('|');
  } finally {
    await s.close();
  }
}

describe('draw output is deterministic across processes', () => {
  it.each([
    ['light', {}, 'light'],
    ['dark', {}, 'dark'],
    ['line-light', { DIAGRAM_MCP_STYLE: 'line' }, 'light'],
  ] as const)(
    '%s: SVG, PNG and file names are byte-identical',
    async (_n, env, theme) => {
      const a = await once({ ...env }, theme);
      const b = await once({ ...env }, theme);
      expect(a.length).toBeGreaterThan(1000);
      expect(a).toBe(b);
      // an SVG, a PNG and the source are all part of what was compared
      expect(a.split('|')).toHaveLength(3);
    },
    180_000,
  );

  it('does not depend on the locale or the time zone of the process', async () => {
    const a = await once({ LANG: 'C', LC_ALL: 'C', TZ: 'UTC' }, 'light');
    const b = await once(
      { LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8', TZ: 'Asia/Kolkata' },
      'light',
    );
    expect(a).toBe(b);
  }, 180_000);
});
