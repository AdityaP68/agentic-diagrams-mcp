/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared hosts, exact texts and readers for the guide-and-validate-text tests (contract:
// docs/knowledge/spec/guide-and-validate-text.md). Written from the spec only: CHAIN, SEQ, MATRIX and W(n) are the
// spec's hosts, G1-G6 are copied byte for byte from its fenced blocks (a test also re-reads them from the spec file).
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { clone, sortedFindings } from './lifecycle.ts';

export { clone };

export const repo = resolve(import.meta.dirname, '../..');
export const read = (rel: string): string => readFileSync(join(repo, rel), 'utf8');
export const SPEC_FILE = 'docs/knowledge/spec/guide-and-validate-text.md';
export const SYNTAX = 'docs/knowledge/syntax';

// ---------- exact texts (spec, "Exact texts") ------------------------------------------------------------------------

export const G1 =
  '- Column order comes from `sequence` flows only: a node sits one column right of the furthest node with a sequence flow into it. `message` and `rework` flows never move a node, so a node reached only by a message goes to the first free column of its lane. To put a step after another, connect them with a `sequence` flow; there is no other ordering key.';
export const G2 =
  '`validate_diagram` reports `bands`, `links` and `linkFlows` (the flow index of each pair of link circles, link 1 first) without drawing; the crossing count comes only from `render_diagram`, because it needs the drawn routes.';
export const G3 =
  '- A key-value `key` gets one line of at most 160 px (13 px text; 12 px less on a colour chip) and a panel `title` one line of the panel width (at most 420 px with padding); `validate_diagram` reports every panel text that will be cut as a `text-cut` warning at its path, such as `panels[1].items[0].key`.';
export const G4 =
  "`validate_diagram` also reports a cut `pairs.title` (3 lines at the pairs panel width) as `text-cut`; the page `title` and `takeaway` depend on the drawn width and are counted only in the render's `stats.truncatedLabels`.";
export const G5 =
  'Dressing a saved IR: to add a title, notes, member rows, key marks, crow\'s-foot ends, domain colours or `1` / `0..*` numbers to a saved `analyze_schema` (`er-diagram`), `analyze_infra` or `analyze_types` IR, put `"draw": { "dress": {} }` in it and draw it with `render_graph`. The format is the paragraph "Dressing a saved analyzer IR" of the Graph IR guide: call `diagram_catalog` with `type: "component-diagram"`.';
export const G6 =
  'This text is wider than the space the renderer gives it and will be cut with an ellipsis; shorten it.';

/** The fenced `text` blocks of the spec, in order (G1..G6). */
export function specBlocks(): string[] {
  const md = read(SPEC_FILE);
  return [...md.matchAll(/```text\n([\s\S]*?)\n```/g)].map((m) => m[1]!);
}

// ---------- hosts (spec, "Hosts") -----------------------------------------------------------------------------------

/** W(n): the letter W repeated n times. */
export const W = (n: number): string => 'W'.repeat(n);
/** Built from code points: a write hook rewrites unicode escapes in literals. */
export const cp = (...n: number[]): string => String.fromCodePoint(...n);

/** CHAIN(c, a): start, t1..tc, end in lane `a`; flow k joins node k to node k+1; `layout.maxAspect` a when given. */
export function chain(c: number, a?: number): any {
  const nodes: any[] = [
    { id: 's', lane: 'a', type: 'start', label: 'Start' },
    ...Array.from({ length: c }, (_, i) => ({
      id: `t${i + 1}`,
      lane: 'a',
      type: 'task',
      label: `Do step ${i + 1}`,
    })),
    { id: 'e', lane: 'a', type: 'end', label: 'Done' },
  ];
  const flows = nodes.slice(1).map((n, k) => ({ from: nodes[k].id, to: n.id }));
  return {
    title: 'Chain',
    lanes: [{ id: 'a', label: 'Team' }],
    nodes,
    flows,
    ...(a === undefined ? {} : { layout: { maxAspect: a } }),
  };
}

/** The first fenced json block of a syntax guide, parsed. */
export function firstJson(guide: string): any {
  const m = /```json\n([\s\S]*?)\n```/.exec(read(`${SYNTAX}/${guide}.md`));
  if (!m) throw new Error(`no json fence in ${guide}.md`);
  return JSON.parse(m[1]!);
}
/** The panels example of a guide's `## Panels` section (a `"panels": [...]` fragment), parsed. */
export function guidePanels(guide: string): any[] {
  const md = read(`${SYNTAX}/${guide}.md`);
  const at = md.indexOf('\n## Panels');
  if (at < 0) throw new Error(`no Panels section in ${guide}.md`);
  const m = /```json\n([\s\S]*?)\n```/.exec(md.slice(at));
  if (!m) throw new Error(`no panels example in ${guide}.md`);
  return JSON.parse(`{${m[1]!}}`).panels;
}
export const SEQ = (): any => firstJson('sequence');
export const MATRIX = (): any => firstJson('comparison-matrix');

export type HostKind = 'process' | 'sequence' | 'comparison-matrix';
export const HOST_KINDS: HostKind[] = ['process', 'sequence', 'comparison-matrix'];
export const hostOf = (kind: HostKind): any =>
  kind === 'process' ? chain(10) : kind === 'sequence' ? SEQ() : MATRIX();
export const withPanels = (host: any, panels: unknown[]): any => ({ ...clone(host), panels });

// ---------- panels of the test table --------------------------------------------------------------------------------

/** T6: the keyvalue panel whose texts fit. */
export const T6_PANEL = (): any => ({
  kind: 'keyvalue',
  title: 'Deadlines',
  items: [{ key: 'Owner', value: 'Disputes team' }],
});
/** T6's panel with its one item replaced (the T7, T8, T9 shapes). */
export const kvWith = (item: Record<string, unknown>): any => ({ ...T6_PANEL(), items: [item] });
export const T7_PANEL = (): any => kvWith({ key: W(40), value: 'x' });
export const T8_PANEL = (): any => kvWith({ key: 'Owner', value: W(120) });
export const T9_PANEL = (): any => kvWith({ key: W(12), value: 'x', color: 'red' });
export const T10_PANEL = (): any => ({ kind: 'notes', title: W(60), items: ['ok', W(200)] });
export const T11_PANEL = (): any => ({
  kind: 'table',
  columns: ['A', W(40)],
  rows: [
    ['x', 'y'],
    [W(80), 'z'],
  ],
});
export const T12_PANELS = (): any[] => [
  { kind: 'checklist', items: [{ text: W(120) }] },
  { kind: 'legend', items: [{ label: W(60), color: 'blue' }] },
];
/** T18: 5 keyvalue panels of 16 items each (80 items, the panel cap), every key and value cut. */
export const T18_PANELS = (): any[] =>
  Array.from({ length: 5 }, () => ({
    kind: 'keyvalue',
    items: Array.from({ length: 16 }, () => ({ key: W(40), value: W(120) })),
  }));
export const T18_PATHS: string[] = Array.from({ length: 5 }, (_, i) =>
  Array.from({ length: 16 }, (_, j) => [
    `panels[${i}].items[${j}].key`,
    `panels[${i}].items[${j}].value`,
  ]).flat(),
).flat();
/** T19: U+4E2D repeated 36 times + `<&">` (40 code points). */
export const T19_KEY = (): string => cp(0x4e2d).repeat(36) + '<&">';

/** One spec of each T row that goes through validate, with the text-cut paths the spec expects (engine sort order). */
export interface Row {
  t: string;
  kind: HostKind;
  spec: () => any;
  paths: string[];
}
export const ROWS: Row[] = [
  { t: 'T6', kind: 'process', spec: () => withPanels(chain(10), [T6_PANEL()]), paths: [] },
  {
    t: 'T7',
    kind: 'process',
    spec: () => withPanels(chain(10), [T7_PANEL()]),
    paths: ['panels[0].items[0].key'],
  },
  {
    t: 'T8',
    kind: 'process',
    spec: () => withPanels(chain(10), [T8_PANEL()]),
    paths: ['panels[0].items[0].value'],
  },
  {
    t: 'T9',
    kind: 'process',
    spec: () => withPanels(chain(10), [T9_PANEL()]),
    paths: ['panels[0].items[0].key'],
  },
  {
    t: 'T10',
    kind: 'process',
    spec: () => withPanels(chain(10), [T10_PANEL()]),
    paths: ['panels[0].items[1]', 'panels[0].title'],
  },
  {
    t: 'T11',
    kind: 'process',
    spec: () => withPanels(chain(10), [T11_PANEL()]),
    paths: ['panels[0].columns[1]', 'panels[0].rows[1][0]'],
  },
  {
    t: 'T12',
    kind: 'process',
    spec: () => withPanels(chain(10), T12_PANELS()),
    paths: ['panels[0].items[0].text', 'panels[1].items[0].label'],
  },
  {
    t: 'T13',
    kind: 'comparison-matrix',
    spec: () => {
      const m = MATRIX();
      m.pairs.title = W(60);
      return m;
    },
    paths: ['pairs.title'],
  },
  { t: 'T14', kind: 'comparison-matrix', spec: () => MATRIX(), paths: [] },
  {
    t: 'T15',
    kind: 'sequence',
    spec: () => withPanels(SEQ(), [T7_PANEL()]),
    paths: ['panels[0].items[0].key'],
  },
];

// ---------- readers -------------------------------------------------------------------------------------------------

export const TEXT_CUT = 'text-cut';
export const cutItem = (path: string): any => ({
  code: TEXT_CUT,
  severity: 'warn',
  path,
  hint: G6,
});
export const cutsOf = (checks: any): any[] =>
  (checks?.items ?? []).filter((i: any) => i.code === TEXT_CUT);
export const cutPaths = (checks: any): string[] => cutsOf(checks).map((i: any) => i.path);
/** Index-only paths of rule 3 (field names and numeric indexes, nothing from the spec text). */
export const CUT_PATH =
  /^(?:pairs\.title|panels\[\d+\]\.(?:title|items\[\d+\](?:\.(?:key|value|text|label))?|columns\[\d+\]|rows\[\d+\]\[\d+\]))$/;

/**
 * The checks the spec expects (C5, C6) for a host whose own checks are `own` and whose cut texts are at `paths`: all
 * findings in the engine sort (severity, code, path with numeric indexes), items capped at 100, counts and total over all.
 */
export function expectedChecks(own: any, paths: string[]): any {
  return {
    counts: { ...own.counts, warn: own.counts.warn + paths.length },
    items: sortedFindings([...own.items, ...paths.map(cutItem)]).slice(0, 100),
    total: own.total + paths.length,
  };
}

export const okContent = (r: any): any => {
  if (r.isError) throw new Error(`tool call failed: ${JSON.stringify(r).slice(0, 600)}`);
  return r.structuredContent;
};
