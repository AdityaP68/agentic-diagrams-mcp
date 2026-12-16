/* eslint-disable @typescript-eslint/no-explicit-any */
// Property tests on the in-process seam (`parseLifecycle` then `lowerLifecycle`, the IR that render_diagram saves).
// Random small lifecycles with random happy, jump, after, finals, tones, jumpsInto and every layout option: the IR equals
// the oracle of `support.ts` built from the IR without the new fields (W3-W10), is a valid Graph IR with unique ids,
// copies never exceed transitions, the output does not depend on key order, and the options off give today's IR.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { reordered } from '../helpers/lifecycle.ts';
import { analyse, bare, expectedIr, lower, tonedTransitions } from './support.ts';

const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const TONES = ['good', 'warn', 'bad', 'neutral', 'level-1'] as const;

/** A schema-valid lifecycle: 2..7 states, 0..14 transitions, no jump to self, no happy jump. */
const arbSpec = fc
  .record({
    n: fc.integer({ min: 2, max: 7 }),
    finals: fc.array(fc.boolean(), { minLength: 7, maxLength: 7 }),
    tones: fc.array(fc.option(fc.constantFrom(...TONES), { nil: undefined }), {
      minLength: 7,
      maxLength: 7,
    }),
    jumpsInto: fc.array(fc.boolean(), { minLength: 7, maxLength: 7 }),
    trs: fc.array(
      fc.record({
        from: fc.nat(6),
        to: fc.nat(6),
        mark: fc.constantFrom('none', 'happy', 'jump'),
        after: fc.boolean(),
      }),
      { maxLength: 14 },
    ),
    spine: fc.option(fc.boolean(), { nil: undefined }),
    repeatFinals: fc.option(fc.boolean(), { nil: undefined }),
    finalShape: fc.option(fc.constantFrom('bullseye', 'box'), { nil: undefined }),
    toneArrows: fc.option(fc.boolean(), { nil: undefined }),
    reason: fc.boolean(),
    initial: fc.nat(6),
  })
  .map((r): any => {
    const ids = IDS.slice(0, r.n);
    const states = ids.map((id, i) => ({
      id,
      label: `${id.toUpperCase()} state`,
      ...(r.finals[i] && i > 0 ? { type: 'final' } : {}),
      ...(r.tones[i] ? { tone: r.tones[i] } : {}),
      ...(r.jumpsInto[i] ? { jumpsInto: 'allButOne' } : {}),
    }));
    const transitions = r.trs.map((t, j) => {
      const from = ids[t.from % r.n]!;
      const to = ids[t.to % r.n]!;
      return {
        from,
        to,
        event: `e${j}`,
        ...(t.after ? { after: `${j} min` } : {}),
        ...(t.mark === 'happy' ? { happy: true } : {}),
        ...(t.mark === 'jump' && from !== to ? { jump: true } : {}),
      };
    });
    const layout: Record<string, unknown> = {};
    for (const k of ['spine', 'repeatFinals', 'finalShape', 'toneArrows'] as const)
      if (r[k] !== undefined) layout[k] = r[k];
    return {
      title: 'Random',
      subject: 'thing',
      initial: ids[r.initial % r.n]!,
      states,
      transitions,
      ...(Object.keys(layout).length ? { layout } : {}),
      ...(r.reason ? { densityReason: 'on purpose' } : {}),
    };
  });

/** The spec without finalShape, toneArrows and densityReason (jumpsInto stays: it changes the copies). */
const withoutPresentation = (spec: any): any => {
  const c = JSON.parse(JSON.stringify(spec));
  delete c.densityReason;
  if (c.layout) {
    delete c.layout.finalShape;
    delete c.layout.toneArrows;
  }
  return c;
};

