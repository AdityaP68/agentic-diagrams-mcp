// Process kind (BPMN essentials in lanes): the strict spec, the raw pre-check that refuses over-cap input before zod
// walks it, the cross-reference and type-gated rules, and the too-wide refusal. The spec is lowered to a canvas spec
// (`process-lower.ts`) and drawn by the canvas worker; it never draws here. Contract: docs/knowledge/spec/process.md.
// Pure and worker-safe.
import { z } from 'zod';
import { safeKey } from './canvas.ts';
import {
  addIssue,
  issuesFromZod,
  label,
  list,
  pathStr,
  rawLimits,
  type Issue,
  type Parsed,
} from './common.ts';
import { PanelsSchema } from './panels.ts';
import { MAX_PROCESS_COLUMNS, placeProcess } from './process-lower.ts';

export const PROCESS_ID = 'process';
export const MAX_LANES = 12;
export const MAX_NODES = 60;
export const MAX_FLOWS = 120;
/** A boundary event's label shares an arrow label with `after` and `continues` (80 code points in all). */
const MAX_BOUNDARY_LABEL = 36;
const MAX_LABEL = 60;

export const NODE_TYPES = [
  'start',
  'end',
  'task',
  'user-task',
  'system-task',
  'subprocess',
  'xor',
  'and',
  'timer',
  'message',
  'error',
  'queue',
] as const;
export type NodeType = (typeof NODE_TYPES)[number];
export const TASK_TYPES: ReadonlySet<NodeType> = new Set([
  'task',
  'user-task',
  'system-task',
  'subprocess',
]);
export const EVENT_TYPES: ReadonlySet<NodeType> = new Set(['timer', 'message', 'error']);

const ID_RE = /^[A-Za-z0-9_-]{1,56}$/;
const Id = z.string().regex(ID_RE, 'must match ^[A-Za-z0-9_-]{1,56}$');

const Lane = z.strictObject({
  id: Id,
  label: label(40),
  kind: z.enum(['role', 'system']).optional(),
});

const Node = z.strictObject({
  id: Id,
  lane: Id,
  type: z.enum(NODE_TYPES),
  label: label(MAX_LABEL).optional(),
  attachedTo: Id.optional(),
  interrupting: z.boolean().optional(),
  after: label(24).optional(),
  sla: label(40).optional(),
  outcome: z.enum(['success', 'failure', 'neutral']).optional(),
  question: label(80).optional(),
});
type RawNode = z.infer<typeof Node>;

const Flow = z.strictObject({
  from: Id,
  to: Id,
  label: label(60).optional(),
  kind: z.enum(['sequence', 'message', 'rework']).optional(),
});

/** Fields only some node types may carry. */
const GATED: readonly [keyof RawNode, (t: NodeType) => boolean, string][] = [
  ['attachedTo', (t) => EVENT_TYPES.has(t), 'only a timer, message or error event'],
  ['interrupting', (t) => EVENT_TYPES.has(t), 'only a boundary event'],
  ['after', (t) => t === 'timer', 'only a timer'],
  ['sla', (t) => TASK_TYPES.has(t), 'only a task or subprocess'],
  ['outcome', (t) => t === 'end', 'only an end'],
  ['question', (t) => t === 'xor', 'only an xor gateway'],
];

/** Wrap into bands of lanes until the estimated width:height is at most `maxAspect` (png-scale contract 3). */
const Layout = z.strictObject({
  maxAspect: z.number().finite().min(1).max(6),
});

const isBoundaryEvent = (n: RawNode): boolean =>
  n.attachedTo !== undefined && EVENT_TYPES.has(n.type);

