// Lowering of a lifecycle spec to a Graph IR with `draw` (docs/knowledge/spec/lifecycle.md section 2). Pure: spec in,
// plain IR out. Ids are the user's state ids (which cannot contain `@`) plus the one fixed node `@start`; text from the
// spec reaches only labels and draw text, and is never used to build an id.
import type { ToneName } from '../ir/draw.ts';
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
  draw?: { style: 'dashed' | 'thick' };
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

export function lowerLifecycle(spec: LifecycleSpec): LoweredGraph {
  const engineer = spec.audience === 'engineer';
  const nodes: LoweredNode[] = [
    { id: START_ID, label: '', kind: 'start', draw: { shape: 'circle' } },
  ];
  for (const s of spec.states) {
    const type = s.type ?? 'normal';
    nodes.push({
      id: s.id,
      label: s.label,
      kind: 'state',
      draw: {
        shape: SHAPES[type],
        ...(type === 'final' ? { badge: 'final' } : {}),
        ...(engineer && s.internalName !== undefined ? { subtitle: s.internalName } : {}),
        ...(s.description !== undefined ? { description: s.description } : {}),
        ...(s.tone !== undefined ? { tone: s.tone } : {}),
      },
    });
  }
  const happy = spec.transitions.some((t) => t.happy === true);
  const edges: LoweredEdge[] = [
    happy
      ? { source: START_ID, target: spec.initial, kind: HAPPY_KIND, draw: { style: 'thick' } }
      : { source: START_ID, target: spec.initial, kind: 'transition' },
  ];
  for (const t of spec.transitions) {
    const label = edgeLabel(t, engineer);
    if (t.happy === true) {
      edges.push({
        source: t.from,
        target: t.to,
        kind: HAPPY_KIND,
        label,
        draw: { style: 'thick' },
      });
      continue;
    }
    edges.push({
      source: t.from,
      target: t.to,
      kind: t.after !== undefined ? 'timeout' : 'transition',
      label,
      ...(t.after !== undefined ? { draw: { style: 'dashed' as const } } : {}),
    });
  }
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
    },
  };
}
