/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 7 and the W22 row: the worked example `test/fixtures/lifecycle/transfer-weighted.json` (the readable
// transfer plus box finals, tone arrows, `jumpsInto` on `stuck` and a density reason). Counts, copies, tones, stats,
// checks, determinism, the render_graph round trip, and the three new goldens. The goldens come only from
// `npm run snapshots:update` (they are red until then); the size of the picture is not asserted.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { callTool, edgesWithToken, hostileCodePoints, strokeOf } from '../helpers/draw.ts';
import { expectGolden } from '../helpers/golden.ts';
import {
  allStrings,
  openLifecycle,
  plain,
  reordered,
  type Lifecycle,
  type Rendered,
} from '../helpers/lifecycle.ts';
import { renderPng } from '../helpers/m6.ts';
import { allFindings, readable } from '../helpers/state-machine-readability.ts';
import { tokensOf } from '../helpers/shapes.ts';
import {
  BAD_TRANSITIONS,
  NEUTRAL_FINALS,
  WARN_TRANSITIONS,
  WEIGHTED_COPIES,
  analyse,
  bare,
  edgeTones,
  expectedIr,
  headColours,
  ids,
  keysOf,
  lower,
  nodeOf,
  withoutNew,
  weighted,
} from './support.ts';

let lc: Lifecycle;
let drawn: Rendered | undefined;
let drawError: unknown;
beforeAll(async () => {
  lc = await openLifecycle();
  try {
    drawn = await lc.drawn(weighted(), { theme: 'light' });
  } catch (e) {
    drawError = e; // each test that needs the picture reports it, instead of the whole file being skipped
  }
}, 240_000);
/** The weighted render, read lazily: a refused spec fails the tests that read it, one by one. */
const d: Rendered = new Proxy({} as Rendered, {
  get(_t, key) {
    if (drawn === undefined) throw drawError ?? new Error('the weighted render did not run');
    return (drawn as any)[key];
  },
});
afterAll(async () => lc?.close());

const FINAL_COPIES = [
  '@jump:scheduled:cancelled',
  '@jump:scheduled:rejected',
  '@jump:screening:rejected',
  '@jump:in_review:rejected',
  '@jump:in_review:expired',
  '@jump:reserving:rejected',
  '@jump:stuck:failed',
];
const PILL_COPIES = [
  ['@jump:unknown:reversing', 'to Reversing', 'warn'],
  ['@jump:unknown:stuck', 'to Stuck, needs ops', 'bad'],
  ['@jump:recall_requested:returning', 'to Returning funds', 'warn'],
  ['@jump:returning:stuck', 'to Stuck, needs ops', 'bad'],
  ['@jump:reversing:stuck', 'to Stuck, needs ops', 'bad'],
] as const;

// GUESS(G10): the fixture puts finalShape and toneArrows after repeatFinals in layout and densityReason after audience (key
// order is not asserted); the validate items of the worked example are the oracle findings of the readable-fixture helper
// (allFindings) minus lifecycle-density, compared as a prefix of the listed items.
describe('the fixture', () => {
  it('is the readable fixture plus the four fields, nothing else', () => {
    const w = weighted();
    expect(w.layout).toEqual({
      spine: true,
      repeatFinals: true,
      finalShape: 'box',
      toneArrows: true,
    });
    expect(w.densityReason).toBe('one engineer reference sheet');
    expect(w.states.filter((s: any) => s.jumpsInto !== undefined).map((s: any) => s.id)).toEqual([
      'stuck',
    ]);
    expect(w.states.find((s: any) => s.id === 'stuck').jumpsInto).toBe('allButOne');
    expect(withoutNew(w)).toStrictEqual(readable());
    expect(w.audience).toBe('engineer');
  });

  it('is valid: counts as the readable fixture, no lifecycle-density item (22 counted states, reason given)', async () => {
    const v = (await lc.validate(weighted())).structuredContent;
    expect(v.valid).toBe(true);
    expect(v.stats).toEqual({ states: 22, finals: 6, choices: 0, transitions: 52 });
    expect(v.checks.items.map((i: any) => i.code)).not.toContain('lifecycle-density');
    const want = allFindings(weighted()).filter((f) => f.code !== 'lifecycle-density');
    expect(v.checks.total).toBe(want.length);
    expect(plain(v.checks.items)).toEqual(want.slice(0, v.checks.items.length));
    // without the reason both measures fire, as for the readable fixture today
    const r = (await lc.validate(withoutNew(weighted()))).structuredContent;
    expect(r.checks.items.filter((i: any) => i.code === 'lifecycle-density')).toHaveLength(2);
  });
});

describe('copies, counts and stats', () => {
  it('stuck: arrivals 32, 34, 45 and 47; canonical source in_transit; the oracle agrees', () => {
    const a = analyse(weighted());
    expect(a.canonical.get('stuck')).toBe('in_transit');
    expect(a.copies.map((c) => c.id)).toEqual(WEIGHTED_COPIES);
    expect(a.fallbacks).toEqual([]);
    expect([32, 34, 45, 47].map((i) => a.targets[i])).toEqual([
      '@jump:unknown:stuck',
      'stuck',
      '@jump:returning:stuck',
      '@jump:reversing:stuck',
    ]);
  });

  it('12 copies in node order, 35 nodes, 53 edges, unique ids; the new copies sit before @jump:stuck:failed', () => {
    expect(d.ir.nodes).toHaveLength(35);
    expect(d.ir.edges).toHaveLength(53);
    expect(new Set(ids(d.ir)).size).toBe(35);
    expect(ids(d.ir)[0]).toBe('@start');
    expect(ids(d.ir).slice(1, 23)).toEqual(weighted().states.map((s: any) => s.id));
    expect(ids(d.ir).slice(23)).toEqual(WEIGHTED_COPIES);
    expect(WEIGHTED_COPIES).toHaveLength(12);
  });

  it('the real stuck node keeps exactly one arrival (from in_transit); the other three go to copies', () => {
    const into = d.ir.edges.filter((e: any) => e.target === 'stuck');
    expect(into.map((e: any) => e.source)).toEqual(['in_transit']);
    expect(d.ir.edges[33].target).toBe('@jump:unknown:stuck'); // transition 32
    expect(d.ir.edges[35].target).toBe('stuck'); // transition 34
    expect(d.ir.edges[46].target).toBe('@jump:returning:stuck'); // transition 45
    expect(d.ir.edges[48].target).toBe('@jump:reversing:stuck'); // transition 47
    expect(d.ir.edges[51].target).toBe('@jump:stuck:failed'); // transition 50 (repeatFinals, as before)
  });

  it('stats: jumps 12, spine 10; spec counts unchanged; no new stat key', async () => {
    expect(d.sc.stats).toMatchObject({
      states: 22,
      finals: 6,
      choices: 0,
      transitions: 52,
      jumps: 12,
      spine: 10,
    });
    const today = await lc.drawn(readable(), { theme: 'light' });
    expect(Object.keys(d.sc.stats).sort()).toEqual(Object.keys(today.sc.stats).sort());
  }, 240_000);

  it('no lifecycle-density item in the render result, and no new warning text', async () => {
    expect(d.sc.checks.items.map((i: any) => i.code)).not.toContain('lifecycle-density');
    const same = await lc.drawn(withoutNew(weighted()), { theme: 'light' });
    const warnings = (w: any) => (w.sc.warnings ?? []).filter((x: string) => !/density/i.test(x));
    expect(warnings(d)).toEqual(warnings(same));
  }, 240_000);
});

describe('finals, copies and tones in the saved IR', () => {
  it('finals without a tone: box, badge final, tone neutral, with subtitle and description in the usual order', () => {
    for (const id of NEUTRAL_FINALS) {
      const n = nodeOf(d.ir, id);
      expect(n.draw.shape, id).toBe('box');
      expect(n.draw.badge, id).toBe('final');
      expect(n.draw.tone, id).toBe('neutral');
      expect(keysOf(n.draw), id).toEqual(['shape', 'badge', 'subtitle', 'description', 'tone']);
    }
  });

  it('closed: box, badge final, tone good', () => {
    const n = nodeOf(d.ir, 'closed');
    expect(n.draw).toMatchObject({ shape: 'box', badge: 'final', tone: 'good' });
    expect(keysOf(n.draw)).toEqual(['shape', 'badge', 'subtitle', 'description', 'tone']);
  });

  it('the seven copies of finals are { shape: box, badge: final, tone: neutral } with the target label', () => {
    for (const id of FINAL_COPIES) {
      const n = nodeOf(d.ir, id);
      expect(n.draw, id).toEqual({ shape: 'box', badge: 'final', tone: 'neutral' });
      expect(n.label, id).toBe(nodeOf(d.ir, id.split(':')[2]!).label);
    }
  });

  it('the five jump copies of other states are pills with the target tone', () => {
    for (const [id, label, tone] of PILL_COPIES)
      expect(nodeOf(d.ir, id), id).toEqual({
        id,
        label,
        kind: 'state',
        draw: { shape: 'pill', tone },
      });
  });

  it('every final and every final copy is a box: 6 + 7 boxes, no bullseye', () => {
    expect(d.ir.nodes.filter((n: any) => n.draw?.shape === 'bullseye')).toEqual([]);
    expect(d.ir.nodes.filter((n: any) => n.draw?.shape === 'box')).toHaveLength(6 + 7);
  });

  it('16 toned edges: 12 warn and 4 bad, on exactly the transitions of section 7', () => {
    const tones = edgeTones(d.ir);
    expect(tones.filter((t) => t === 'warn')).toHaveLength(12);
    expect(tones.filter((t) => t === 'bad')).toHaveLength(4);
    expect(tones.filter((t) => t !== undefined)).toHaveLength(16);
    expect(WARN_TRANSITIONS.map((i) => tones[i + 1])).toEqual(WARN_TRANSITIONS.map(() => 'warn'));
    expect(BAD_TRANSITIONS.map((i) => tones[i + 1])).toEqual(BAD_TRANSITIONS.map(() => 'bad'));
    expect(tones[0]).toBeUndefined();
    // timeouts keep their style first: transition 29 (submitted -> unknown, after 30 s) and 32, 34 (24 h, 2 days)
    for (const i of [29, 32, 34])
      expect(keysOf(d.ir.edges[i + 1].draw), `transition ${i}`).toEqual(['style', 'tone']);
    // spine edges are happy: untoned
    for (const e of d.ir.edges.filter((x: any) => x.draw?.spine === true))
      expect(e.draw).toEqual({ style: 'thick', spine: true });
  });

  it('the whole IR equals the oracle built from the IR of the same spec without any new field', () => {
    expect(d.ir).toEqual(expectedIr(weighted(), lower(bare(weighted()))));
    expect(GraphSchema.safeParse(d.ir).success).toBe(true);
  });

  it('the seam is the saved IR (key order included)', () => {
    expect(JSON.stringify(JSON.parse(d.irText))).toBe(JSON.stringify(lower(weighted())));
  });

  it('the reason is nowhere in the outputs', () => {
    for (const x of [d.irText, d.svg, JSON.stringify(d.sc)])
      expect(x).not.toContain('reference sheet');
    for (const f of d.files) expect(f.path).not.toContain('reference');
    for (const s of allStrings(d.sc)) expect(s).not.toContain('reference sheet');
  });
});

describe('the picture (light)', () => {
  const t = tokensOf('classic', 'light');
  const low = (s: string | undefined) => (s ?? '').toLowerCase();

  it('16 edge groups carry draw_tone_*; their stroke and arrowhead are kit.hlStroke or kit.redStroke', () => {
    const warn = edgesWithToken(d.svg, 'draw_tone_warn');
    const bad = edgesWithToken(d.svg, 'draw_tone_bad');
    expect(warn).toHaveLength(12);
    expect(bad).toHaveLength(4);
    for (const g of warn) {
      expect(low(strokeOf(g.html))).toBe(low(t.kit.hlStroke));
      expect(headColours(d.svg, g)).toEqual([low(t.kit.hlStroke)]);
    }
    for (const g of bad) {
      expect(low(strokeOf(g.html))).toBe(low(t.kit.redStroke));
      expect(headColours(d.svg, g)).toEqual([low(t.kit.redStroke)]);
    }
  });

  it('box finals add no neutral legend entry and no neutral tone mark; the explicit legend entries are there', () => {
    expect(d.svg).not.toContain('data-key="tone:neutral"');
    expect(d.svg).not.toContain('data-tone="neutral"');
    for (const key of ['tone:level-0', 'tone:warn', 'tone:bad', 'tone:good'])
      expect(d.svg).toContain(`data-key="${key}"`);
  });

  it('is a sound picture: starts with <svg>, no hostile code points, renders to PNG', async () => {
    expect(d.svg.startsWith('<svg')).toBe(true);
    expect(hostileCodePoints(d.svg)).toEqual([]);
    await renderPng(d.svg);
  }, 120_000);
});

describe('determinism and the round trip', () => {
  it('two renders (and one with every key order reversed) give the same SVG, IR text, PNG and names', async () => {
    const b = await lc.drawn(weighted(), { theme: 'light' });
    const c = await lc.drawn(reordered(weighted()), { theme: 'light' });
    expect(b.svg).toBe(d.svg);
    expect(b.irText).toBe(d.irText);
    expect(b.names).toEqual(d.names);
    expect(b.png!.equals(d.png!)).toBe(true);
    expect(c.svg).toBe(d.svg);
    expect(c.irText).toBe(d.irText);
    expect(c.names).toEqual(d.names);
  }, 240_000);

  it('validate_diagram kind graph accepts the saved IR; render_graph elk TB light draws the same SVG bytes', async () => {
    const v = await callTool(lc.server, 'validate_diagram', { kind: 'graph', source: d.ir });
    expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 300)).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
    const g = await callTool(
      lc.server,
      'render_graph',
      { graph: d.ir, engine: 'elk', rankdir: 'TB', theme: 'light', format: 'both', preview: false },
      240_000,
    );
    expect(g.isError, JSON.stringify(g.structuredContent).slice(0, 300)).toBeFalsy();
    const svg = readFileSync(
      g.structuredContent.files.find((f: any) => f.kind === 'svg').path,
      'utf8',
    );
    expect(svg).toBe(d.svg);
  }, 240_000);
});

describe('the three new goldens', () => {
  it('[golden pending snapshots:update] lifecycle.transfer.weighted.light.svg', async () => {
    await renderPng(d.svg);
    expectGolden('lifecycle.transfer.weighted.light.svg', d.svg);
  }, 240_000);

  it('[golden pending snapshots:update] lifecycle.transfer.weighted.dark.svg', async () => {
    const dark = await lc.drawn(weighted(), { theme: 'dark' });
    const t = tokensOf('classic', 'dark');
    const low = (s: string | undefined) => (s ?? '').toLowerCase();
    for (const g of edgesWithToken(dark.svg, 'draw_tone_warn'))
      expect(low(strokeOf(g.html))).toBe(low(t.kit.hlStroke));
    for (const g of edgesWithToken(dark.svg, 'draw_tone_bad'))
      expect(low(strokeOf(g.html))).toBe(low(t.kit.redStroke));
    await renderPng(dark.svg);
    expectGolden('lifecycle.transfer.weighted.dark.svg', dark.svg);
  }, 240_000);

  it('[golden pending snapshots:update] lifecycle.transfer.weighted.ir.json', () => {
    expectGolden('lifecycle.transfer.weighted.ir.json', d.irText);
  });
});
