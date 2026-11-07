// Audit F7: live catalog and version metadata must describe what exists, not what was once planned.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG, NOT_SUPPORTED } from '../../src/catalog.ts';
import { RENDER_LIMITS } from '../../src/render/index.ts';
import { SERVER_VERSION } from '../../src/server.ts';

const read = (p: string) => JSON.parse(readFileSync(join(__dirname, '..', '..', p), 'utf8'));

describe('catalog metadata', () => {
  it('no row names a Vega-Lite engine: no such engine ships', () => {
    const bad = CATALOG.filter((c) => (c.engines as string[]).includes('V')).map((c) => c.id);
    expect(bad).toEqual([]);
  });

  it('every row names at least one engine', () => {
    expect(CATALOG.filter((c) => c.engines.length === 0).map((c) => c.id)).toEqual([]);
  });

  it('the size statement carries the real per-engine caps', () => {
    const line = NOT_SUPPORTED.find((s) => /nodes/.test(s)) ?? '';
    for (const n of [
      RENDER_LIMITS.graphviz.nodes,
      RENDER_LIMITS.graphviz.edges,
      RENDER_LIMITS.elk.nodes,
      RENDER_LIMITS.elk.edges,
    ])
      expect(line).toContain(n.toLocaleString('en-US'));
    expect(line).not.toMatch(/~2,000 nodes/);
  });
});

describe('version metadata', () => {
  it('server, package and plugin manifest report the same version', () => {
    expect(read('package.json').version).toBe(SERVER_VERSION);
    expect(read('plugin/.claude-plugin/plugin.json').version).toBe(SERVER_VERSION);
  });
});
