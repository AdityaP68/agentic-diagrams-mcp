// Orchestrates a graph render: engine choice, worker jobs, content-hash file names, writes via the Sandbox.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { DiagramError } from '../errors.ts';
import type { Graph } from '../ir/schema.ts';
import type { Sandbox } from '../sandbox.ts';
import { fontBytes } from './font.ts';
import type { PngVariant } from './jobs.ts';
import type { Rankdir } from './model.ts';
import { runInWorker } from './pool.ts';
import type { ThemeName } from './theme.ts';

/** Bump when output bytes change on purpose (invalidates content-hash names). */
export const RENDER_VERSION = 1;

export type EngineChoice = 'auto' | 'graphviz' | 'elk';
export type Format = 'svg' | 'png' | 'both';

export interface RenderRequest {
  engine: EngineChoice;
  format: Format;
  theme: ThemeName;
  rankdir: Rankdir;
  /** Optional readable prefix for file names ([A-Za-z0-9._-], max 48). */
  name?: string;
  /** Also return a small PNG for inline viewing. */
  preview: boolean;
  timeoutMs: number;
}

export interface RenderedFile {
  kind: 'svg' | 'png' | 'source';
  path: string;
  bytes: number;
}
export interface RenderResult {
  engine: 'graphviz' | 'elk';
  files: RenderedFile[];
  stats: {
    nodes: number;
    edges: number;
    groups: number;
    unresolved: number;
    pngWidth?: number;
    pngHeight?: number;
    durationMs: number;
  };
  preview?: { png: Uint8Array; width: number; height: number };
}

const FULL_PNG: PngVariant = { maxWidth: 2400, maxHeight: 4000, maxBytes: 5_000_000 };
const PREVIEW_PNG: PngVariant = { maxWidth: 800, maxHeight: 1000, maxBytes: 150_000 };

/**
 * Per-engine render caps, from M1 measurements on adversarial seeded random cyclic graphs (worst case; sparse
 * DAG-like graphs are far faster, e.g. a 2000-node DAG renders in ~3 s with Graphviz):
 *   Graphviz flat 1000 nodes / 2500 edges ~30 s; grouped 500 / 1000 ~1.7 s (large-graph profile on).
 *   ELK grouped 250 / 600 ~21 s, 400 / 1000 over 60 s and >1 GB heap.
 * The worker timeout (limits.timeoutMs) remains the backstop; larger graphs must be reduced first (transform_graph).
 */
export const RENDER_LIMITS = {
  graphviz: { nodes: 1_000, edges: 2_000 },
  elk: { nodes: 200, edges: 500 },
} as const;

const within = (g: Graph, engine: 'graphviz' | 'elk') =>
  g.nodes.length <= RENDER_LIMITS[engine].nodes && g.edges.length <= RENDER_LIMITS[engine].edges;

/** Auto: ELK for small grouped graphs with edges (good compound layout), Graphviz otherwise. */
export function chooseEngine(g: Graph, choice: EngineChoice): 'graphviz' | 'elk' {
  if (choice !== 'auto') return choice;
  return g.groups.length > 0 && g.edges.length > 0 && within(g, 'elk') ? 'elk' : 'graphviz';
}

function assertRenderable(g: Graph, engine: 'graphviz' | 'elk') {
  if (within(g, engine)) return;
  const lim = RENDER_LIMITS[engine];
  throw new DiagramError(
    'LIMIT_EXCEEDED',
    `graph (${g.nodes.length} nodes, ${g.edges.length} edges) exceeds the ${engine} render limit (${lim.nodes} nodes, ${lim.edges} edges)`,
    {
      expected: `<= ${lim.nodes} nodes and <= ${lim.edges} edges`,
      got: `${g.nodes.length} nodes, ${g.edges.length} edges`,
      hint:
        engine === 'elk'
          ? 'use engine "graphviz" or reduce the graph (transform_graph: collapse, filter, focus)'
          : 'reduce the graph (transform_graph: collapse, filter, focus)',
    },
  );
}

function pkgVersion(name: string): string {
  const req = createRequire(import.meta.url);
  let dir = dirname(req.resolve(name));
  for (let i = 0; i < 6; i++, dir = dirname(dir)) {
    try {
      const j = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
        name?: string;
        version?: string;
      };
      if (j.name === name) return j.version ?? '?';
    } catch {
      /* keep walking up */
    }
  }
  return '?';
}

let fingerprint: string | undefined;
/** Everything outside the IR that changes output bytes: engine versions, bundled font, PNG policy, our render version. */
export function engineFingerprint(): string {
  fingerprint ??= createHash('sha256')
    .update(
      JSON.stringify([
        RENDER_VERSION,
        pkgVersion('@viz-js/viz'),
        pkgVersion('elkjs'),
        pkgVersion('@resvg/resvg-wasm'),
        createHash('sha256').update(fontBytes()).digest('hex'),
        FULL_PNG,
        PREVIEW_PNG,
      ]),
    )
    .digest('hex');
  return fingerprint;
}

