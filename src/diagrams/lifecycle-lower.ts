// Lowering of a lifecycle spec to a Graph IR with `draw` (docs/knowledge/spec/lifecycle.md section 2). Pure: spec in,
// plain IR out. Ids are the user's state ids (which cannot contain `@`), the one fixed node `@start` and the copy nodes
// `@jump:<from>:<to>` (state-machine-readability.md section 2); text from the spec reaches only labels and draw text,
// and is never used to build an id.
import type { ToneName } from '../ir/draw.ts';
import type { Panel } from '../ir/panels.ts';
import { planLifecycle } from './lifecycle-layout.ts';
import type { LifecycleSpec } from './lifecycle.ts';

export const START_ID = '@start';

export interface LoweredNode {
  id: string;
  label: string;
  kind: string;
  draw: {
    shape: string;
    badge?: string;
    subtitle?: string;
    description?: string;
    tone?: ToneName;
  };
}
export interface LoweredEdge {
  source: string;
  target: string;
  kind: string;
  label?: string;
  draw?: { style?: 'dashed' | 'thick'; spine?: true; tone?: 'warn' | 'bad' };
}
export interface LoweredGraph {
  version: 1;
  directed: true;
  nodes: LoweredNode[];
  edges: LoweredEdge[];
  provenance: { analyzer: string; version: string };
  draw: {
    title: string;
    takeaway?: string;
    notes?: { text: string; on?: string }[];
    legendLabels?: { key: string; label: string }[];
    panels?: Panel[];
  };
}

type Transition = LifecycleSpec['transitions'][number];

const SHAPES = { normal: 'rounded', final: 'bullseye', choice: 'diamond' } as const;

/** The happy path is a thick ink line with its own kind, never `emphasis` (the alert colour). */
const HAPPY_KIND = 'happy path';

/** The IR legend key each lifecycle legend item names (spec authored-kind-fixes A6). */
function legendKey(of: NonNullable<LifecycleSpec['legend']>[number]['of']): string {
  if (of === 'happy') return 'style:thick';
  if (of === 'timeout') return 'style:dashed';
  if (of === 'transition') return 'style:solid';
  return `tone:${of}`;
}

/** The label of one transition: only spec text joined with fixed punctuation, with at most one bracket group. */
function edgeLabel(t: Transition, engineer: boolean): string {
  let label: string;
  const parts: string[] = [];
  if (engineer) {
    label = t.event ?? '';
    if (t.guard !== undefined) label += `${label === '' ? '' : ' '}[${t.guard}]`;
    if (t.action !== undefined) label += `${label === '' ? '' : ' '}/ ${t.action}`;
  } else {
    // business and external: the event (or, from a choice state without one, the guard), then who triggers it
    label = t.event ?? t.guard ?? '';
    if (t.by !== undefined) parts.push(t.by);
  }
  if (t.after !== undefined) parts.push(`after ${t.after}`);
  if (parts.length > 0) label += `${label === '' ? '' : ' '}(${parts.join(', ')})`;
  return label;
}

/** A spine edge (state-machine-readability R15): thick, then `spine`, in that key order. */
const SPINE_DRAW = (): { style: 'thick'; spine: true } => ({ style: 'thick', spine: true });

