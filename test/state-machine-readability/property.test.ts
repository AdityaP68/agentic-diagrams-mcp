/* eslint-disable @typescript-eslint/no-explicit-any */
// Property tests on the in-process seam (`parseLifecycle` then `lowerLifecycle`, the IR that render_diagram saves; the
// tie is checked once on the readable fixture). Random small lifecycles with random happy, jump, after, finals and
// layout options: the IR equals the oracle built from the IR without `layout`/`jump` (rules R5-R16), ids are unique
// and built from state ids only, the lowering is deterministic and independent of key order; bad jumps (R2, R3) are
// refused at `transitions[i].jump`.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lowerLifecycle } from '../../src/diagrams/lifecycle-lower.ts';
import { parseLifecycle } from '../../src/diagrams/lifecycle.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { openLifecycle, reordered, type Lifecycle } from '../helpers/lifecycle.ts';
import {
  MSG_JUMP_HAPPY,
  MSG_JUMP_SELF,
  analyse,
  expectedIr,
  readable,
  strip,
} from '../helpers/state-machine-readability.ts';

const lower = (spec: unknown): any => {
  const p = parseLifecycle(spec);
  if (!p.ok) throw new Error(`refused: ${JSON.stringify(p.issues).slice(0, 400)}`);
  return JSON.parse(JSON.stringify(lowerLifecycle(p.spec)));
};

const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

/** A schema-valid lifecycle: 2..7 states, 0..14 transitions, no jump to self, no happy jump. */
const arbSpec = fc
  .record({
    n: fc.integer({ min: 2, max: 7 }),
    finals: fc.array(fc.boolean(), { minLength: 7, maxLength: 7 }),
    tones: fc.array(
      fc.option(fc.constantFrom('good', 'warn', 'bad', 'level-1'), { nil: undefined }),
      {
        minLength: 7,
        maxLength: 7,
      },
    ),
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
    initial: fc.nat(6),
  })
  .map((r): any => {
    const ids = IDS.slice(0, r.n);
    const states = ids.map((id, i) => ({
      id,
      label: `${id.toUpperCase()} state`,
      ...(r.finals[i] && i > 0 ? { type: 'final' } : {}),
      ...(r.tones[i] ? { tone: r.tones[i] } : {}),
    }));
    const transitions = r.trs.map((t, j) => {
      const from = ids[t.from % r.n]!;
      const to = ids[t.to % r.n]!;
      const jump = t.mark === 'jump' && from !== to;
      return {
        from,
        to,
        event: `e${j}`,
        ...(t.after ? { after: `${j} min` } : {}),
        ...(t.mark === 'happy' ? { happy: true } : {}),
        ...(jump ? { jump: true } : {}),
      };
    });
    const layout: Record<string, boolean> = {};
    if (r.spine !== undefined) layout.spine = r.spine;
    if (r.repeatFinals !== undefined) layout.repeatFinals = r.repeatFinals;
    return {
      title: 'Random',
      subject: 'thing',
      initial: ids[r.initial % r.n]!,
      states,
      transitions,
      ...(r.spine === undefined && r.repeatFinals === undefined ? {} : { layout }),
    };
  });

describe('the seam is the saved IR', () => {
  let lc: Lifecycle;
  beforeAll(async () => {
    lc = await openLifecycle();
  }, 60_000);
  afterAll(async () => lc?.close());
  it('render_diagram saves exactly lowerLifecycle(parseLifecycle(spec)) for the readable fixture', async () => {
    const d = await lc.drawn(readable());
    // the saved file is pretty-printed: compare the parsed value, key order included
    expect(JSON.stringify(JSON.parse(d.irText))).toBe(JSON.stringify(lower(readable())));
  }, 240_000);
});

