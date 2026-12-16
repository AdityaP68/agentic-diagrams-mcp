// Live checks of the lifecycle kind (docs/knowledge/spec/lifecycle.md section 4), run by the shared engine over one
// prepared input. Every rule is linear: adjacency and the (from, event) groups are built once with Map and arrays,
// reachability is one breadth-first pass. A rule reports only a path and related paths built from numeric indexes;
// no value of the spec reaches a finding.
import { runChecks, summarize, type Rule, type Summary } from '../checks/engine.ts';
import { planLifecycle, type LifecyclePlan } from './lifecycle-layout.ts';
import type { LifecycleAudience, LifecycleSpec } from './lifecycle.ts';

/** The parsed spec plus the indexes every rule shares, built once. */
export type LifecycleInput = LifecycleSpec & {
  /** state id to index in `states` */
  stateIndex: ReadonlyMap<string, number>;
  /** per state index: the target indexes of its outgoing transitions */
  out: readonly (readonly number[])[];
  /** spine, copies and fallbacks of the lowering (state-machine-readability sections 2 and 3) */
  plan: LifecyclePlan;
};

const SEP = String.fromCodePoint(0);

/** Density caps per audience: counted states (not choice states) and transitions. */
export const DENSITY: Record<LifecycleAudience, { states: number; transitions: number }> = {
  business: { states: 12, transitions: 16 },
  engineer: { states: 20, transitions: 30 },
  external: { states: 10, transitions: 14 },
};

const VERBS: ReadonlySet<string> = new Set(
  'add approve archive assign cancel check confirm create delete deliver do finish get handle make pay process reject remove retry review run send ship start submit update validate verify'.split(
    ' ',
  ),
);

export function prepare(spec: LifecycleSpec): LifecycleInput {
  const stateIndex = new Map<string, number>();
  spec.states.forEach((s, i) => stateIndex.set(s.id, i));
  const out: number[][] = spec.states.map(() => []);
  for (const t of spec.transitions) {
    const from = stateIndex.get(t.from);
    const to = stateIndex.get(t.to);
    if (from !== undefined && to !== undefined) out[from]!.push(to);
  }
  return { ...spec, stateIndex, out, plan: planLifecycle(spec) };
}

/** The leading run of ASCII letters of a label, lowercased ('' when it starts with anything else). */
function firstWord(text: string): string {
  let end = 0;
  while (end < text.length) {
    const c = text.charCodeAt(end);
    if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) end++;
    else break;
  }
  return text.slice(0, end).toLowerCase();
}

interface Group {
  firstUnguarded: number | undefined;
  firstGuarded: number | undefined;
  firstByGuard: Map<string, number>;
}

/** Both determinism rules in one pass over the transitions; one group per (from, event). */
function sameEvent(input: LifecycleInput, tick: () => boolean) {
  const groups = new Map<string, Group>();
  const found: { j: number; deterministic?: number; overlap?: number }[] = [];
  for (let j = 0; j < input.transitions.length; j++) {
    if (tick()) break;
    const t = input.transitions[j]!;
    const key = `${t.from}${SEP}${t.event === undefined ? SEP : t.event}`;
    let g = groups.get(key);
    if (g === undefined) {
      g = { firstUnguarded: undefined, firstGuarded: undefined, firstByGuard: new Map() };
      groups.set(key, g);
    }
    let deterministic: number | undefined;
    let overlap: number | undefined;
    if (t.guard === undefined) {
      deterministic = g.firstUnguarded;
      overlap = g.firstGuarded;
      g.firstUnguarded ??= j;
    } else {
      const same = g.firstByGuard.get(t.guard);
      overlap =
        g.firstUnguarded === undefined
          ? same
          : same === undefined
            ? g.firstUnguarded
            : Math.min(g.firstUnguarded, same);
      g.firstGuarded ??= j;
      if (!g.firstByGuard.has(t.guard)) g.firstByGuard.set(t.guard, j);
    }
    if (deterministic !== undefined || overlap !== undefined)
      found.push({
        j,
        ...(deterministic !== undefined ? { deterministic } : {}),
        ...(overlap !== undefined ? { overlap } : {}),
      });
  }
  return found;
}

