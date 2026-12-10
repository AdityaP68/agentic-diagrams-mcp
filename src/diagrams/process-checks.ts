// Live checks of the process kind (docs/knowledge/spec/process.md sections 4 and 8), run by the shared check engine
// over one prepared input. The adjacency is built once; every rule is linear except the parallel join, which is one
// breadth-first pass per split. A rule reports only paths built from numeric indexes: no value of the spec reaches a
// finding. `process-step-in-one-lane` is enforced by the schema and has no rule here.
import {
  runChecks,
  summarize,
  type CheckInput,
  type Finding,
  type Rule,
  type Summary,
} from '../checks/engine.ts';
import { placeProcess } from './process-lower.ts';
import { TASK_TYPES, type ProcessSpec } from './process.ts';

interface ProcessInput extends CheckInput {
  spec: ProcessSpec;
  /** Flow graph per node index: sequence and rework flows, plus each host to its boundary events. */
  graph: readonly (readonly number[])[];
  /** The same graph with every link turned round. */
  reverse: readonly (readonly number[])[];
  /** `graph` plus one link per message flow: walked only by `process-end-reachable`. */
  reachGraph: readonly (readonly number[])[];
  /** `reachGraph` with every link turned round. */
  reachReverse: readonly (readonly number[])[];
  /** Per node index: the indexes of its outgoing sequence and rework flows, in flow order. */
  leaving: readonly (readonly number[])[];
  /** Per node index: the number of incoming sequence and rework flows. */
  arriving: readonly number[];
  /** Indexes of the nodes that have a timer boundary event. */
  timed: ReadonlySet<number>;
}

function prepare(spec: ProcessSpec): ProcessInput {
  const index = new Map<string, number>();
  spec.nodes.forEach((n, i) => index.set(n.id, i));
  const graph: number[][] = spec.nodes.map(() => []);
  const reverse: number[][] = spec.nodes.map(() => []);
  const messages: [number, number][] = [];
  const leaving: number[][] = spec.nodes.map(() => []);
  const arriving = spec.nodes.map(() => 0);
  const timed = new Set<number>();
  const link = (a: number, b: number): void => {
    graph[a]!.push(b);
    reverse[b]!.push(a);
  };
  spec.flows.forEach((f, j) => {
    const from = index.get(f.from)!;
    const to = index.get(f.to)!;
    if (f.kind === 'message') {
      messages.push([from, to]);
      return;
    }
    link(from, to);
    leaving[from]!.push(j);
    arriving[to]!++;
  });
  spec.nodes.forEach((n, i) => {
    if (n.attachedTo === undefined) return;
    const host = index.get(n.attachedTo)!;
    link(host, i);
    if (n.type === 'timer') timed.add(host);
  });
  // a message is how work reaches another lane: it counts for reachability only (spec P1)
  const reachGraph = graph.map((out) => [...out]);
  const reachReverse = reverse.map((into) => [...into]);
  for (const [from, to] of messages) {
    reachGraph[from]!.push(to);
    reachReverse[to]!.push(from);
  }
  return {
    spec,
    audience: spec.audience,
    graph,
    reverse,
    reachGraph,
    reachReverse,
    leaving,
    arriving,
    timed,
  };
}

/** Every node reached from `from` (those included) by one breadth-first pass. */
function reach(
  from: readonly number[],
  graph: ProcessInput['graph'],
  tick: () => boolean,
): Set<number> {
  const seen = new Set<number>(from);
  const queue = [...seen];
  for (let q = 0; q < queue.length; q++) {
    if (tick()) break;
    for (const next of graph[queue[q]!]!)
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
  }
  return seen;
}

/** Node indexes of the starts and of the ends (an unattached error is an end). */
function terminals(spec: ProcessSpec): { starts: number[]; ends: number[] } {
  const starts: number[] = [];
  const ends: number[] = [];
  spec.nodes.forEach((n, i) => {
    if (n.type === 'start') starts.push(i);
    if (n.type === 'end' || (n.type === 'error' && n.attachedTo === undefined)) ends.push(i);
  });
  return { starts, ends };
}

const SLOW_NOUN = /(?:tion|sion|ment|ance|ence|ing)$/;

/** True for a label of one word, or one whose first word reads as a noun ("Validation of request"). */
function notVerbObject(text: string): boolean {
  const trimmed = text.trim();
  if (!/\s/.test(trimmed)) return true;
  const first = /^[A-Za-z]*/.exec(trimmed)![0].toLowerCase();
  return first.length >= 6 && SLOW_NOUN.test(first);
}

