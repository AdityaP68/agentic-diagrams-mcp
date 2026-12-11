/* eslint-disable @typescript-eslint/no-explicit-any */
// Helpers for the dressed ER tests (contract: docs/knowledge/spec/schema-to-dressed-er.md). Everything works on the
// tool results, the IR as plain JSON and the drawn SVG as text, so every expectation comes from the spec (and from
// member-rows.md, shapes-and-ends.md, draw.md it builds on), never from the dress step or the painter.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import {
  callTool,
  edgeGroups,
  errorOf,
  groupsWith,
  legendKeys,
  nodeGroups,
  repo,
  startServer,
  textOf,
  type Server,
} from './draw.ts';
import { compartmentsOf, endLabelsOf, fixtureDir } from './member-rows.ts';
import { bodyFills, fillAttr, nodeByLabel, roleFill, tokensOf, type Role } from './shapes.ts';

export { callTool, errorOf, legendKeys, nodeGroups, repo, startServer, textOf, type Server };
export { compartmentsOf, endLabelsOf, fixtureDir };

/** Marker the ledger fixture hides in comments, defaults, checks and string literals (never drawn). */
export const CANARY = 'ZZCANARY';
/** Domain roles 1..6 (spec F3): role slots 1..6 of shapes-and-ends.md. */
export const DOMAIN_ROLES: Role[] = [
  'person',
  'frontend',
  'service',
  'workflow',
  'messaging',
  'store',
];
/** The fixed card vocabulary (member-rows.md 5.4). */
export const CARDS = ['1', '0..1', '0..*'] as const;
export const NOTE_OVER_40 = 'Corner numbers count members; rows are drawn up to 40 boxes.';
/** Tokens of the default style (classic, light): fills of role slots. */
export const T = tokensOf('classic', 'light');
export const roleFillAttr = (role: Role): string => fillAttr(roleFill(T, role));

export const clone = <V>(v: V): V => JSON.parse(JSON.stringify(v)) as V;
export const sha = (s: string | Buffer): string => createHash('sha256').update(s).digest('hex');

// ---------- the server ------------------------------------------------------------------------------------------

/** A server whose read root is the repo (so the fixture folders can be analyzed). */
export const openServer = (): Promise<Server> => startServer();

/** The saved IR of `analyze_schema` on a fixture folder under test/fixtures/member-rows. */
export async function schemaIrOf(s: Server, fixture: string): Promise<any> {
  const r = await callTool(s, 'analyze_schema', {
    path: join(fixtureDir, fixture),
    render: 'none',
  });
  if (r.isError) throw new Error(`analyze_schema: ${JSON.stringify(errorOf(r))}`);
  return JSON.parse(readFileSync(r.structuredContent.ir.path, 'utf8'));
}

/** The IR with `draw` replaced (`undefined` removes the key). */
export function withDraw(g: any, draw: Record<string, unknown> | undefined): any {
  const c = clone(g);
  if (draw === undefined) delete c.draw;
  else c.draw = draw;
  return c;
}
/** The IR with `graph.draw.dress` set (other graph draw keys kept). */
export const dressed = (g: any, dress: Record<string, unknown> = {}, extra = {}): any =>
  withDraw(g, { ...(g.draw ?? {}), ...extra, dress });

export interface Rendered {
  sc: any;
  files: any[];
  svg: string;
  png: Buffer | undefined;
  names: string[];
  rows: any;
  source: string | undefined;
}
const readFiles = (sc: any): Omit<Rendered, 'sc' | 'rows'> => {
  const files: any[] = sc?.files ?? [];
  const svgFile = files.find((f) => f.kind === 'svg');
  const pngFile = files.find((f) => f.kind === 'png');
  const srcFile = files.find((f) => f.kind === 'source');
  return {
    files,
    svg: svgFile ? readFileSync(svgFile.path, 'utf8') : '',
    png: pngFile ? readFileSync(pngFile.path) : undefined,
    names: files.map((f) => String(f.path).split('/').pop()!).sort(),
    source: srcFile ? readFileSync(srcFile.path, 'utf8') : undefined,
  };
};

/** `render_graph` with one inline graph; throws on a tool error. Default: ELK, SVG only, no preview. */
export async function renderVia(
  s: Server,
  graph: unknown,
  opts: Record<string, unknown> = {},
): Promise<Rendered> {
  const r = await callTool(s, 'render_graph', {
    graph,
    engine: 'elk',
    format: 'svg',
    preview: false,
    ...opts,
  });
  if (r.isError) throw new Error(`render_graph: ${JSON.stringify(errorOf(r)).slice(0, 600)}`);
  const sc = r.structuredContent;
  return { sc, rows: sc.rows, ...readFiles(sc) };
}
/** One `items[i]` result of a batch, read like a single result. */
export const itemOf = (res: any): Rendered => ({ sc: res, rows: res.rows, ...readFiles(res) });
/** The render part of a `transform_graph` result. */
export const transformRenderOf = (sc: any): Rendered => ({
  sc,
  rows: sc.render?.rows,
  ...readFiles(sc.render),
});

// ---------- IR builders (provenance decides the analyzer, spec W1) ---------------------------------------------

