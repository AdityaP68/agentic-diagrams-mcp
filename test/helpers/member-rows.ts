/* eslint-disable @typescript-eslint/no-explicit-any */
// Helpers for the member rows tests (contract: docs/knowledge/spec/member-rows.md). Everything works on the IR as plain
// JSON and on the drawn SVG as text, so every expectation comes from the spec, not from the painter or the dress step.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeInfra } from '../../src/infra/index.ts';
import { analyzeSchema } from '../../src/schema/index.ts';
import {
  callTool,
  cp,
  edge,
  edgeGroups,
  errorOf,
  groupsWith,
  hostileCodePoints,
  ir,
  legendEntryText,
  legendKeys,
  node,
  nodeGroups,
  renderIn,
  repo,
  textOf,
} from './draw.ts';
import { drawStyled, flattenPath, nodeByLabel, tokensOf, elements, distToPolys } from './shapes.ts';
import type { Pt } from './shapes.ts';

export {
  callTool,
  cp,
  distToPolys,
  drawStyled,
  edge,
  edgeGroups,
  elements,
  errorOf,
  groupsWith,
  hostileCodePoints,
  ir,
  legendEntryText,
  legendKeys,
  node,
  nodeByLabel,
  nodeGroups,
  renderIn,
  repo,
  textOf,
  tokensOf,
};

export const ENGINES = ['elk', 'graphviz'] as const;
export const VIS = ['public', 'private', 'protected', 'package'] as const;
export const KEYS = ['pk', 'fk', 'pk-fk', 'uq', 'uq-fk'] as const;
/** Glyphs of the vis column and the words of the key column (spec section 2). */
export const VIS_GLYPH: Record<(typeof VIS)[number], string> = {
  public: '+',
  private: '-',
  protected: '#',
  package: '~',
};
export const KEY_WORD: Record<(typeof KEYS)[number], string> = {
  pk: 'PK',
  fk: 'FK',
  'pk-fk': 'PK FK',
  uq: 'UQ',
  'uq-fk': 'UQ FK',
};
export const CANARY = 'ZZCANARY';
export const T = tokensOf('classic', 'light');
export const fixtureDir = join(repo, 'test/fixtures/member-rows');
export const readFixture = (rel: string): string => readFileSync(join(fixtureDir, rel), 'utf8');
export const sheetGraph = (): any => JSON.parse(readFixture('sheet.json'));

// ---------- IR builders ------------------------------------------------------------------------------------------

export const row = (name: unknown, extra: Record<string, unknown> = {}) => ({ name, ...extra });
export const comp = (rows: unknown[], extra: Record<string, unknown> = {}) => ({ rows, ...extra });
/** A one-node graph whose node has the compartments. */
export const boxWith = (
  compartments: unknown[],
  extra: Record<string, unknown> = {},
  draw: Record<string, unknown> = {},
): any =>
  ir([node('n', { label: 'Box', kind: 'class', ...extra, draw: { compartments, ...draw } })]);
/** Two nodes and one edge with the edge draw. */
export const linked = (
  edgeDraw: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): any =>
  ir(
    [node('a', { label: 'From', kind: 'class' }), node('b', { label: 'To', kind: 'class' })],
    [edge('a', 'b', { id: 'e1', kind: 'association', draw: edgeDraw, ...extra })],
  );
/** n nodes in a chain, every one with one compartment of `rows` rows. */
export const chainOf = (n: number, rows = 1): any =>
  ir(
    Array.from({ length: n }, (_, i) =>
      node(`n${i}`, {
        label: `Node${i}`,
        kind: 'class',
        draw: {
          compartments: [
            comp(Array.from({ length: rows }, (_, r) => row(`field${r}`, { type: 'T' }))),
          ],
        },
      }),
    ),
    Array.from({ length: Math.max(0, n - 1) }, (_, i) => edge(`n${i}`, `n${i + 1}`)),
  );

// ---------- SVG readers ------------------------------------------------------------------------------------------

const attrOf = (attrs: string, name: string): string | undefined =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];

export interface Cell {
  text: string;
  fill: string | undefined;
  bold: boolean;
}
export const cellsOf = (html: string): Cell[] =>
  [...html.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].map((m) => ({
    text: textOf(m[2]!),
    fill: attrOf(m[1]!, 'fill'),
    bold: /font-weight="(bold|[6-9]00)"/.test(m[1]!),
  }));

export interface DrawnCompartment {
  index: string | undefined;
  html: string;
  /** Texts of the compartment that are not inside a row (title and the `+N more` line when it is not a row). */
  rows: Cell[][];
  all: Cell[];
}
export function compartmentsOf(nodeHtml: string): DrawnCompartment[] {
  return groupsWith(nodeHtml.slice(1), 'compartment').map((g) => ({
    index: attrOf(g.attrs, 'data-index'),
    html: g.html,
    rows: groupsWith(g.html.slice(1), 'row').map((r) => cellsOf(r.html)),
    all: cellsOf(g.html),
  }));
}
export interface Divider {
  attrs: Record<string, string>;
  index: number;
}
export function dividersOf(html: string): Divider[] {
  return [...html.matchAll(/<line\b([^>]*\bclass="row-divider"[^>]*)\/?>/g)].map((m) => {
    const attrs: Record<string, string> = {};
    for (const a of m[1]!.matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1]!] = a[2]!;
    return { attrs, index: m.index! };
  });
}
/** The node group (html) whose visible text includes the label. */
export const nodeWith = (svg: string, label: string): string => nodeByLabel(svg, label);