describe('properties of the weighted lowering', () => {
  it('the IR equals the oracle (W3-W10) and passes the Graph IR schema', () => {
    fc.assert(
      fc.property(arbSpec, (spec) => {
        const got = lower(spec);
        expect(got).toEqual(expectedIr(spec, lower(bare(spec))));
        expect(GraphSchema.safeParse(got).success).toBe(true);
      }),
      { numRuns: 400, seed: 20261216 },
    );
  });

  it('W18: ids are unique and built from state ids; copies <= transitions; edges are 1 + transitions', () => {
    fc.assert(
      fc.property(arbSpec, (spec) => {
        const got = lower(spec);
        const ids: string[] = got.nodes.map((n: any) => n.id);
        expect(new Set(ids).size).toBe(ids.length);
        const states = new Set(spec.states.map((s: any) => s.id));
        for (const id of ids) {
          if (id === '@start' || states.has(id)) continue;
          const m = /^@jump:([^:]+):([^:]+)$/.exec(id);
          expect(m, id).not.toBeNull();
          expect(states.has(m![1]!) && states.has(m![2]!), id).toBe(true);
        }
        const copies = ids.length - 1 - spec.states.length;
        expect(copies).toBeLessThanOrEqual(spec.transitions.length);
        expect(copies).toBe(analyse(spec).copies.length);
        expect(got.edges).toHaveLength(1 + spec.transitions.length);
      }),
      { numRuns: 300, seed: 11 },
    );
  });

  it('W10: exactly the oracle transitions carry a tone, only warn or bad, never a happy edge, never @start', () => {
    fc.assert(
      fc.property(arbSpec, (spec) => {
        const got = lower(spec);
        const want = tonedTransitions(spec);
        expect(got.edges[0].draw?.tone).toBeUndefined();
        got.edges.slice(1).forEach((e: any, i: number) => {
          expect(e.draw?.tone, `transition ${i}`).toBe(want.get(i));
          if (e.draw?.tone !== undefined) {
            expect(['warn', 'bad']).toContain(e.draw.tone);
            expect(spec.transitions[i].happy).not.toBe(true);
          }
        });
      }),
      { numRuns: 300, seed: 5 },
    );
  });

  it('review M1: a repeated state keeps an arrival from another state when it has one (self-loops never count)', () => {
    fc.assert(
      fc.property(arbSpec, (spec) => {
        const got = lower(spec);
        for (const s of spec.states) {
          const wanted =
            s.jumpsInto === 'allButOne' ||
            (spec.layout?.repeatFinals === true && s.type === 'final');
          if (!wanted) continue;
          const outside = spec.transitions.filter((t: any) => t.to === s.id && t.from !== s.id);
          if (new Set(outside.map((t: any) => t.from)).size < 2) continue;
          // the initial state has no fallback: with only jumps into it nothing is promised
          if (s.id === spec.initial && outside.every((t: any) => t.jump === true)) continue;
          const kept = got.edges
            .slice(1)
            .filter((e: any) => e.target === s.id && e.source !== s.id);
          expect(kept.length, `${s.id} keeps an arrival from another state`).toBeGreaterThanOrEqual(
            1,
          );
        }
      }),
      { numRuns: 400, seed: 20261217 },
    );
  });

  it('W5: only the draw of finals and final copies, and edge tones, differ from the IR without the new fields', () => {
    fc.assert(
      fc.property(arbSpec, (spec) => {
        // jumpsInto changes copies, so the comparison keeps it and drops only finalShape, toneArrows and the reason
        const a = lower(spec);
        const b = lower(withoutPresentation(spec));
        expect(a.nodes.map((n: any) => [n.id, n.label, n.kind])).toEqual(
          b.nodes.map((n: any) => [n.id, n.label, n.kind]),
        );
        expect(a.edges.map((e: any) => [e.source, e.target, e.label, e.kind])).toEqual(
          b.edges.map((e: any) => [e.source, e.target, e.label, e.kind]),
        );
        a.nodes.forEach((n: any, i: number) => {
          const isFinalShape = b.nodes[i].draw?.shape === 'bullseye';
          if (!isFinalShape) expect(n).toEqual(b.nodes[i]);
          else if (spec.layout?.finalShape !== 'box') expect(n).toEqual(b.nodes[i]);
          else expect(n.draw.shape).toBe('box');
        });
      }),
      { numRuns: 300, seed: 3 },
    );
  });

  it('W3: finalShape bullseye, toneArrows false and a densityReason together are today: the same IR as without', () => {
    fc.assert(
      fc.property(arbSpec, (spec) => {
        const off = withoutPresentation(spec);
        off.layout = { ...(off.layout ?? {}), finalShape: 'bullseye', toneArrows: false };
        off.densityReason = 'on purpose';
        expect(JSON.stringify(lower(off))).toBe(JSON.stringify(lower(withoutPresentation(spec))));
      }),
      { numRuns: 200, seed: 9 },
    );
  });

  it('W19: lowering is deterministic and independent of key order', () => {
    fc.assert(
      fc.property(arbSpec, (spec) => {
        const a = JSON.stringify(lower(spec));
        expect(JSON.stringify(lower(spec))).toBe(a);
        expect(JSON.stringify(lower(reordered(spec)))).toBe(a);
      }),
      { numRuns: 200, seed: 13 },
    );
  });
});