export type Col = [name: string, type: string, flags?: string];
/** A table node as `analyze_schema` writes it: `col.<name>` then `flags.<name>` attrs in declaration order. */
export function table(id: string, cols: Col[], extra: Record<string, unknown> = {}): any {
  const attrs: Record<string, unknown> = { columns: cols.length };
  for (const [name, type, flags] of cols) {
    attrs[`col.${name}`] = type;
    if (flags !== undefined) attrs[`flags.${name}`] = flags;
  }
  return { id, label: id, kind: 'table', attrs, ...extra };
}
export function fk(
  source: string,
  target: string,
  sourceCard?: string,
  targetCard?: string,
  extra: Record<string, unknown> = {},
): any {
  const attrs: Record<string, unknown> = {};
  if (sourceCard !== undefined) attrs.sourceCard = sourceCard;
  if (targetCard !== undefined) attrs.targetCard = targetCard;
  return { source, target, kind: 'fk', attrs, ...extra };
}
export function graphOf(
  nodes: unknown[],
  edges: unknown[] = [],
  groups: unknown[] = [],
  analyzer: string | undefined = 'schema',
  extra: Record<string, unknown> = {},
): any {
  return {
    version: 1,
    directed: true,
    nodes,
    edges,
    groups,
    meta: {},
    ...(analyzer === undefined ? {} : { provenance: { analyzer, version: '0.1.0' } }),
    ...extra,
  };
}
/** n tables in a chain `t0 <- t1 <- ...` (each child has an FK to the one before), one PK and one FK column each. */
export function tableChain(n: number, cards: [string, string] = ['0..*', '1']): any {
  const nodes = Array.from({ length: n }, (_, i) =>
    table(`t${String(i).padStart(2, '0')}`, [
      ['id', 'bigint', 'PK,NN'],
      ...(i > 0 ? ([['parent_id', 'bigint', 'FK,NN']] as Col[]) : []),
    ]),
  );
  const edges = Array.from({ length: Math.max(0, n - 1) }, (_, i) =>
    fk(nodes[i + 1].id, nodes[i].id, cards[0], cards[1], { id: `fk:${i + 1}` }),
  );
  return graphOf(nodes, edges);
}
/** One table per group, groups in the given order (every group top-level). */
export function domainsGraph(groupIds: string[], labels: (string | undefined)[] = []): any {
  const groups = groupIds.map((id, i) => ({
    id,
    ...(labels[i] === undefined ? {} : { label: labels[i] }),
  }));
  const nodes = groupIds.map((g, i) =>
    table(`T${i}`, [['id', 'bigint', 'PK,NN']], { group: g, label: `Table${i}` }),
  );
  const edges = nodes
    .slice(1)
    .map((n: any, i: number) => fk(n.id, nodes[i].id, '0..*', '1', { id: `e${i}` }));
  return graphOf(nodes, edges, groups);
}

// ---------- SVG readers -----------------------------------------------------------------------------------------

/** The drawn node whose header label is `label`: texts inside compartments do not count. */
export function headerOf(svg: string, label: string): string {
  for (const g of nodeGroups(svg)) {
    let html = g.html;
    for (const c of compartmentsOf(g.html)) html = html.replace(c.html, '');
    const texts = [...html.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) => textOf(m[1]!));
    if (texts.includes(label)) return g.html;
  }
  throw new Error(`no node with the header label ${JSON.stringify(label)}`);
}
/** Row cell texts of a node (every compartment), in order. */
export const rowTexts = (nodeHtml: string): string[][] =>
  compartmentsOf(nodeHtml).flatMap((c) => c.rows.map((r) => r.map((x) => x.text)));
/** Rows of every labelled node: label -> row cell texts. */
export const rowsByLabel = (svg: string, labels: string[]): Record<string, string[][]> =>
  Object.fromEntries(labels.map((l) => [l, rowTexts(headerOf(svg, l))]));
/** Class tokens `draw_head_*` / `draw_tail_*` of every edge group, sorted (a multiset of drawn ends). */
export const endTokens = (svg: string): string[] =>
  edgeGroups(svg)
    .flatMap((g) => g.classes.filter((c) => /^draw_(head|tail)_/.test(c)))
    .sort();
/** Number of edge groups that carry a class token matching the pattern. */
export const edgesWith = (svg: string, re: RegExp): number =>
  edgeGroups(svg).filter((g) => g.classes.some((c) => re.test(c))).length;
/** End labels as `end:text`, sorted. */
export const endLabelList = (svg: string): string[] =>
  endLabelsOf(svg)
    .map((l) => `${l.end}:${l.text}`)
    .sort();
export const badgeCount = (svg: string): number => groupsWith(svg, 'draw_badge').length;
export const hasCompartments = (svg: string): boolean => /class="[^"]*\bcompartment\b/.test(svg);
/** The fills of a node body (header band and page bodies), as written. */
export const fillsOf = (svg: string, label: string): string[] => bodyFills(nodeByLabel(svg, label));
export const hasRoleFill = (svg: string, label: string, role: Role): boolean =>
  fillsOf(svg, label).includes(roleFillAttr(role));
/** Legend keys that are role entries, in drawing order. */
export const roleKeys = (svg: string): string[] =>
  legendKeys(svg).filter((k) => k.startsWith('role:'));

/** Lone surrogates (a cut inside a code point) in a string. */
export function loneSurrogates(s: string): number {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c >= 0xd800 && c <= 0xdfff) n++;
  }
  return n;
}
/** Values of every `id="..."` attribute (SVG ids must be unique within a document). */
export const svgIds = (svg: string): string[] =>
  [...svg.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]!);

/** `rows` of a result must hold numbers, booleans and fixed words only. */
export function expectPlainRows(rows: any): void {
  expect(rows).toBeTypeOf('object');
  for (const [k, v] of Object.entries(rows)) {
    if (k === 'reason')
      expect(['collapsed', 'over-40', 'draw-cap', 'no-facts']).toContain(v as string);
    else expect(['number', 'boolean']).toContain(typeof v);
  }
}

export const readRepo = (rel: string): string => readFileSync(join(repo, rel), 'utf8');
