/* eslint-disable @typescript-eslint/no-explicit-any */
// Helpers for the `draw` block tests (contract: docs/knowledge/spec/draw.md). Everything here works on the IR as
// plain JSON and on the drawn SVG as text, so the tests derive expectations from the spec, not from the renderer.
import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';
import { renderGraph, type RenderRequest, type RenderResult } from '../../src/render/index.ts';
import { Sandbox } from '../../src/sandbox.ts';

export const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');

/** Hostile strings are built from code points (a write hook rewrites unicode escapes in literals). */
export const cp = (...n: number[]): string => String.fromCodePoint(...n);

export const PNG_SIG = '89504e470d0a1a0a';
export const pngSize = (b: Uint8Array): { w: number; h: number } => {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { w: dv.getUint32(16), h: dv.getUint32(20) };
};

// ---------- IR builders ----------------------------------------------------------------------------------------

export const node = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  label: id,
  kind: 'file',
  ...extra,
});
export const edge = (source: string, target: string, extra: Record<string, unknown> = {}) => ({
  source,
  target,
  ...extra,
});
export const ir = (
  nodes: unknown[],
  edges: unknown[] = [],
  extra: Record<string, unknown> = {},
): any => ({ version: 1, directed: true, nodes, edges, groups: [], meta: {}, ...extra });

/** Three nodes in a row; `over` replaces whole top-level keys. */
export const small = (over: Record<string, unknown> = {}): any =>
  ir(
    [node('a', { label: 'Alpha' }), node('b', { label: 'Beta' }), node('c', { label: 'Gamma' })],
    [edge('a', 'b'), edge('b', 'c')],
    over,
  );

// ---------- rendering in-process (renderGraph, workers included) ------------------------------------------------

export const req = (over: Partial<RenderRequest> = {}): RenderRequest => ({
  engine: 'elk',
  format: 'both',
  theme: 'light',
  rankdir: 'TB',
  preview: false,
  timeoutMs: 60_000,
  ...over,
});

export interface Drawn {
  result: RenderResult;
  svg: string;
  png: Buffer | undefined;
  names: string[];
  graph: Graph;
}

/** Parse with the real schema, render, read the files back. Throws when the IR is not valid. */
export async function renderIn(raw: unknown, over: Partial<RenderRequest> = {}): Promise<Drawn> {
  const graph = GraphSchema.parse(raw);
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'draw-')));
  const sb = new Sandbox({ readRoots: [tmp], outDir: join(tmp, 'out') });
  const result = await renderGraph(graph, req(over), sb);
  const file = (k: string) => result.files.find((f) => f.kind === k);
  const svgFile = file('svg');
  const pngFile = file('png');
  return {
    result,
    svg: svgFile ? readFileSync(svgFile.path, 'utf8') : '',
    png: pngFile ? readFileSync(pngFile.path) : undefined,
    names: result.files.map((f) => f.path.split('/').pop()!).sort(),
    graph,
  };
}

// ---------- rendering over stdio ---------------------------------------------------------------------------------

export interface Server {
  client: Client;
  out: string;
  close(): Promise<void>;
}
export async function startServer(env: Record<string, string> = {}): Promise<Server> {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') e[k] = v;
  const out = join(realpathSync(mkdtempSync(join(tmpdir(), 'draw-srv-'))), 'out');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [launcher],
    env: { ...e, DIAGRAM_MCP_OUT_DIR: out, DIAGRAM_MCP_READ_ROOTS: repo, ...env },
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'draw-test', version: '0.0.0' });
  await client.connect(transport);
  return { client, out, close: () => client.close().catch(() => undefined) };
}
export const callTool = (
  s: Server,
  name: string,
  args: Record<string, unknown>,
  timeout = 120_000,
): Promise<any> => s.client.callTool({ name, arguments: args }, undefined, { timeout }) as any;

/** The structured error of a failed tool call (code, path, expected, got, message). */
export const errorOf = (r: any): any => r?.structuredContent?.error;

// ---------- SVG reading ------------------------------------------------------------------------------------------

export const unesc = (s: string): string =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#45;/g, '-')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** Visible text of a piece of SVG: tags become spaces, entities are decoded, whitespace collapses. */
export const textOf = (html: string): string =>
  unesc(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

/** The element starting at `start` (a `<g ...>` open tag) up to its matching `</g>`, by depth counting. */
export function sliceGroup(svg: string, start: number): string {
  const re = /<g\b[^>]*>|<\/g>/g;
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(svg); m; m = re.exec(svg)) {
    depth += m[0] === '</g>' ? -1 : 1;
    if (depth === 0) return svg.slice(start, re.lastIndex);
  }
  return svg.slice(start);
}

export interface Grp {
  index: number;
  classes: string[];
  attrs: string;
  html: string;
}
/** Every `<g>` whose class attribute has the token, in document order. */
export function groupsWith(svg: string, token: string): Grp[] {
  const out: Grp[] = [];
  for (const m of svg.matchAll(/<g\b([^>]*)>/g)) {
    const cls = /\bclass="([^"]*)"/.exec(m[1]!)?.[1];
    if (cls === undefined) continue;
    const classes = cls.split(/\s+/).filter(Boolean);
    if (!classes.includes(token)) continue;
    out.push({ index: m.index!, classes, attrs: m[1]!, html: sliceGroup(svg, m.index!) });
  }
  return out;
}
export const edgeGroups = (svg: string): Grp[] => groupsWith(svg, 'edge');
export const nodeGroups = (svg: string): Grp[] => groupsWith(svg, 'node');

/** The edge group(s) with a class token such as `draw_style_dashed`. */
export const edgesWithToken = (svg: string, token: string): Grp[] =>
  edgeGroups(svg).filter((g) => g.classes.includes(token));

