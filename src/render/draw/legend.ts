// The generated legend: what is drawn, read from the model (spec: docs/knowledge/spec/draw.md, "Frame").
// Fixed order; an entry exists only when its condition holds. Pure; worker-safe.
import type { Model } from '../model.ts';
import { fillFor } from '../theme.ts';
import type { DashKind, EdgeStyle } from './tokens.ts';

export const LEGEND_CAP = 12;

export type LegendSample =
  | {
      t: 'line';
      stroke: 'edge' | 'unresolved' | 'highlight' | 'muted';
      dash: DashKind;
      thick: boolean;
    }
  | { t: 'swatch'; fill: string }
  | { t: 'step' }
  | { t: 'none' };

export interface LegendEntry {
  /** `unresolved`, `style:<s>`, `emphasis:highlight`, `emphasis:muted`, `step`, `kind:<i>`, `more`. */
  key: string;
  sample: LegendSample;
  /** Raw text; cleaned and wrapped when drawn. */
  label: string;
}

const byUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const STYLES: EdgeStyle[] = ['solid', 'dashed', 'dotted', 'thick'];
const DASH_OF: Record<EdgeStyle, DashKind> = {
  solid: 'none',
  dashed: 'dashed',
  dotted: 'dotted',
  thick: 'none',
};

export function buildLegend(
  m: Pick<Model, 'theme' | 'nodes' | 'edges'>,
  none: boolean,
  allKinds: string[],
): LegendEntry[] {
  const out: LegendEntry[] = [];
  const unresolved = m.nodes.some((n) => n.unresolved) || m.edges.some((e) => e.unresolved);
  if (unresolved)
    out.push({
      key: 'unresolved',
      sample: { t: 'line', stroke: 'unresolved', dash: 'unresolved', thick: false },
      label: 'unresolved',
    });
  if (none) return out;

  // edge styles: resolved edges only, and only when there is something to tell apart
  const kindsByStyle = new Map<EdgeStyle, Set<string>>();
  for (const e of m.edges) {
    if (e.unresolved) continue;
    const s = e.style ?? 'solid';
    let set = kindsByStyle.get(s);
    if (!set) kindsByStyle.set(s, (set = new Set()));
    if (e.kind) set.add(e.kind);
  }
  if (kindsByStyle.size >= 2)
    for (const s of STYLES) {
      const set = kindsByStyle.get(s);
      if (!set) continue;
      const kinds = [...set].sort(byUnit);
      const label =
        kinds.length === 0
          ? `${s} line`
          : kinds.slice(0, 3).join(', ') + (kinds.length > 3 ? ` +${kinds.length - 3}` : '');
      out.push({
        key: `style:${s}`,
        sample: { t: 'line', stroke: 'edge', dash: DASH_OF[s], thick: s === 'thick' },
        label,
      });
    }

  if (
    m.nodes.some((n) => n.emphasis === 'highlight') ||
    m.edges.some((e) => e.emphasis === 'highlight')
  )
    out.push({
      key: 'emphasis:highlight',
      sample: { t: 'line', stroke: 'highlight', dash: 'none', thick: false },
      label: 'highlighted',
    });
  if (m.nodes.some((n) => n.emphasis === 'muted') || m.edges.some((e) => e.emphasis === 'muted'))
    out.push({
      key: 'emphasis:muted',
      sample: { t: 'line', stroke: 'muted', dash: 'none', thick: false },
      label: 'muted',
    });
  if (m.edges.some((e) => e.step !== undefined))
    out.push({ key: 'step', sample: { t: 'step' }, label: 'step order' });

  const kinds = [
    ...new Set(
      m.nodes.flatMap((n) =>
        n.kind !== undefined && !n.unresolved && n.emphasis !== 'muted' ? [n.kind] : [],
      ),
    ),
  ].sort(byUnit);
  if (kinds.length >= 2)
    kinds.forEach((k, i) =>
      out.push({
        key: `kind:${i}`,
        sample: { t: 'swatch', fill: fillFor(m.theme, k, allKinds) },
        label: k,
      }),
    );
  return out;
}

/** The first `LEGEND_CAP` entries, then one "+N more" element for the rest (`unresolved` comes first, so it stays). */
export function capLegend(all: LegendEntry[]): LegendEntry[] {
  if (all.length <= LEGEND_CAP) return all;
  return [
    ...all.slice(0, LEGEND_CAP),
    { key: 'more', sample: { t: 'none' }, label: `+${all.length - LEGEND_CAP} more` },
  ];
}
