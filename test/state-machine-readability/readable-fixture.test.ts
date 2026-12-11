/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 7: the worked example `test/fixtures/lifecycle/transfer-readable.json` (TRANSFER plus
// `layout: { spine: true, repeatFinals: true }` and `jump` on transitions 31, 32 and 40). Copies, canonical sources,
// counts, stats, checks, the spine and its geometry (R17), determinism and the render_graph round trip.
// Goldens are not written here (`lifecycle.transfer.readable.*` come from `npm run snapshots:update`).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { graphGeometry } from '../../src/render/geometry.ts';
import { transfer } from '../helpers/authored-kind-fixes.ts';
import { hostileCodePoints } from '../helpers/draw.ts';
import { openLifecycle, reordered, type Lifecycle, type Rendered } from '../helpers/lifecycle.ts';
import { renderPng } from '../helpers/m6.ts';
import {
  JUMP_FALLBACK,
  READABLE_COPIES,
  READABLE_JUMPS,
  READABLE_SPINE,
  SPINE_EMPTY,
  analyse,
  checksProblemsAgainst,
  expectedIr,
  readable,
  spineColumnProblems,
  spineEdgesOf,
  strip,
} from '../helpers/state-machine-readability.ts';

let lc: Lifecycle;
let d: Rendered;
beforeAll(async () => {
  lc = await openLifecycle();
  d = await lc.drawn(readable(), { theme: 'light' });
}, 240_000);
afterAll(async () => lc?.close());

const node = (ir: any, id: string): any => ir.nodes.find((n: any) => n.id === id);

describe('the fixture', () => {
  it('is TRANSFER plus layout and three jumps, nothing else', () => {
    const r = readable();
    const t = transfer();
    expect(r.layout).toEqual({ spine: true, repeatFinals: true });
    const jumps = r.transitions.flatMap((x: any, i: number) => (x.jump === true ? [i] : []));
    expect(jumps).toEqual(READABLE_JUMPS);
    expect(strip(r)).toEqual(t);
    expect(READABLE_JUMPS.map((i) => `${r.transitions[i].from}->${r.transitions[i].to}`)).toEqual([
      'unknown->reversing',
      'unknown->stuck',
      'recall_requested->returning',
    ]);
  });

  it('is valid in validate_diagram with no new check items', async () => {
    const v = (await lc.validate(readable())).structuredContent;
    expect(v.valid).toBe(true);
    expect(checksProblemsAgainst(v.checks, readable())).toEqual([]);
    const codes = v.checks.items.map((i: any) => i.code);
    expect(codes).not.toContain(SPINE_EMPTY);
    expect(codes).not.toContain(JUMP_FALLBACK);
    expect(v.stats).toEqual({ states: 22, finals: 6, choices: 0, transitions: 52 });
  });
});

describe('copies (section 7)', () => {
  it('the oracle agrees with the rules: canonical sources and copies', () => {
    const a = analyse(readable());
    expect(a.canonical.get('rejected')).toBe('created');
    expect(a.canonical.get('cancelled')).toBe('awaiting_auth');
    expect(a.canonical.get('expired')).toBe('awaiting_auth');
    expect(a.canonical.get('failed')).toBe('reversing');
    expect(a.copies.map((c) => c.id)).toEqual(READABLE_COPIES);
    expect(a.fallbacks).toEqual([]);
  });

  it('node order: @start, the 22 states in spec order, then the copies', () => {
    const ids: string[] = d.ir.nodes.map((n: any) => n.id);
    expect(ids[0]).toBe('@start');
    expect(ids.slice(1, 23)).toEqual(readable().states.map((s: any) => s.id));
  });

  it('the 10 copies of section 7, in node order', () => {
    expect(d.ir.nodes.slice(23).map((n: any) => n.id)).toEqual(READABLE_COPIES);
  });

  it('transitions 1 and 2 (created -> rejected) both reach the real node', () => {
    expect(d.ir.edges[2].target).toBe('rejected');
    expect(d.ir.edges[3].target).toBe('rejected');
    expect(d.ir.edges[6].target).toBe('cancelled'); // 5, awaiting_auth
    expect(d.ir.edges[7].target).toBe('expired'); // 6, awaiting_auth
    expect(d.ir.edges[47].target).toBe('failed'); // 46, reversing
    expect(d.ir.edges[51].target).toBe('@jump:stuck:failed'); // 50, stuck
  });

  it('copy fields: finals keep the label, jumps read "to <label>" with the target tone', () => {
    expect(node(d.ir, '@jump:scheduled:rejected')).toEqual({
      id: '@jump:scheduled:rejected',
      label: 'Rejected',
      kind: 'state',
      draw: { shape: 'bullseye', badge: 'final' },
    });
    expect(node(d.ir, '@jump:unknown:reversing')).toEqual({
      id: '@jump:unknown:reversing',
      label: 'to Reversing',
      kind: 'state',
      draw: { shape: 'pill', tone: 'warn' },
    });
    expect(node(d.ir, '@jump:unknown:stuck')).toEqual({
      id: '@jump:unknown:stuck',
      label: 'to Stuck, needs ops',
      kind: 'state',
      draw: { shape: 'pill', tone: 'bad' },
    });
    expect(node(d.ir, '@jump:recall_requested:returning').label).toBe('to Returning funds');
  });

  it('the whole IR equals the oracle built from the TRANSFER IR', async () => {
    const plain = await lc.drawn(transfer(), { theme: 'light' });
    expect(d.ir).toEqual(expectedIr(readable(), plain.ir));
  }, 240_000);
});

describe('counts, stats and the spine', () => {
  it('C5: the saved IR parses with the Graph IR schema', () => {
    expect(GraphSchema.safeParse(d.ir).success).toBe(true);
  });

  it('33 nodes (1 + 22 + 10 copies), 53 edges (as TRANSFER)', () => {
    expect(READABLE_COPIES).toHaveLength(10);
    expect(d.ir.nodes).toHaveLength(33);
    expect(d.ir.edges).toHaveLength(53);
    expect(new Set(d.ir.nodes.map((n: any) => n.id)).size).toBe(d.ir.nodes.length);
  });

  it('stats: jumps 10, spine 10; spec counts unchanged; no new check items', () => {
    expect(d.sc.stats).toMatchObject({
      states: 22,
      finals: 6,
      choices: 0,
      transitions: 52,
      jumps: 10,
      spine: 10,
    });
    expect(checksProblemsAgainst(d.sc.checks, readable())).toEqual([]);
  });

  it('spine: @start, created ... closed (10 edges); reserving -> debiting thick, not spine', () => {
    const k = spineEdgesOf(d.ir);
    expect(k).toHaveLength(10);
    const chain = k.map((i) => d.ir.edges[i]);
    expect(chain[0].source).toBe('@start');
    expect(chain.map((e: any) => e.target)).toEqual(READABLE_SPINE);
    expect(d.ir.edges[20].source).toBe('reserving'); // transition 19
    expect(d.ir.edges[20].target).toBe('debiting');
    expect(d.ir.edges[20].draw).toEqual({ style: 'thick' });
    for (const e of chain) expect(e.draw).toEqual({ style: 'thick', spine: true });
  });

  it('R17: every spine edge is one vertical segment and the spine states share one column', async () => {
    const g = await graphGeometry(GraphSchema.parse(d.ir), { engine: 'elk' });
    expect(spineColumnProblems(d.ir, g, spineEdgesOf(d.ir))).toEqual([]);
  }, 240_000);
});

describe('the picture', () => {
  it('renders a PNG, no hostile code points, one picture per call', async () => {
    expect(d.svg.startsWith('<svg')).toBe(true);
    expect(hostileCodePoints(d.svg)).toEqual([]);
    await renderPng(d.svg);
  }, 120_000);

  it('same bytes twice and with every object key order reversed', async () => {
    const b = await lc.drawn(readable(), { theme: 'light' });
    const c = await lc.drawn(reordered(readable()), { theme: 'light' });
    expect(b.svg).toBe(d.svg);
    expect(b.irText).toBe(d.irText);
    expect(c.svg).toBe(d.svg);
    expect(c.irText).toBe(d.irText);
    expect(c.names).toEqual(d.names);
  }, 240_000);
});