/** Distinct stroke-dasharray values in a piece of SVG (Graphviz also dashes arrowheads). */
export const dashOf = (html: string): string[] => [
  ...new Set([...html.matchAll(/stroke-dasharray="([^"]*)"/g)].map((m) => m[1]!)),
];
export const strokeOf = (html: string): string | undefined =>
  /<path\b[^>]*\bstroke="([^"]+)"/.exec(html)?.[1];
/** stroke-width of the first path; Graphviz omits it at the default width of 1. */
export const widthOf = (html: string): number => {
  const m = /<path\b[^>]*\bstroke-width="([\d.]+)"/.exec(html);
  return m ? Number(m[1]) : 1;
};

/** `data-key` values of the legend entries, in document order (includes "more"). */
export const legendKeys = (svg: string): string[] =>
  [...svg.matchAll(/\bdata-key="([^"]*)"/g)].map((m) => m[1]!);

/** Visible text of the legend entry with the key (a `<g>` slice, or the next 400 characters). */
export function legendEntryText(svg: string, key: string): string {
  const i = svg.indexOf(`data-key="${key}"`);
  if (i < 0) return '';
  const open = svg.lastIndexOf('<', i);
  if (svg.startsWith('<g', open)) return textOf(sliceGroup(svg, open));
  return textOf(svg.slice(open, open + 400));
}

export function frameGroup(svg: string, name: string): string | undefined {
  const g = groupsWith(svg, name)[0];
  return g?.html;
}

export interface Root {
  width: number;
  height: number;
  viewBox: string;
  tag: string;
}
const rootOf = (tag: string): Root => ({
  tag,
  width: Number(/\swidth="([\d.]+)/.exec(tag)?.[1]),
  height: Number(/\sheight="([\d.]+)/.exec(tag)?.[1]),
  viewBox: /\sviewBox="([^"]*)"/.exec(tag)?.[1] ?? '',
});
export const outerRoot = (svg: string): Root => rootOf(/<svg\b[^>]*>/.exec(svg)![0]);
export const bodyRoot = (svg: string): Root | undefined => {
  const m = /<svg\b[^>]*class="[^"]*\bframe-body\b[^"]*"[^>]*>/.exec(svg);
  return m ? rootOf(m[0]) : undefined;
};

/** Characters that must never survive into a drawn SVG (newline and tab are fine as XML whitespace). */
export function hostileCodePoints(svg: string, extended = false): string[] {
  const bad: string[] = [];
  for (const ch of svg) {
    const c = ch.codePointAt(0)!;
    const ctl = (c < 0x20 && c !== 0x0a && c !== 0x09) || c === 0x7f;
    const base =
      ctl ||
      c === 0x2028 ||
      c === 0x2029 ||
      (c >= 0x200b && c <= 0x200f) ||
      (c >= 0x202a && c <= 0x202e) ||
      (c >= 0x2066 && c <= 0x2069) ||
      c === 0xfeff;
    const more =
      extended && (c === 0x061c || (c >= 0x2060 && c <= 0x2064) || (c >= 0x80 && c <= 0x9f));
    if (base || more) bad.push(`U+${c.toString(16).toUpperCase().padStart(4, '0')}`);
  }
  return bad;
}

// ---------- the legend, derived from the IR by the spec's rules ---------------------------------------------------

type Emph = 'highlight' | 'muted' | undefined;
/** How an item is drawn (spec table "Precedence"): unresolved ignores muted; draw.emphasis beats attrs.highlight. */
export function drawnEmphasis(item: any): Emph {
  const e = item.draw?.emphasis as Emph;
  if (item.unresolved === true) return e === 'highlight' ? 'highlight' : undefined;
  if (e) return e;
  return item.attrs?.highlight === true ? 'highlight' : undefined;
}

const STYLE_ORDER = ['solid', 'dashed', 'dotted', 'thick'];
const byUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The legend keys in drawing order, before the 12-entry cap. */
export function expectedLegendKeys(g: any): string[] {
  const nodes: any[] = g.nodes ?? [];
  const edges: any[] = g.edges ?? [];
  const keys: string[] = [];
  if (nodes.some((n) => n.unresolved === true) || edges.some((e) => e.unresolved === true))
    keys.push('unresolved');
  if (g.draw?.legend === 'none') return keys;
  const resolvedEdges = edges.filter((e) => e.unresolved !== true);
  const styles = new Set(resolvedEdges.map((e) => e.draw?.style ?? 'solid'));
  if (styles.size >= 2) for (const s of STYLE_ORDER) if (styles.has(s)) keys.push(`style:${s}`);
  const all = [...nodes, ...edges];
  if (all.some((x) => drawnEmphasis(x) === 'highlight')) keys.push('emphasis:highlight');
  if (all.some((x) => drawnEmphasis(x) === 'muted')) keys.push('emphasis:muted');
  if (edges.some((e) => e.draw?.step !== undefined)) keys.push('step');
  const kinds = [
    ...new Set(
      nodes
        .filter((n) => n.unresolved !== true && drawnEmphasis(n) !== 'muted')
        .map((n) => n.kind as string),
    ),
  ].sort(byUnit);
  if (kinds.length >= 2) kinds.forEach((_, i) => keys.push(`kind:${i}`));
  return keys;
}

/** What is drawn: the first 12 entries, then `more` when others qualified; `unresolved` is never folded. */
export function expectedDrawnKeys(g: any): { keys: string[]; more: number } {
  const all = expectedLegendKeys(g);
  if (all.length <= 12) return { keys: all, more: 0 };
  return { keys: [...all.slice(0, 12), 'more'], more: all.length - 12 };
}
