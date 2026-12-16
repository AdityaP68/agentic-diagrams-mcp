/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures and readers for the "dashed foreign keys between schemas" tests (contract:
// docs/knowledge/spec/dress-cross-database-dashes.md, rules X1-X5, S1-S4, L1-L3, B1-B3). Not a test file.
// Everything works on the tool results, the IR as plain JSON and the drawn SVG as text: the expected dashed set is
// computed here from the spec's rule X3 (own `attrs.schema` on both ends, compared with toLowerCase), never from the
// dress step.
import { dressRequested } from '../../src/graph/dress-members.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import {
  dashOf,
  edgeGroups,
  legendEntryText,
  legendKeys,
  repo,
  textOf,
  type Grp,
} from '../helpers/draw.ts';
import {
  clone,
  dressed,
  fk,
  graphOf,
  renderVia,
  schemaIrOf,
  table,
  type Rendered,
  type Server,
} from '../helpers/schema-to-dressed-er.ts';

export { clone, dressed, fk, graphOf, legendEntryText, legendKeys, renderVia, repo, table };
export type { Rendered, Server };

/** Registry item of this row and the tag its branch was cut from (named in full: a branch may share a name). */
export const ITEM = 'dress-cross-database-dashes';
export const BASE_TAG = 'refs/tags/lifecycle-weight-and-colour';
/** The only two goldens the row moves (spec section 5), in code-unit order. */
export const MOVED_GOLDENS = [
  'test/golden/schema.ledger.dressed-panels.svg',
  'test/golden/schema.ledger.dressed.svg',
];
/**
 * sha256 of JSON.stringify(listTools().tools) at the base tag.
 * GUESS(G1): the pin of the lifecycle-weight-and-colour surface test is still the pin of this row (spec section 5:
 * "byte-identical to the lifecycle-weight-and-colour pins"); copied from test/lifecycle-weight-and-colour/support.ts.
 */
export const TOOLS_SHA = 'f619b187ac8a226d42df6e047aa6094b9a258219e87f1e5c36caad4284df6773';
/** The legend words of rule L1. */
export const DASH_WORDS = 'foreign key to another schema';
/**
 * The dash of the `dashed` style (rule S3). ELK writes `10 5`; a Graphviz layout in draw mode is painted by the same
 * painter and also writes `10 5`; `10,5` appears only when the Graphviz output is fixed up. Either form counts.
 */
export const DASH_FORMS = ['10 5', '10,5'] as const;
export const DASH = { elk: '10 5', graphviz: '10 5' } as const;
export type Engine = keyof typeof DASH;
const hasDashForm = (dashes: string[]): boolean =>
  dashes.some((d) => DASH_FORMS.includes(d as never));

// ---------- the ledger fixture (3 cross-schema fks) -------------------------------------------------------------------

/** Unique, plain edge label for edge number `i` (the label is the only handle a drawn edge group offers). */
export const edgeLabel = (i: number): string => `EDGE${String(i).padStart(5, '0')}`;

/** Every edge gets a unique label (X4: labels are never read by dress, so this cannot change what is dashed). */
export function withUniqueLabels(g: any): any {
  const c = clone(g);
  c.edges.forEach((e: any, i: number) => {
    e.label = edgeLabel(i);
  });
  return c;
}
/** The analyzer's IR of the ledger fixture with unique edge labels. */
export async function ledgerIr(s: Server): Promise<any> {
  return withUniqueLabels(await schemaIrOf(s, 'ledger'));
}

const schemaOfNode = (n: any): unknown =>
  n && Object.hasOwn(n.attrs ?? {}, 'schema') ? n.attrs.schema : undefined;