const PROCESS_RULES: readonly Rule<ProcessInput>[] = [
  {
    code: 'process-has-start-end',
    severity: 'error',
    hint: 'Add a start event and at least one end event.',
    run(input, emit) {
      const { starts, ends } = terminals(input.spec);
      if (starts.length === 0 || ends.length === 0) emit('nodes');
    },
  },
  {
    code: 'process-end-reachable',
    severity: 'error',
    hint: 'This node is not on a path from a start to an end.',
    run(input, emit, tick) {
      const { starts, ends } = terminals(input.spec);
      if (starts.length === 0 || ends.length === 0) return;
      const fromStart = reach(starts, input.reachGraph, tick);
      const toEnd = reach(ends, input.reachReverse, tick);
      for (let i = 0; i < input.spec.nodes.length; i++) {
        if (tick()) return;
        if (!fromStart.has(i) || !toEnd.has(i)) emit(`nodes[${i}]`);
      }
    },
  },
  {
    code: 'process-gateway-labelled',
    severity: 'warn',
    hint: 'Give the gateway a question and each outgoing flow a distinct label.',
    run(input, emit, tick) {
      for (let i = 0; i < input.spec.nodes.length; i++) {
        const node = input.spec.nodes[i]!;
        const out = input.leaving[i]!;
        if (node.type !== 'xor' || out.length < 2) continue;
        if (node.question === undefined) emit(`nodes[${i}].question`);
        const labels = new Set<string>();
        for (const j of out) {
          if (tick()) return;
          const text = input.spec.flows[j]!.label;
          if (text === undefined || labels.has(text)) emit(`flows[${j}].label`);
          else labels.add(text);
        }
      }
    },
  },
  {
    code: 'process-parallel-joined',
    severity: 'warn',
    hint: 'Join each parallel split with a parallel join.',
    run(input, emit, tick) {
      for (let i = 0; i < input.spec.nodes.length; i++) {
        if (tick()) return;
        if (input.spec.nodes[i]!.type !== 'and' || input.leaving[i]!.length < 2) continue;
        // the search starts at the successors: the split counts only when a cycle leads back to it
        const joined = [...reach(input.graph[i]!, input.graph, tick)].some(
          (k) => input.spec.nodes[k]!.type === 'and' && input.arriving[k]! >= 2,
        );
        // a search cut short by the deadline proves nothing
        if (tick()) return;
        if (!joined) emit(`nodes[${i}]`);
      }
    },
  },
  {
    code: 'process-step-verb-object',
    severity: 'warn',
    hint: 'Write tasks as verb plus object ("Approve request").',
    run(input, emit, tick) {
      for (let i = 0; i < input.spec.nodes.length; i++) {
        if (tick()) return;
        const node = input.spec.nodes[i]!;
        if (TASK_TYPES.has(node.type) && notVerbObject(node.label!)) emit(`nodes[${i}].label`);
      }
    },
  },
  {
    code: 'process-timer-catching',
    severity: 'error',
    hint: 'Timers wait (boundary or intermediate catch); they do not throw.',
    run(input, emit, tick) {
      for (let i = 0; i < input.spec.nodes.length; i++) {
        if (tick()) return;
        const node = input.spec.nodes[i]!;
        if (node.type === 'timer' && node.attachedTo === undefined && input.arriving[i] === 0)
          emit(`nodes[${i}]`);
      }
    },
  },
  {
    code: 'process-wait-has-sla',
    severity: 'warn',
    audiences: ['ops'],
    hint: 'Give each user task an SLA or a timer boundary event.',
    run(input, emit, tick) {
      for (let i = 0; i < input.spec.nodes.length; i++) {
        if (tick()) return;
        const node = input.spec.nodes[i]!;
        if (node.type === 'user-task' && node.sla === undefined && !input.timed.has(i))
          emit(`nodes[${i}].sla`);
      }
    },
  },
];

/** The time slice the checks may use out of the call's remaining budget. */
const CHECK_SLICE_MS = 250;

export interface ProcessCheckOptions {
  deadline?: number;
  now?: () => number;
}

/** Findings in emission order; without options there is no deadline. */
export function processChecks(spec: ProcessSpec, opts?: ProcessCheckOptions): Finding[] {
  return runChecks(PROCESS_RULES, prepare(spec), {
    deadline: opts?.deadline ?? Infinity,
    ...(opts?.now ? { now: opts.now } : {}),
    cap: 2 * spec.nodes.length + spec.flows.length + spec.lanes.length + 2,
  });
}

/** The deadline of one call's checks: the slice, or less when the call has less left. */
export const checkDeadline = (remainingMs: number): number =>
  Date.now() + Math.max(0, Math.min(CHECK_SLICE_MS, remainingMs));

/** Counts, the first `limit` items and the total, as `validate_diagram` reports them. */
export function processSummary(spec: ProcessSpec, limit: number, remainingMs: number): Summary {
  return summarize(processChecks(spec, { deadline: checkDeadline(remainingMs) }), limit);
}

/** Counts of the spec (not of the lowered canvas); `nodes` counts boundary events too. */
export function processStats(spec: ProcessSpec): {
  lanes: number;
  nodes: number;
  flows: number;
  boundaryEvents: number;
  columns: number;
} {
  let boundaryEvents = 0;
  for (const n of spec.nodes) if (n.attachedTo !== undefined) boundaryEvents++;
  return {
    lanes: spec.lanes.length,
    nodes: spec.nodes.length,
    flows: spec.flows.length,
    boundaryEvents,
    columns: placeProcess(spec)!.columns,
  };
}