/** `attrs.highlight` changes the drawing; appended only when present so existing names stay stable. */
const highlightOf = (attrs: Record<string, unknown> | undefined): unknown[] =>
  attrs && attrs.highlight !== undefined ? [attrs.highlight] : [];

/** Hash of exactly what influences the drawing (not attrs, meta, provenance or reasons) plus the engine fingerprint. */
export function contentHash(g: Graph, engine: string, req: RenderRequest): string {
  const drawn = [
    g.directed,
    g.nodes.map((n) => [
      n.id,
      n.label ?? null,
      n.kind ?? null,
      n.group ?? null,
      n.unresolved === true,
      ...highlightOf(n.attrs),
    ]),
    g.edges.map((e) => [
      e.source,
      e.target,
      e.label ?? null,
      e.unresolved === true,
      ...highlightOf(e.attrs),
    ]),
    g.groups.map((x) => [x.id, x.label ?? null, x.parent ?? null]),
  ];
  return createHash('sha256')
    .update(JSON.stringify([engineFingerprint(), drawn, engine, req.theme, req.rankdir]))
    .digest('hex')
    .slice(0, 12);
}

export interface FinishInput {
  svg: string;
  sourceText: string;
  names: { svg: string; png: string; source: string };
  format: Format;
  preview: boolean;
  timeoutMs: number;
  /** Wall-clock deadline shared with the layout step. */
  budgetEnd: number;
}
export interface Finished {
  files: RenderedFile[];
  pngWidth?: number;
  pngHeight?: number;
  preview?: { png: Uint8Array; width: number; height: number };
}

/**
 * PNG rendering, validation, then writes: everything is validated before the first byte is written, so a
 * failure leaves no orphan files; the PNG step only gets the time the layout step left over.
 */
export async function finishRender(f: FinishInput, sandbox: Sandbox): Promise<Finished> {
  const wantPng = f.format !== 'svg';
  const variants: PngVariant[] = [];
  if (wantPng) variants.push(FULL_PNG);
  if (f.preview) variants.push(PREVIEW_PNG);
  const remaining = f.budgetEnd - Date.now();
  if (variants.length && remaining <= 0)
    throw new DiagramError('TIMEOUT', `render exceeded ${f.timeoutMs} ms`, {
      expected: `<= ${f.timeoutMs} ms`,
    });
  const pngs = variants.length
    ? await runInWorker({ kind: 'png', svg: f.svg, variants }, remaining)
    : [];
  const full = wantPng ? pngs[0] : undefined;
  const prev = f.preview ? pngs[wantPng ? 1 : 0] : undefined;
  if (full?.overCap)
    throw new DiagramError('LIMIT_EXCEEDED', 'PNG exceeds the size cap even when downscaled', {
      hint: 'use format "svg" or a smaller input',
    });

  const files: RenderedFile[] = [];
  const write = (kind: RenderedFile['kind'], name: string, data: string | Uint8Array) => {
    const path = sandbox.writeOutFile(name, data);
    files.push({
      kind,
      path,
      bytes: typeof data === 'string' ? Buffer.byteLength(data) : data.length,
    });
  };
  if (f.format !== 'png') write('svg', f.names.svg, f.svg);
  write('source', f.names.source, f.sourceText);
  if (full) write('png', f.names.png, full.png);
  return {
    files,
    ...(full ? { pngWidth: full.width, pngHeight: full.height } : {}),
    ...(prev && !prev.overCap
      ? { preview: { png: prev.png, width: prev.width, height: prev.height } }
      : {}),
  };
}

export async function renderGraph(
  g: Graph,
  req: RenderRequest,
  sandbox: Sandbox,
): Promise<RenderResult> {
  const t0 = Date.now();
  const engine = chooseEngine(g, req.engine);
  assertRenderable(g, engine);
  const budgetEnd = t0 + req.timeoutMs;
  const base = `${req.name ? `${req.name}-` : ''}graph-${contentHash(g, engine, req)}`;
  const opts = { theme: req.theme, rankdir: req.rankdir };

  // fail on bad names before doing any work
  const names = {
    svg: `${base}.svg`,
    png: `${base}.png`,
    source: `${base}${engine === 'graphviz' ? '.dot' : '.json'}`,
  };
  for (const nm of Object.values(names)) sandbox.resolveOutPath(nm);

  const svgRes = await runInWorker({ kind: engine, graph: g, opts }, req.timeoutMs);
  const fin = await finishRender(
    {
      svg: svgRes.svg,
      sourceText: svgRes.source,
      names,
      format: req.format,
      preview: req.preview,
      timeoutMs: req.timeoutMs,
      budgetEnd,
    },
    sandbox,
  );

  return {
    engine,
    files: fin.files,
    stats: {
      nodes: g.nodes.length,
      edges: g.edges.length,
      groups: g.groups.length,
      unresolved:
        g.nodes.filter((n) => n.unresolved).length + g.edges.filter((e) => e.unresolved).length,
      ...(fin.pngWidth ? { pngWidth: fin.pngWidth, pngHeight: fin.pngHeight } : {}),
      durationMs: Date.now() - t0,
    },
    ...(fin.preview ? { preview: fin.preview } : {}),
  };
}