/** Rule X3 from the spec text, as a function of one edge (one Map of the nodes, built once). */
export function crossOracle(g: any): (e: any) => boolean {
  const byId = new Map<string, any>(g.nodes.map((n: any) => [n.id, n]));
  return (e) => {
    if (e.kind !== 'fk' || e.unresolved === true) return false;
    const a = byId.get(e.source);
    const b = byId.get(e.target);
    if (a?.kind !== 'table' || b?.kind !== 'table') return false;
    const sa = schemaOfNode(a);
    const sb = schemaOfNode(b);
    if (typeof sa !== 'string' || typeof sb !== 'string' || sa === '' || sb === '') return false;
    return sa.toLowerCase() !== sb.toLowerCase();
  };
}
/** Rule X3 from the spec text: the oracle of "this edge is dashed by dress". */
export const isCrossSchema = (g: any, e: any): boolean => crossOracle(g)(e);
/** Labels (see `withUniqueLabels`) of the edges the oracle says dress dashes, sorted. */
export const expectedDashed = (g: any): string[] => {
  const is = crossOracle(g);
  return g.edges
    .filter((e: any) => is(e))
    .map((e: any) => e.label as string)
    .sort();
};
/** Index (in `g.edges`) of every edge of kind fk that crosses schemas. */
export const crossIndexes = (g: any): number[] => {
  const is = crossOracle(g);
  return g.edges.flatMap((e: any, i: number) => (is(e) ? [i] : []));
};

// ---------- SVG readers --------------------------------------------------------------------------------------------------

export interface EdgeMark {
  /** The unique label (EDGE00000 ...) when the edge group has one. */
  label: string | undefined;
  classes: string[];
  dashes: string[];
  html: string;
}
/** Texts of the group's `<text>` elements. */
const textsIn = (html: string): string[] =>
  [...html.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) => textOf(m[1]!));
const markOf = (g: Grp): EdgeMark => ({
  label: textsIn(g.html).find((t) => /^EDGE\d{5}$/.test(t)),
  classes: g.classes.filter((c) => c.startsWith('draw_')),
  dashes: dashOf(g.html),
  html: g.html,
});
export const marksOf = (svg: string): EdgeMark[] => edgeGroups(svg).map(markOf);
/** Does this edge group carry the dashed look the spec names (class token and the engine's dash)? */
export const isDrawnDashed = (m: EdgeMark, engine: Engine): boolean =>
  m.classes.includes('draw_style_dashed') && hasDashForm(m.dashes) && engine in DASH;
/** Does this edge group carry any trace of the dash (class token or either engine's pattern)? */
export const hasDashTrace = (m: EdgeMark): boolean =>
  m.classes.includes('draw_style_dashed') || hasDashForm(m.dashes);
/** Labels of the edge groups drawn dashed, sorted. */
export const dashedLabels = (svg: string, engine: Engine): string[] =>
  marksOf(svg)
    .filter((m) => isDrawnDashed(m, engine))
    .map((m) => m.label ?? '?')
    .sort();
/** Number of edge groups with any trace of the dashed style. */
export const dashedCount = (svg: string): number => marksOf(svg).filter(hasDashTrace).length;

/**
 * The ledger IR dressed by hand the way the spec dresses it (S1, L1, F5): the cross fks get `draw.style` "dashed" and
 * the graph gets the two domain legend items then the dashed one. Rendered with `dress: {}` it must give the bytes of
 * dressing the plain IR once (W6/M1: dressing a dressed graph changes nothing).
 * GUESS(G3): the saved `.json` beside a render is the engine's source (ELK layout JSON or `.dot`, K1 of
 * schema-to-dressed-er.md), which carries no style, so S4 "the saved source carries the style" is tested as this
 * idempotence and the position of the legend item (after the domain items) as the 24-item cap cases of legend.test.ts.
 */
export function handDressedLedger(g: any): any {
  const c = clone(g);
  for (const i of crossIndexes(c))
    c.edges[i].draw = { ...(c.edges[i].draw ?? {}), style: 'dashed' };
  c.draw = {
    ...(c.draw ?? {}),
    legendLabels: [
      { key: 'role:person', label: 'ledger' },
      { key: 'role:frontend', label: 'recon' },
      { key: 'style:dashed', label: DASH_WORDS },
    ],
  };
  return c;
}