export const ProcessSchema = z
  .strictObject({
    title: label(120),
    takeaway: label(160).optional(),
    audience: z.enum(['business', 'engineer', 'ops']).default('business'),
    lanes: list(Lane, MAX_LANES, 1),
    nodes: list(Node, MAX_NODES, 1),
    flows: list(Flow, MAX_FLOWS),
    panels: PanelsSchema.optional(),
    layout: Layout.optional(),
  })
  .superRefine((spec, ctx) => {
    // one id namespace over lanes (first) and nodes: the later element of a clash is reported
    const seen = new Set<string>();
    for (const [key, items] of [
      ['lanes', spec.lanes],
      ['nodes', spec.nodes],
    ] as const)
      items.forEach((x, i) => {
        if (seen.has(x.id)) addIssue(ctx, [key, i, 'id'], 'duplicate id');
        seen.add(x.id);
      });
    const lanes = new Set(spec.lanes.map((l) => l.id));
    const index = new Map<string, number>();
    spec.nodes.forEach((n, i) => {
      if (!index.has(n.id)) index.set(n.id, i);
    });
    // a value that already failed the id pattern has its one issue; it is not also reported as unknown
    const nodeOf = (id: string): RawNode | undefined => {
      const i = index.get(id);
      return i === undefined ? undefined : spec.nodes[i];
    };

    spec.nodes.forEach((n, i) => {
      if (!lanes.has(n.lane) && ID_RE.test(n.lane))
        addIssue(ctx, ['nodes', i, 'lane'], 'must be the id of a lane');
      if (n.type === 'and') {
        if (n.label !== undefined)
          addIssue(ctx, ['nodes', i, 'label'], 'an and gateway has no label (it is drawn as +)');
      } else if (n.label === undefined)
        addIssue(ctx, ['nodes', i, 'label'], 'a label is required for this node type');
      for (const [field, allowed, who] of GATED)
        if (n[field] !== undefined && !allowed(n.type))
          addIssue(ctx, ['nodes', i, field], `${who} may have this field`);
      if (n.interrupting !== undefined && EVENT_TYPES.has(n.type) && n.attachedTo === undefined)
        addIssue(ctx, ['nodes', i, 'interrupting'], 'only a boundary event may have this field');
      if (!isBoundaryEvent(n)) return;
      const length = n.label === undefined ? 0 : [...n.label].length;
      if (length > MAX_BOUNDARY_LABEL && length <= MAX_LABEL)
        addIssue(
          ctx,
          ['nodes', i, 'label'],
          `a boundary event label is at most ${MAX_BOUNDARY_LABEL} characters`,
        );
      const host = nodeOf(n.attachedTo!);
      if (host === undefined || !TASK_TYPES.has(host.type)) {
        if (ID_RE.test(n.attachedTo!))
          addIssue(ctx, ['nodes', i, 'attachedTo'], 'must be the id of a task or subprocess');
      } else if (host.lane !== n.lane && lanes.has(n.lane))
        addIssue(ctx, ['nodes', i, 'lane'], 'must be the lane of the task it is attached to');
    });

    const leaving = new Set<string>();
    spec.flows.forEach((f, j) => {
      const from = nodeOf(f.from);
      const to = nodeOf(f.to);
      if (from === undefined && ID_RE.test(f.from))
        addIssue(ctx, ['flows', j, 'from'], 'must be the id of a node');
      if (to === undefined && ID_RE.test(f.to))
        addIssue(ctx, ['flows', j, 'to'], 'must be the id of a node');
      if (to !== undefined && (to.type === 'start' || isBoundaryEvent(to)))
        addIssue(ctx, ['flows', j, 'to'], 'a start or a boundary event has no incoming flow');
      if (from === undefined) return;
      if (from.type === 'end' || (from.type === 'error' && from.attachedTo === undefined))
        addIssue(ctx, ['flows', j, 'from'], 'an end has no outgoing flow');
      if (!isBoundaryEvent(from)) return;
      if (leaving.has(from.id)) {
        addIssue(ctx, ['flows', j, 'from'], 'a boundary event has exactly one outgoing flow');
        return;
      }
      leaving.add(from.id);
      if (f.kind !== undefined && f.kind !== 'sequence')
        addIssue(ctx, ['flows', j, 'kind'], 'the flow of a boundary event is a sequence flow');
      if (f.label !== undefined)
        addIssue(ctx, ['flows', j, 'label'], 'no label here: the boundary event names this path');
    });
    spec.nodes.forEach((n, i) => {
      if (isBoundaryEvent(n) && !leaving.has(n.id))
        addIssue(ctx, ['nodes', i], 'a boundary event needs its one outgoing flow');
    });
  });

export type ProcessSpec = z.infer<typeof ProcessSchema>;
export type ProcessNode = ProcessSpec['nodes'][number];

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const CAPS: readonly [string, number][] = [
  ['lanes', MAX_LANES],
  ['nodes', MAX_NODES],
  ['flows', MAX_FLOWS],
];

/** Over-cap arrays are refused on the raw object with exactly one issue (the first in a fixed order), before zod. */
function preCheck(input: unknown): Issue | undefined {
  if (!isPlain(input)) return undefined;
  for (const [key, max] of CAPS) {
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

/** The raw guard, the array pre-check, the strict schema, then the column placement (too wide is refused). */
export function parseProcess(input: unknown): Parsed<ProcessSpec> {
  const lim = rawLimits(input);
  if (lim) return { ok: false, issues: [lim] };
  const pre = preCheck(input);
  if (pre) return { ok: false, issues: [pre] };
  const r = ProcessSchema.safeParse(input);
  if (!r.success) {
    const error = r.error;
    // an unknown key is named only when it is a plain identifier; zod's own text would quote it
    const issues = issuesFromZod(error, input, ProcessSchema).map((issue, k) => {
      const z0 = error.issues[k];
      if (z0?.code !== 'unrecognized_keys' || !z0.keys[0]) return issue;
      const key = safeKey(z0.keys[0]);
      return {
        ...issue,
        path: z0.path.length ? `${pathStr(z0.path)}.${key}` : key,
        expected: 'a key of this object',
      };
    });
    return { ok: false, issues: issues.slice(0, 50) };
  }
  if (!placeProcess(r.data))
    return {
      ok: false,
      issues: [
        {
          path: 'nodes',
          expected: `<= ${MAX_PROCESS_COLUMNS} columns`,
          got: `more than ${MAX_PROCESS_COLUMNS} columns`,
          hint: 'split the process: put a part in a subprocess',
        },
      ],
    };
  return { ok: true, spec: r.data };
}