describe('properties', () => {
  it('the IR equals the oracle (R5-R16) and passes the Graph IR schema', () => {
    fc.assert(
      fc.property(arbSpec, (spec) => {
        const got = lower(spec);
        expect(got).toEqual(expectedIr(spec, lower(strip(spec))));
        expect(GraphSchema.safeParse(got).success).toBe(true);
      }),
      { numRuns: 400, seed: 20261211 },
    );
  });

  it('ids: unique, state ids plus @start plus @jump:<from>:<to> of real state ids', () => {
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
          // @jump:x:x only for a self-loop drawn to a copy of a repeated final (R6 b), never for a jump (R2)
          if (m![1] === m![2]) {
            expect(spec.states.find((x: any) => x.id === m![1]).type).toBe('final');
            expect(spec.layout?.repeatFinals).toBe(true);
          }
        }
        expect(got.nodes.length).toBeLessThanOrEqual(
          1 + spec.states.length + spec.transitions.length,
        );
        expect(got.edges).toHaveLength(1 + spec.transitions.length);
      }),
      { numRuns: 300, seed: 7 },
    );
  });

  it('every non-initial state with an arrival keeps at least one arrival at its real node (R11)', () => {
    fc.assert(
      fc.property(arbSpec, (spec) => {
        const got = lower(spec);
        const into = new Set(got.edges.map((e: any) => e.target));
        for (const s of spec.states)
          if (s.id !== spec.initial && spec.transitions.some((t: any) => t.to === s.id))
            expect(into.has(s.id), s.id).toBe(true);
      }),
      { numRuns: 300, seed: 11 },
    );
  });

  it('spine edges form one chain from @start through happy transitions (R13, R15)', () => {
    fc.assert(
      fc.property(arbSpec, (spec) => {
        const got = lower(spec);
        const k = got.edges.flatMap((e: any, i: number) => (e.draw?.spine === true ? [i] : []));
        if (!k.length) return;
        expect(spec.layout?.spine).toBe(true);
        expect(k).toContain(0);
        // follow the spine edges by their endpoints from @start: one simple path that uses every spine edge
        const from = new Map<string, number[]>();
        for (const i of k) {
          const e = got.edges[i];
          from.set(e.source, [...(from.get(e.source) ?? []), i]);
          if (i > 0) expect(spec.transitions[i - 1].happy).toBe(true);
        }
        const path: string[] = [];
        let at = '@start';
        let used = 0;
        while (from.has(at)) {
          const out = from.get(at)!;
          expect(out, `spine edges leaving ${at}`).toHaveLength(1);
          at = got.edges[out[0]!].target;
          expect(path.includes(at), `${at} twice`).toBe(false);
          path.push(at);
          used++;
          if (used > k.length) break;
        }
        expect(used).toBe(k.length);
        expect(path[0]).toBe(spec.initial);
        expect(analyse(spec).spineStates).toEqual(path);
      }),
      { numRuns: 300, seed: 13 },
    );
  });

  it('deterministic and independent of key order', () => {
    fc.assert(
      fc.property(arbSpec, (spec) => {
        const a = JSON.stringify(lower(spec));
        expect(JSON.stringify(lower(spec))).toBe(a);
        expect(JSON.stringify(lower(reordered(spec)))).toBe(a);
      }),
      { numRuns: 200, seed: 17 },
    );
  });

  it('R2/R3 (C3): a self-jump, a happy jump or both is refused at transitions[i].jump with the exact message', () => {
    fc.assert(
      fc.property(
        arbSpec,
        fc.nat(),
        fc.constantFrom('self', 'happy', 'both'),
        (spec, pick, mode) => {
          const s = JSON.parse(JSON.stringify(spec));
          s.transitions.push({ from: s.initial, to: s.initial, event: 'bad' });
          const i = pick % s.transitions.length;
          const t = s.transitions[i];
          if (mode === 'happy') {
            if (t.from === t.to) t.to = s.states.find((x: any) => x.id !== t.from).id;
          } else t.to = t.from;
          if (mode === 'self') delete t.happy;
          else t.happy = true;
          t.jump = true;
          const p = parseLifecycle(s);
          expect(p.ok).toBe(false);
          if (p.ok) return;
          const at = p.issues.filter((x) => x.path === `transitions[${i}].jump`);
          expect(at).toHaveLength(1);
          expect(at[0]!.expected).toBe(mode === 'happy' ? MSG_JUMP_HAPPY : MSG_JUMP_SELF);
        },
      ),
      { numRuns: 200, seed: 19 },
    );
  });
});
