// The generated legend: what is drawn, read from the model (spec: docs/knowledge/spec/draw.md, "Frame").
// Fixed order; an entry exists only when its condition holds. Pure; worker-safe.
import type { EndName, ToneName } from '../../ir/draw.ts';
import { END_NAMES, ROLE_NAMES, TONE_NAMES } from '../../ir/draw.ts';
import type { Model } from '../model.ts';
import { paint, stableKindFill } from '../theme.ts';
import { VIS_GLYPH, VIS_ORDER } from './compartments.ts';
import { END_WORDS } from './ends.ts';
import {
  isStartDot,
  roleFill,
  roleSlot,
  rolesOfSlot,
  toneFill,
  toneLetter,
  toneText,
  toneWords,
} from './marks.ts';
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
  /** A swatch of a tone with its mark letter and the colour of that letter. */
  | { t: 'tone'; fill: string; mark: string; text: string }
  /** A line with an end drawn at its right end. */
  | { t: 'end'; end: EndName }
  | { t: 'none' };

export interface LegendEntry {
  /** `unresolved`, `style:<s>`, `emphasis:highlight`, `emphasis:muted`, `step`, `tone:<Tone>`, `role:<Role>`, `end:<End>`, `vis`, `kind:<i>`, `more`. */
  key: string;
  sample: LegendSample;
  /** Raw text; cleaned and wrapped when drawn. */
  label: string;
  /** The author's words (`draw.legendLabels`): drawn up to the text width, like `vis`, not cut at the short cap. */
  authored?: true;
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

  // shape mode (spec shapes-and-ends "Legend"): tones, roles and ends, in this order, before the kinds
  const tk = m.theme.tokens;
  const tones = new Set<ToneName>();
  for (const n of m.nodes) if (n.tone !== undefined) tones.add(n.tone);
  for (const tone of TONE_NAMES) {
    const letter = toneLetter(tone);
    if (!tones.has(tone) || letter === undefined) continue;
    out.push({
      key: `tone:${tone}`,
      sample: {
        t: 'tone',
        fill: paint(toneFill(tk, tone)),
        mark: letter,
        text: toneText(tk, tone),
      },
      label: toneWords(tone),
    });
  }
  // a role is named when a resolved, non-muted, untoned node shows its fill; roles of one slot share one entry
  const shown = new Set<number>();
  const roles = new Set<string>();
  for (const n of m.nodes)
    if (n.role !== undefined && n.tone === undefined && !n.unresolved && n.emphasis !== 'muted') {
      roles.add(n.role);
      shown.add(roleSlot(n.role));
    }
  const roleEntries = [...shown]
    .map((slot) => rolesOfSlot(slot).filter((r) => roles.has(r)))
    .sort((a, b) => ROLE_NAMES.indexOf(a[0]!) - ROLE_NAMES.indexOf(b[0]!));
  for (const group of roleEntries)
    out.push({
      key: `role:${group[0]}`,
      sample: { t: 'swatch', fill: paint(roleFill(tk, group[0]!)) },
      label: group.join(', '),
    });
  const endsUsed = new Set<EndName>();
  for (const e of m.edges) {
    if (e.head !== undefined) endsUsed.add(e.head);
    if (e.tail !== undefined) endsUsed.add(e.tail);
  }
  for (const end of END_NAMES) {
    const words = END_WORDS.get(end);
    if (endsUsed.has(end) && words !== undefined)
      out.push({ key: `end:${end}`, sample: { t: 'end', end }, label: words });
  }

  // member rows: the visibility glyphs drawn, when at least one is not `public`
  const visUsed = new Set<string>();
  for (const nd of m.nodes) for (const v of nd.compartments?.vis ?? []) visUsed.add(v);
  if ([...visUsed].some((v) => v !== 'public'))
    out.push({
      key: 'vis',
      sample: { t: 'none' },
      label: VIS_ORDER.filter((v) => visUsed.has(v))
        .map((v) => `${VIS_GLYPH[v]} ${v}`)
        .join(', '),
    });

  // kind entries count only the nodes whose fill shows their kind (no tone, no role, not a start dot)
  const kinds = [
    ...new Set(
      m.nodes.flatMap((n) =>
        n.kind !== undefined &&
        !n.unresolved &&
        n.emphasis !== 'muted' &&
        n.tone === undefined &&
        n.role === undefined &&
        !isStartDot(n)
          ? [n.kind]
          : [],
      ),
    ),
  ].sort(byUnit);
  if (kinds.length >= 2)
    kinds.forEach((k, i) =>
      out.push({
        key: `kind:${i}`,
        sample: { t: 'swatch', fill: stableKindFill(m.theme, k) },
        label: k,
      }),
    );
  return out;
}

/** The author's words (`draw.legendLabels`) in place of the generated ones, by entry key; order and samples kept. */
export function labelLegend(
  all: LegendEntry[],
  labels: readonly { key: string; label: string }[] | undefined,
): LegendEntry[] {
  if (!labels?.length) return all;
  const byKey = new Map<string, string>();
  for (const l of labels) if (!byKey.has(l.key)) byKey.set(l.key, l.label);
  return all.map((e) => {
    const label = byKey.get(e.key);
    return label === undefined ? e : { ...e, label, authored: true as const };
  });
}

/** The first `LEGEND_CAP` entries, then one "+N more" element for the rest (`unresolved` comes first, so it stays). */
export function capLegend(all: LegendEntry[]): LegendEntry[] {
  if (all.length <= LEGEND_CAP) return all;
  return [
    ...all.slice(0, LEGEND_CAP),
    { key: 'more', sample: { t: 'none' }, label: `+${all.length - LEGEND_CAP} more` },
  ];
}
