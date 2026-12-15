/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures and readers for the "panels for lifecycle and graph" tests (contract:
// docs/knowledge/spec/panels-for-lifecycle-and-graph.md). Everything is written from the spec text; the placement oracle
// and the panel readers are those of the side-panels tests (side-panels.md, which this contract builds on).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { groupsWith, repo, small } from './draw.ts';
import { clone, dressed } from './schema-to-dressed-er.ts';
import { readable } from './state-machine-readability.ts';
import { attr, num, textsOf, type PanelBox } from './side-panels.ts';

export { clone, readable, repo, small };

/** The tag this item's branch was cut from (a branch may share a name: always name the ref in full). */
export const BASE_TAG = 'refs/tags/process-band-polish';
/** sha256 of JSON.stringify(listTools().tools) at BASE_TAG (the pin of the process-band-polish surface test). */
export const TOOLS_SHA = 'f619b187ac8a226d42df6e047aa6094b9a258219e87f1e5c36caad4284df6773';

export const SIX_KINDS = ['notes', 'keyvalue', 'table', 'checklist', 'legend', 'flow'] as const;

// ---------- flow panels (section 1) ---------------------------------------------------------------------------------

export const flow = (n = 3, extra: Record<string, unknown> = {}): any => ({
  kind: 'flow',
  steps: Array.from({ length: n }, (_, i) => ({ text: `Step ${i + 1}` })),
  ...extra,
});
/** The example of section 1, verbatim. */
export const accessFlow = (): any => ({
  kind: 'flow',
  title: 'Access approval',
  numbered: true,
  steps: [
    { text: 'Requester asks in the portal' },
    { text: 'Line manager approves', note: 'within 2 working days', color: 'blue' },
    { text: 'Data owner approves', note: 'only for confidential systems' },
    { text: 'Access granted', color: 'green' },
  ],
});

// ---------- fixtures (section 5) ------------------------------------------------------------------------------------

const fixture = (rel: string): any => {
  const file = join(repo, rel);
  if (!existsSync(file)) throw new Error(`missing fixture ${rel}`);
  return JSON.parse(readFileSync(file, 'utf8'));
};
export const transferPanels = (): any => fixture('test/fixtures/lifecycle/transfer-panels.json');
export const accessRulesFlow = (): any =>
  fixture('test/fixtures/comparison-matrix/access-rules-flow.json');

/** The two panels `schema.ledger.dressed-panels.svg` carries (section 5); text invented. */
export const ledgerPanels = (): any[] => [
  {
    kind: 'notes',
    title: 'Rules',
    numbered: true,
    items: [
      'The lines of an entry sum to zero.',
      'A statement line is matched at most once.',
      'A posted entry is never edited; a reversal is a new entry.',
    ],
  },
  {
    kind: 'keyvalue',
    title: 'Databases',
    items: [
      { key: 'ledger', value: 'accounts, journal entries and their lines' },
      { key: 'recon', value: 'bank statement lines, matches and exceptions' },
    ],
  },
];

/** The picture of `schema.ledger.dressed.svg` with its `draw.notes` moved into `draw.panels`. */
export function ledgerPanelsPicture(ir: any): any {
  const g = clone(ir);
  const at = (label: string) => {
    const n = g.nodes.find((x: any) => x.label === label);
    if (!n) throw new Error(`no table ${label}`);
    return n;
  };
  at('ledger.accounts').draw = { subtitle: 'chart of accounts' };
  at('ledger.entry_lines').draw = { subtitle: 'debits and credits', emphasis: 'highlight' };
  at('recon.matches').draw = { subtitle: 'one bank line to one ledger line' };
  return dressed(
    g,
    { numbers: true },
    {
      title: 'Ledger and bank reconciliation',
      takeaway:
        'Every bank statement line is matched to a ledger entry line or becomes an exception.',
      panels: ledgerPanels(),
    },
  );
}

// ---------- graphs --------------------------------------------------------------------------------------------------

/** Three nodes in a row in draw mode (a title), with the panels. */
export const withDrawPanels = (panels: unknown, draw: Record<string, unknown> = {}): any =>
  small({ draw: { title: 'Three parts', ...draw, panels } });

// ---------- paths ----------------------------------------------------------------------------------------------------

/**
 * A matcher for the issue path `draw.panels<tail>`. G1 writes `graph.draw.panels...` for render_graph and
 * `items[k].graph.draw.panels...` for a batch item, "as the batch prefixes today"; today's render_graph reports graph
 * schema issues as `draw...` without either prefix. Both forms are accepted here.
 */
export const atDraw = (tail = ''): RegExp =>
  new RegExp(`^(items\\[\\d+\\]\\.)?(graph\\.)?draw\\.panels${tail.replace(/[[\].]/g, '\\$&')}$`);

// ---------- output directory -----------------------------------------------------------------------------------------

export const outCount = (dir: string): number =>
  existsSync(dir) ? readdirSync(dir, { recursive: true }).length : 0;

// ---------- SVG: flow steps and arrows --------------------------------------------------------------------------------

const translate = (tag: string): [number, number] => {
  const m = /transform="translate\(\s*([-\d.]+)[\s,]+([-\d.]+)\s*\)"/.exec(tag);
  return m ? [Number(m[1]), Number(m[2])] : [0, 0];
};

export interface Step {
  html: string;
  rectTag: string;
  /** Step rectangle relative to the panel frame's own x and y. */
  x: number;
  y: number;
  w: number;
  h: number;
  texts: string[];
  textTags: string[];
}
/** The `<g class="flow-step">` elements of one drawn panel, in document order. */
export function stepsOf(box: PanelBox): Step[] {
  const fx = num(box.frameTag, 'x') || 0;
  const fy = num(box.frameTag, 'y') || 0;
  return groupsWith(box.html, 'flow-step').map((g) => {
    const [dx, dy] = translate(/<g\b[^>]*>/.exec(g.html)![0]);
    const rectTag = /<rect\b[^>]*>/.exec(g.html)?.[0] ?? '';
    return {
      html: g.html,
      rectTag,
      x: num(rectTag, 'x') + dx - fx,
      y: num(rectTag, 'y') + dy - fy,
      w: num(rectTag, 'width'),
      h: num(rectTag, 'height'),
      texts: textsOf(g.html),
      textTags: [...g.html.matchAll(/<text\b[^>]*>/g)].map((m) => m[0]),
    };
  });
}
/** Text without any whitespace: a wrapped text is several lines. */
export const squash = (s: string): string => s.replace(/\s+/g, '');

const low = (s: string | undefined): string => (s ?? '').toLowerCase();
/** Arrow heads (filled paths) and shafts (lines or unfilled paths) of the given colour in a panel. */
export function arrowsOf(box: PanelBox, edge: string): { heads: number; shafts: number } {
  const tags = [...box.html.matchAll(/<(path|line)\b[^>]*>/g)].map((m) => ({
    name: m[1]!,
    tag: m[0],
  }));
  const heads = tags.filter((t) => t.name === 'path' && low(attr(t.tag, 'fill')) === low(edge));
  const shafts = tags.filter(
    (t) => low(attr(t.tag, 'stroke')) === low(edge) && low(attr(t.tag, 'fill')) !== low(edge),
  );
  return { heads: heads.length, shafts: shafts.length };
}

/** Arrow, triangle, check and cross glyphs: the flow draws shapes, never these characters. */
export function glyphs(s: string): string[] {
  return [...s].filter((c) => {
    const n = c.codePointAt(0)!;
    return (
      (n >= 0x2190 && n <= 0x21ff) || (n >= 0x25a0 && n <= 0x27bf) || (n >= 0x2b00 && n <= 0x2bff)
    );
  });
}