export interface EndLabel {
  end: string | undefined;
  text: string;
  x: number;
  y: number;
  fill: string | undefined;
  html: string;
}
export function endLabelsOf(svg: string): EndLabel[] {
  return groupsWith(svg, 'end-label').map((g) => {
    const t = /<text\b([^>]*)>/.exec(g.html)?.[1] ?? '';
    return {
      end: attrOf(g.attrs, 'data-end'),
      text: textOf(g.html),
      x: Number(attrOf(t, 'x')),
      y: Number(attrOf(t, 'y')),
      fill: attrOf(t, 'fill'),
      html: g.html,
    };
  });
}
/** The polyline of the first path of an edge group, source end first. */
export function routeOf(edgeHtml: string): Pt[] {
  const p = elements(edgeHtml).find((e) => e.tag === 'path');
  if (!p) throw new Error('edge without a path');
  return flattenPath(p.attrs.d ?? '').flat();
}
export const pathLength = (pts: Pt[]): number => {
  let s = 0;
  for (let i = 0; i + 1 < pts.length; i++)
    s += Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]);
  return s;
};
/** The box of a node group: the bounding box of its rect and path elements (dividers and text excluded). */
export function boxOf(nodeHtml: string): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  w: number;
  h: number;
} {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const e of elements(nodeHtml)) {
    if (e.tag !== 'rect' && e.tag !== 'path') continue;
    const pts: Pt[] =
      e.tag === 'rect'
        ? [
            [Number(e.attrs.x ?? 0), Number(e.attrs.y ?? 0)],
            [
              Number(e.attrs.x ?? 0) + Number(e.attrs.width ?? 0),
              Number(e.attrs.y ?? 0) + Number(e.attrs.height ?? 0),
            ],
          ]
        : flattenPath(e.attrs.d ?? '').flat();
    for (const [x, y] of pts) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

// ---------- analyzers in process --------------------------------------------------------------------------------

const ctx = () => ({ limits: { maxNodes: 2000, maxEdges: 20000 }, endMs: Date.now() + 30_000 });
export const schemaOf = (sql: string, options: Record<string, unknown> = {}) =>
  analyzeSchema([{ path: 'db.sql', text: sql }], options, ctx());
export const infraOf = (yaml: string, path = 'docker-compose.yml') =>
  analyzeInfra([{ path, text: yaml }], {}, ctx());
export const edgeBy = (g: any, source: string, target: string): any =>
  g.edges.find((e: any) => e.source === source && e.target === target);
export const nodeById = (g: any, id: string): any => g.nodes.find((n: any) => n.id === id);

/** Compose yaml with a `ports` list for one service `web`. */
export const composePorts = (items: string[], extra = ''): string =>
  `services:\n  web:\n    image: nginx\n    ports:\n${items.map((p) => `      - "${p}"`).join('\n')}\n${extra}`;
export const numberedPorts = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => `${8000 + i}:${3000 + i}`);

// ---------- fixtures of source trees -----------------------------------------------------------------------------

/** TypeScript class fixture of the class-diagram test (under 40 nodes): inheritance, implementation, collections, 47 members. */
export function classFiles(): Record<string, string> {
  const big = Array.from(
    { length: 47 },
    (_, i) => `  f${String(i).padStart(2, '0')}: number = 0;`,
  ).join('\n');
  return {
    'shapes.ts': [
      'export interface Drawable { draw(): void; area(): number }',
      'export abstract class Base { protected id: string = "' +
        CANARY +
        '_default"; abstract kind(): string }',
      'export enum Colour { Red, Green }',
      'export class Circle extends Base implements Drawable {',
      '  private radius: number = 1;',
      '  public tag?: string;',
      '  draw(): void {}',
      '  area(): number { return 1; }',
      '  kind(): string { return "c"; }',
      '}',
      'export class Canvas {',
      '  items: Circle[] = [];',
      '  owner: Base | null = null;',
      '  paint(c: Colour): void {}',
      '}',
      'export class Holder { single: Circle; }',
      `export class Big {\n${big}\n}`,
      '',
    ].join('\n'),
  };
}
/** n classes, each extending the one before (n nodes in the types graph). */
export function classChain(n: number): Record<string, string> {
  const lines = Array.from({ length: n }, (_, i) =>
    i === 0
      ? `export class C000 { v: number = 0; }`
      : `export class C${String(i).padStart(3, '0')} extends C${String(i - 1).padStart(3, '0')} { v: number = 0; }`,
  );
  return { 'chain.ts': lines.join('\n') + '\n' };
}