export const LIFECYCLE_RULES: readonly Rule<LifecycleInput>[] = [
  {
    code: 'lifecycle-reachable',
    severity: 'error',
    hint: 'No transition leads to this state from the initial one.',
    run(input, emit, tick) {
      const start = input.stateIndex.get(input.initial);
      const seen = new Uint8Array(input.states.length);
      const queue: number[] = [];
      if (start !== undefined) {
        seen[start] = 1;
        queue.push(start);
      }
      for (let q = 0; q < queue.length; q++) {
        if (tick()) return;
        for (const n of input.out[queue[q]!]!)
          if (seen[n] === 0) {
            seen[n] = 1;
            queue.push(n);
          }
      }
      for (let i = 0; i < seen.length; i++) if (seen[i] === 0) emit(`states[${i}]`);
    },
  },
  {
    code: 'lifecycle-no-dead-end',
    severity: 'error',
    hint: 'A non-final state needs an outgoing transition, or mark it final.',
    run(input, emit, tick) {
      for (let i = 0; i < input.states.length; i++) {
        if (tick()) return;
        if (input.states[i]!.type !== 'final' && input.out[i]!.length === 0) emit(`states[${i}]`);
      }
    },
  },
  {
    code: 'lifecycle-deterministic',
    severity: 'error',
    hint: 'Two transitions from this state have the same event and no guard.',
    run(input, emit, tick) {
      for (const f of sameEvent(input, tick))
        if (f.deterministic !== undefined)
          emit(`transitions[${f.j}]`, [`transitions[${f.deterministic}]`]);
    },
  },
  {
    code: 'lifecycle-guard-overlap',
    severity: 'warn',
    hint: 'Two transitions from this state have the same event and may both apply; make the guards distinct.',
    run(input, emit, tick) {
      for (const f of sameEvent(input, tick))
        if (f.overlap !== undefined) emit(`transitions[${f.j}]`, [`transitions[${f.overlap}]`]);
    },
  },
  {
    code: 'lifecycle-final-marked',
    severity: 'warn',
    hint: 'Mark at least one final state, or give noFinalReason.',
    run(input, emit) {
      if (input.noFinalReason !== undefined) return;
      if (!input.states.some((s) => s.type === 'final')) emit('states');
    },
  },
  {
    code: 'lifecycle-trigger-stated',
    severity: 'warn',
    audiences: ['business', 'external'],
    hint: 'Say who or what triggers the transition.',
    run(input, emit, tick) {
      for (let i = 0; i < input.transitions.length; i++) {
        if (tick()) return;
        if (input.transitions[i]!.by === undefined) emit(`transitions[${i}].by`);
      }
    },
  },
  {
    code: 'lifecycle-density',
    severity: 'warn',
    hint: 'More than this audience reads well; split the diagram (a business or external diagram may also switch to the engineer audience), or give densityReason if the size is deliberate.',
    run(input, emit) {
      if (input.densityReason !== undefined) return;
      const cap = DENSITY[input.audience];
      let counted = 0;
      for (const s of input.states) if (s.type !== 'choice') counted++;
      if (counted > cap.states) emit('states');
      if (input.transitions.length > cap.transitions) emit('transitions');
    },
  },
  {
    code: 'lifecycle-state-names',
    severity: 'info',
    hint: 'Name states as nouns or adjectives ("Paid"), not commands.',
    run(input, emit, tick) {
      for (let i = 0; i < input.states.length; i++) {
        if (tick()) return;
        if (VERBS.has(firstWord(input.states[i]!.label))) emit(`states[${i}].label`);
      }
    },
  },
  {
    code: 'lifecycle-spine-empty',
    severity: 'warn',
    hint: 'No happy-path transition leaves the initial state, so nothing is lined up; mark the main path with happy: true.',
    run(input, emit) {
      if (input.layout?.spine === true && input.plan.spine.length === 0) emit('layout.spine');
    },
  },
  {
    code: 'lifecycle-jump-fallback',
    severity: 'info',
    hint: 'Every way into this state is a jump; this one is drawn as a normal arrow so the state stays connected.',
    run(input, emit) {
      for (const i of input.plan.fallbacks)
        if (input.transitions[i]!.jump === true) emit(`transitions[${i}].jump`);
    },
  },
];

/** Counts of the spec (not of the lowered graph). */
export function lifecycleStats(spec: LifecycleSpec): {
  states: number;
  finals: number;
  choices: number;
  transitions: number;
} {
  let finals = 0;
  let choices = 0;
  for (const s of spec.states) {
    if (s.type === 'final') finals++;
    else if (s.type === 'choice') choices++;
  }
  return {
    states: spec.states.length,
    finals,
    choices,
    transitions: spec.transitions.length,
  };
}

/** The time slice the checks may use out of the call's remaining budget. */
export const CHECK_SLICE_MS = 250;

/** Run every rule and return counts, the first `limit` items and the total. `now` is injectable for tests. */
export function lifecycleChecks(
  spec: LifecycleSpec,
  limit: number,
  remainingMs: number,
  now: () => number = Date.now,
): Summary {
  const deadline = now() + Math.max(0, Math.min(CHECK_SLICE_MS, remainingMs));
  return summarize(runChecks(LIFECYCLE_RULES, prepare(spec), { deadline, now }), limit);
}