export function lowerLifecycle(spec: LifecycleSpec): LoweredGraph {
  const engineer = spec.audience === 'engineer';
  const plan = planLifecycle(spec);
  const box = spec.layout?.finalShape === 'box';
  const toneArrows = spec.layout?.toneArrows === true;
  const onSpine = new Set<number>(plan.spine);
  const nodes: LoweredNode[] = [
    { id: START_ID, label: '', kind: 'start', draw: { shape: 'circle' } },
  ];
  for (const s of spec.states) {
    const type = s.type ?? 'normal';
    // W3: a box final is page-coloured (`neutral`) unless the state has a tone; the badge keeps it a final
    const boxed = box && type === 'final';
    nodes.push({
      id: s.id,
      label: s.label,
      kind: 'state',
      draw: {
        shape: boxed ? 'box' : SHAPES[type],
        ...(type === 'final' ? { badge: 'final' } : {}),
        ...(engineer && s.internalName !== undefined ? { subtitle: s.internalName } : {}),
        ...(s.description !== undefined ? { description: s.description } : {}),
        ...(boxed ? { tone: s.tone ?? 'neutral' } : s.tone !== undefined ? { tone: s.tone } : {}),
      },
    });
  }
  // R7-R9: copy nodes after the states, in order of their first transition; ids unique or an internal error
  const ids = new Set<string>();
  for (const n of nodes) ids.add(n.id);
  const stateOf = new Map<string, LifecycleSpec['states'][number]>();
  for (const s of spec.states) stateOf.set(s.id, s);
  for (const c of plan.copies) {
    const s = stateOf.get(c.to);
    if (s === undefined || ids.has(c.id)) throw new Error('lifecycle: copy node id is not unique');
    ids.add(c.id);
    const tone = s.tone !== undefined ? { tone: s.tone } : {};
    nodes.push(
      s.type === 'final'
        ? {
            id: c.id,
            label: s.label,
            kind: 'state',
            draw: box
              ? { shape: 'box', badge: 'final', tone: s.tone ?? 'neutral' }
              : { shape: 'bullseye', badge: 'final', ...tone },
          }
        : { id: c.id, label: `to ${s.label}`, kind: 'state', draw: { shape: 'pill', ...tone } },
    );
  }
  const happy = spec.transitions.some((t) => t.happy === true);
  const edges: LoweredEdge[] = [
    happy
      ? {
          source: START_ID,
          target: spec.initial,
          kind: HAPPY_KIND,
          draw: plan.spine.length > 0 ? SPINE_DRAW() : { style: 'thick' },
        }
      : { source: START_ID, target: spec.initial, kind: 'transition' },
  ];
  spec.transitions.forEach((t, i) => {
    const label = edgeLabel(t, engineer);
    const target = plan.targets[i]!;
    if (t.happy === true) {
      edges.push({
        source: t.from,
        target,
        kind: HAPPY_KIND,
        label,
        draw: onSpine.has(i) ? SPINE_DRAW() : { style: 'thick' },
      });
      return;
    }
    // W10: with toneArrows, an arrow into a warn or bad state (also when drawn to its copy) takes that tone
    const goal = toneArrows ? stateOf.get(t.to)?.tone : undefined;
    const tone = goal === 'warn' || goal === 'bad' ? goal : undefined;
    edges.push({
      source: t.from,
      target,
      kind: t.after !== undefined ? 'timeout' : 'transition',
      label,
      ...(t.after !== undefined || tone !== undefined
        ? {
            draw: {
              ...(t.after !== undefined ? { style: 'dashed' as const } : {}),
              ...(tone !== undefined ? { tone } : {}),
            },
          }
        : {}),
    });
  });
  return {
    version: 1,
    directed: true,
    nodes,
    edges,
    provenance: { analyzer: 'lifecycle', version: '1' },
    draw: {
      title: spec.title,
      ...(spec.takeaway !== undefined ? { takeaway: spec.takeaway } : {}),
      ...(spec.notes !== undefined
        ? {
            notes: spec.notes.map((n) => ({
              text: n.text,
              ...(n.on !== undefined ? { on: n.on } : {}),
            })),
          }
        : {}),
      ...(spec.legend !== undefined
        ? { legendLabels: spec.legend.map((l) => ({ key: legendKey(l.of), label: l.label })) }
        : {}),
      // side panels as given (the last key of draw); absent or empty adds no key, so the IR is today's
      ...(spec.panels !== undefined && spec.panels.length > 0 ? { panels: spec.panels } : {}),
    },
  };
}
