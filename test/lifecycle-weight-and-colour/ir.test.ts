/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 4 (W11, W13 for Mermaid) and the W15 and W19 rows of the test table: the Graph IR field
// `edges[i].draw.tone` (optional, `warn` or `bad`). Strict in zod and in the exported JSON Schema, refused through
// render_graph at the exact path, counts as draw mode, joins the content hash only when present, and is ignored by
// export_mermaid.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pathToString } from '../../src/errors.ts';
import { inDrawMode, inShapeMode } from '../../src/ir/draw.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { contentHash } from '../../src/render/index.ts';
import {
  callTool,
  edge,
  errorOf,
  ir,
  node,
  req,
  startServer,
  type Server,
} from '../helpers/draw.ts';
import { repo } from './support.ts';

let s: Server;
beforeAll(async () => {
  s = await startServer();
}, 60_000);
afterAll(async () => s?.close());

/** a -> b -> c; `draw` goes on the second edge (index 1), the first edge is plain. */
const three = (draw?: unknown, extra: Record<string, unknown> = {}): any =>
  ir(
    [node('a', { kind: 'state' }), node('b', { kind: 'state' }), node('c', { kind: 'state' })],
    [edge('a', 'b'), edge('b', 'c', draw === undefined ? {} : { draw })],
    extra,
  );
const issuePaths = (g: unknown): string[] => {
  const r = GraphSchema.safeParse(g);
  return r.success ? [] : r.error.issues.map((i) => pathToString(i.path));
};

describe('W11: zod, draw.tone is warn or bad', () => {
  it('accepts warn and bad, alone and with the other edge draw fields in any combination', () => {
    for (const tone of ['warn', 'bad']) {
      const g = GraphSchema.parse(three({ tone }));
      expect((g.edges[1] as any).draw.tone).toBe(tone);
      const all = GraphSchema.parse(
        three({ style: 'dashed', tone, head: 'open', tail: 'circle', step: 2, emphasis: 'muted' }),
      );
      expect((all.edges[1] as any).draw.tone).toBe(tone);
      GraphSchema.parse(three({ style: 'thick', spine: true, tone }));
    }
  });

  it('refuses good, neutral, the five levels, other strings and non-strings at edges[1].draw.tone', () => {
    const bad: unknown[] = [
      'good',
      'neutral',
      'level-0',
      'level-1',
      'level-2',
      'level-3',
      'level-4',
      'WARN',
      'Bad',
      'warning',
      'warn ',
      '',
      1,
      0,
      true,
      false,
      null,
      {},
      ['warn'],
    ];
    for (const v of bad)
      expect(issuePaths(three({ tone: v })), JSON.stringify(v)).toContain('edges[1].draw.tone');
  });

  it('node draw tone keeps the whole vocabulary; tone on a graph draw is still an unknown key', () => {
    for (const tone of ['good', 'warn', 'bad', 'neutral', 'level-0', 'level-4'])
      GraphSchema.parse(
        ir([node('a', { draw: { tone } }), node('b')], [edge('a', 'b')], { draw: { title: 'T' } }),
      );
    const g = ir([node('a'), node('b')], [edge('a', 'b')], { draw: { title: 'T', tone: 'warn' } });
    expect(GraphSchema.safeParse(g).success).toBe(false);
  });

  it('counts toward draw mode like any edge draw field, and is not shape mode by itself', () => {
    const parsed = GraphSchema.parse(three({ tone: 'warn' }));
    expect(inDrawMode(parsed)).toBe(true);
    expect(inShapeMode(parsed)).toBe(false);
    expect(inDrawMode(GraphSchema.parse(three()))).toBe(false);
  });
});

describe('W11: the exported JSON Schema', () => {
  const schema = JSON.parse(readFileSync(join(repo, 'schema/graph-ir.schema.json'), 'utf8'));
  it('edge draw lists tone as the enum warn, bad; the object stays strict and spine is still there', () => {
    const d = schema.properties.edges.items.properties.draw;
    expect(d.additionalProperties).toBe(false);
    expect(d.properties.tone).toBeDefined();
    expect(d.properties.tone.enum).toEqual(['warn', 'bad']);
    expect(d.properties.spine).toBeDefined();
    expect(d.required ?? []).not.toContain('tone');
  });
  it('the node draw tone enum is not narrowed', () => {
    const d = schema.properties.nodes.items.properties.draw;
    expect(d.properties.tone.enum).toEqual(
      expect.arrayContaining(['good', 'warn', 'bad', 'neutral', 'level-0', 'level-4']),
    );
  });
});