// ---------- small synthetic schemas --------------------------------------------------------------------------------------

/** A table with columns `id` (PK) and `ref` (FK) and the schema attr as given (`undefined` leaves the attr out). */
export function tbl(id: string, schema: unknown, extra: Record<string, unknown> = {}): any {
  const t = table(
    id,
    [
      ['id', 'bigint', 'PK,NN'],
      ['ref', 'bigint', 'FK'],
    ],
    extra,
  );
  if (schema !== undefined) t.attrs.schema = schema;
  return t;
}
/** Two tables and one fk `b -> a` (the line of interest): the only edge, so a count says everything. */
export function pair(
  schemaA: unknown,
  schemaB: unknown,
  extraA: Record<string, unknown> = {},
  extraB: Record<string, unknown> = {},
  edgeExtra: Record<string, unknown> = {},
): any {
  return graphOf(
    [tbl('a', schemaA, { label: 'a', ...extraA }), tbl('b', schemaB, { label: 'b', ...extraB })],
    [fk('b', 'a', '0..*', '1', { label: 'ref', ...edgeExtra })],
  );
}
/** `n` tables over `schemas` schemas (round robin) and `m` fks, every id and label plain ASCII; each edge unique. */
export function manyTables(n: number, schemas: number, m: number): any {
  const nodes = Array.from({ length: n }, (_, i) =>
    tbl(`t${String(i).padStart(4, '0')}`, `s${String(i % schemas).padStart(2, '0')}`),
  );
  const edges = Array.from({ length: m }, (_, k) => {
    const from = (k * 7 + 1) % n;
    const to = (from + 1 + ((k * 13) % (n - 1))) % n;
    return fk(nodes[from].id, nodes[to].id, '0..*', '1', { label: edgeLabel(k) });
  });
  return graphOf(nodes, edges);
}

/** A deterministic shuffle (mulberry32), so a "shuffled" test fails the same way every time. */
export function shuffled<V>(items: readonly V[], seed: number): V[] {
  const out = [...items];
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

// ---------- the dressed IR in process (the same seam the dressed ER review tests use) -----------------------------------

export interface DressedIn {
  graph: any;
  rows: any;
  labelsCut: number;
}
/**
 * The IR after the dress step, before layout: `dressRequested(GraphSchema.parse(g))`, as test/schema-to-dressed-er/
 * review-findings.test.ts calls it. GUESS(G5): the result has `graph` (the dressed graph; the very input object when the
 * draw cap forces the bare fallback), `rows` and `labelsCut`; edge dress is in `graph.edges[i].draw`, legend words in
 * `graph.draw.legendLabels`.
 */
export const dressIn = (g: any): DressedIn =>
  dressRequested(GraphSchema.parse(g)) as unknown as DressedIn;
/** `draw.style` of every edge of a dressed graph (undefined when the edge has no style). */
export const stylesOf = (d: DressedIn): unknown[] => d.graph.edges.map((e: any) => e.draw?.style);
/** Indexes of the edges dress gave `style: "dashed"`. */
export const dashedIndexes = (d: DressedIn): number[] =>
  d.graph.edges.flatMap((e: any, i: number) => (e.draw?.style === 'dashed' ? [i] : []));
/** Indexes of the edges the oracle (rule X3) says are cross-schema. */
export const expectedIndexes = (g: any): number[] => crossIndexes(g);
/** `graph.draw.legendLabels` of a dressed graph. */
export const legendOf = (d: DressedIn): { key: string; label: string }[] =>
  d.graph.draw?.legendLabels ?? [];

/** The IR with `style: "solid"` set by the author on every cross-schema line (so dress dashes nothing and adds no words). */
export function solidAll(g: any): any {
  const c = clone(g);
  for (const i of crossIndexes(c)) c.edges[i].draw = { ...(c.edges[i].draw ?? {}), style: 'solid' };
  return c;
}
