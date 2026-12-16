// Lifecycle kind (state machine / object lifecycle): the strict spec, the raw pre-check that refuses over-cap input
// before zod walks it, and the cross-reference rules. The spec is lowered to a Graph IR (`lifecycle-lower.ts`) and drawn
// by the graph pipeline; it never draws here. Contract: docs/knowledge/spec/lifecycle.md. Pure and worker-safe.
import { z } from 'zod';
import { TONE_NAMES } from '../ir/draw.ts';
import { PanelsSchema } from '../ir/panels.ts';
import {
  addIssue,
  issuesFromZod,
  label,
  list,
  rawLimits,
  uniqueIds,
  type Issue,
  type Parsed,
} from './common.ts';

export const LIFECYCLE_ID = 'lifecycle';
export const MAX_STATES = 60;
export const MAX_TRANSITIONS = 240;
export const MAX_NOTES = 30;
export const MAX_LEGEND = 12;

export const AUDIENCE_IDS = ['engineer', 'business', 'external'] as const;
export type LifecycleAudience = (typeof AUDIENCE_IDS)[number];

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const Id = z.string().regex(ID_RE, 'must match ^[A-Za-z0-9_-]{1,64}$');

const State = z.strictObject({
  id: Id,
  label: label(60),
  type: z.enum(['normal', 'final', 'choice']).optional(),
  description: label(160).optional(),
  internalName: label(60).optional(),
  tone: z.enum(TONE_NAMES).optional(),
  /** Repeat this state as small copies at all but one of its sources (weight-and-colour W7). */
  jumpsInto: z.literal('allButOne').optional(),
});

const Transition = z.strictObject({
  from: Id,
  to: Id,
  event: label(60).optional(),
  guard: label(80).optional(),
  action: label(80).optional(),
  by: label(40).optional(),
  after: label(40).optional(),
  happy: z.literal(true).optional(),
  /** Drawn to a small copy of the target beside the source (state-machine-readability R6). */
  jump: z.literal(true).optional(),
});

/** Opt-in layout aids (state-machine-readability sections 2 and 3); `false` and absent mean off. */
const Layout = z.strictObject({
  spine: z.boolean().optional(),
  repeatFinals: z.boolean().optional(),
  /** `box` draws finals as plain boxes with the final badge (weight-and-colour W3). */
  finalShape: z.enum(['bullseye', 'box']).optional(),
  /** Colour the arrows into warn and bad states (weight-and-colour W10). */
  toneArrows: z.boolean().optional(),
});

const Note = z.strictObject({ on: Id.optional(), text: label(200) });

/** What a legend item names: a state tone, the happy path, timeouts, or plain transitions. */
export const LEGEND_OF = [...TONE_NAMES, 'happy', 'timeout', 'transition'] as const;
const LegendItem = z.strictObject({ of: z.enum(LEGEND_OF), label: label(60) });

export const LifecycleSchema = z
  .strictObject({
    title: label(120),
    takeaway: label(160).optional(),
    subject: label(60),
    audience: z.enum(AUDIENCE_IDS).default('engineer'),
    initial: Id,
    states: list(State, MAX_STATES, 1),
    transitions: list(Transition, MAX_TRANSITIONS),
    noFinalReason: label(120).optional(),
    densityReason: label(120).optional(),
    notes: list(Note, MAX_NOTES, 1).optional(),
    legend: list(LegendItem, MAX_LEGEND, 1).optional(),
    layout: Layout.optional(),
    panels: PanelsSchema.optional(),
  })
  .superRefine((spec, ctx) => {
    const ids = uniqueIds(
      ctx,
      spec.states.map((s) => s.id),
      'states',
      'id',
    );
    const choice = new Set<string>();
    for (const s of spec.states) if (s.type === 'choice') choice.add(s.id);
    // a value that already failed the id pattern has its one issue; it is not also reported as an unknown state
    if (ID_RE.test(spec.initial) && !ids.has(spec.initial))
      addIssue(ctx, ['initial'], 'must be the id of a state');
    spec.transitions.forEach((t, i) => {
      const fromKnown = ids.has(t.from);
      if (!fromKnown && ID_RE.test(t.from))
        addIssue(ctx, ['transitions', i, 'from'], 'must be the id of a state');
      const toKnown = ids.has(t.to);
      if (!toKnown && ID_RE.test(t.to))
        addIssue(ctx, ['transitions', i, 'to'], 'must be the id of a state');
      // R2-R4 (C3): one issue per bad jump, only between known states; a self-jump wins over a happy jump
      if (t.jump === true && fromKnown && toKnown) {
        if (t.from === t.to)
          addIssue(
            ctx,
            ['transitions', i, 'jump'],
            'a jump needs a target other than its own state',
          );
        else if (t.happy === true)
          addIssue(ctx, ['transitions', i, 'jump'], 'a happy-path transition cannot be a jump');
      }
      if (!fromKnown) return;
      if (choice.has(t.from)) {
        if (t.guard === undefined)
          addIssue(
            ctx,
            ['transitions', i, 'guard'],
            'a transition from a choice state needs a guard',
          );
      } else if (t.event === undefined)
        addIssue(
          ctx,
          ['transitions', i, 'event'],
          'a transition needs an event (only a choice state may leave without one)',
        );
    });
    spec.notes?.forEach((n, i) => {
      if (n.on !== undefined && ID_RE.test(n.on) && !ids.has(n.on))
        addIssue(ctx, ['notes', i, 'on'], 'must be the id of a state');
    });
    const named = new Set<string>();
    spec.legend?.forEach((l, i) => {
      if (named.has(l.of)) addIssue(ctx, ['legend', i, 'of'], `"${l.of}" is already in the legend`);
      named.add(l.of);
    });
  });

export type LifecycleSpec = z.infer<typeof LifecycleSchema>;

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Over-cap arrays are refused on the raw object, with exactly one issue, before zod walks any element. */
function preCheck(input: unknown): Issue | undefined {
  if (!isPlain(input)) return undefined;
  const caps: [string, number][] = [
    ['states', MAX_STATES],
    ['transitions', MAX_TRANSITIONS],
    ['notes', MAX_NOTES],
    ['legend', MAX_LEGEND],
  ];
  for (const [key, max] of caps) {
    if (!Object.hasOwn(input, key)) continue;
    const v = input[key];
    if (Array.isArray(v) && v.length > max)
      return {
        path: key,
        expected: `<= ${max} ${key}`,
        got: `array(${v.length})`,
        hint: `split the diagram: at most ${max} ${key}`,
      };
  }
  return undefined;
}

/** The raw guard, the array pre-check, then the strict schema. */
export function parseLifecycle(input: unknown): Parsed<LifecycleSpec> {
  const lim = rawLimits(input);
  if (lim) return { ok: false, issues: [lim] };
  const pre = preCheck(input);
  if (pre) return { ok: false, issues: [pre] };
  const r = LifecycleSchema.safeParse(input);
  if (r.success) return { ok: true, spec: r.data };
  return { ok: false, issues: issuesFromZod(r.error, input, LifecycleSchema).slice(0, 50) };
}