describe('W15: render_graph and validate_diagram', () => {
  it('refuse a bad tone with INVALID_INPUT at a path ending edges[1].draw.tone, nothing drawn', async () => {
    for (const tone of ['good', 'level-1', 'neutral', 1, null]) {
      const r = await callTool(s, 'render_graph', {
        graph: three({ tone }),
        engine: 'elk',
        preview: false,
      });
      expect(r.isError, JSON.stringify(tone)).toBe(true);
      expect(errorOf(r).code).toBe('INVALID_INPUT');
      expect(errorOf(r).path, JSON.stringify(tone)).toMatch(/edges\[1\]\.draw\.tone$/);
      expect(r.structuredContent.files).toBeUndefined();
    }
  }, 120_000);

  it('validate_diagram kind graph refuses the same values and accepts warn and bad', async () => {
    const bad = await callTool(s, 'validate_diagram', {
      kind: 'graph',
      source: three({ tone: 'good' }),
    });
    expect(bad.isError).toBe(true);
    expect(errorOf(bad).path).toMatch(/edges\[1\]\.draw\.tone$/);
    for (const tone of ['warn', 'bad']) {
      const ok = await callTool(s, 'validate_diagram', { kind: 'graph', source: three({ tone }) });
      expect(ok.isError, JSON.stringify(ok.structuredContent).slice(0, 300)).toBeFalsy();
      expect(ok.structuredContent.valid).toBe(true);
    }
  });

  it('render_graph accepts warn and bad and returns the usual result shape', async () => {
    const keys = async (graph: unknown): Promise<string[]> => {
      const r = await callTool(
        s,
        'render_graph',
        { graph, engine: 'elk', preview: false },
        120_000,
      );
      expect(r.isError, JSON.stringify(r.structuredContent).slice(0, 300)).toBeFalsy();
      return Object.keys(r.structuredContent).sort();
    };
    const plain = await keys(three());
    expect(await keys(three({ tone: 'warn' }))).toEqual(plain);
    expect(await keys(three({ tone: 'bad' }))).toEqual(plain);
  }, 240_000);
});

describe('W13: export_mermaid ignores the tone', () => {
  it('the same Mermaid text and warnings with and without tone (the draw notice is the existing one)', async () => {
    const m = (graph: any) => callTool(s, 'export_mermaid', { type: 'state-machine', spec: graph });
    const a = await m(three({ style: 'dashed', tone: 'bad' }));
    const b = await m(three({ style: 'dashed' }));
    expect(a.isError, JSON.stringify(errorOf(a))).toBeFalsy();
    expect(b.isError, JSON.stringify(errorOf(b))).toBeFalsy();
    expect(readFileSync(a.structuredContent.path, 'utf8')).toBe(
      readFileSync(b.structuredContent.path, 'utf8'),
    );
    expect(a.structuredContent.warnings).toEqual(b.structuredContent.warnings);
    const c = await m(three({ tone: 'warn' }));
    const d = await m(three({}));
    expect(c.isError, JSON.stringify(errorOf(c))).toBeFalsy();
    expect(readFileSync(c.structuredContent.path, 'utf8')).toBe(
      readFileSync(d.structuredContent.path, 'utf8'),
    );
  }, 60_000);
});

describe('W11 and W19: content hash', () => {
  const hash = (raw: unknown, engine: 'elk' | 'graphviz' = 'elk') =>
    contentHash(GraphSchema.parse(raw), engine, req({ engine }));
  /** a -> b dashed, b -> c with the given draw: the graph the pinned hashes below were taken from. */
  const pinned = (draw?: unknown) =>
    ir(
      [node('a', { label: 'A' }), node('b', { label: 'B' }), node('c', { label: 'C' })],
      [
        edge('a', 'b', { id: 'e1', draw: { style: 'dashed' } }),
        edge('b', 'c', { id: 'e2', ...(draw === undefined ? {} : { draw }) }),
      ],
    );

  // GUESS(G11): the pinned hashes were measured at the base tag with this exact graph through contentHash(graph, engine, req)
  it('graphs without an edge tone keep their hashes (pinned at the base tag, both engines)', () => {
    expect(hash(pinned())).toBe('820af23aeaea');
    expect(hash(pinned({ style: 'dashed' }))).toBe('78ad36a91c1b');
    expect(hash(pinned(), 'graphviz')).toBe('8b852ee89b7f');
    expect(hash(pinned({ style: 'dashed' }), 'graphviz')).toBe('494c2657acef');
  });

  it('none, warn and bad are three different hashes, in both engines, with and without other fields', () => {
    for (const engine of ['elk', 'graphviz'] as const) {
      const none = hash(pinned(), engine);
      const warn = hash(pinned({ tone: 'warn' }), engine);
      const bad = hash(pinned({ tone: 'bad' }), engine);
      expect(new Set([none, warn, bad]).size).toBe(3);
      const dashed = hash(pinned({ style: 'dashed' }), engine);
      const dashedWarn = hash(pinned({ style: 'dashed', tone: 'warn' }), engine);
      expect(new Set([dashed, dashedWarn, warn]).size).toBe(3);
    }
  });

  it('the edge it sits on matters: tone on edge 0 and tone on edge 1 hash differently', () => {
    const on0 = ir(
      [node('a'), node('b'), node('c')],
      [edge('a', 'b', { id: 'e1', draw: { tone: 'warn' } }), edge('b', 'c', { id: 'e2' })],
    );
    const on1 = ir(
      [node('a'), node('b'), node('c')],
      [edge('a', 'b', { id: 'e1' }), edge('b', 'c', { id: 'e2', draw: { tone: 'warn' } })],
    );
    expect(hash(on0)).not.toBe(hash(on1));
  });

  it('is stable: the same IR with every key order reversed has the same hash', () => {
    const g = pinned({ style: 'dashed', tone: 'bad' });
    const rev = (v: any): any =>
      Array.isArray(v)
        ? v.map(rev)
        : v && typeof v === 'object'
          ? Object.fromEntries(
              Object.entries(v)
                .reverse()
                .map(([k, x]) => [k, rev(x)]),
            )
          : v;
    expect(hash(rev(g))).toBe(hash(g));
  });
});
