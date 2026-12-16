// Orchestrates a graph render: engine choice, worker jobs, content-hash file names, writes via the Sandbox.
import { inDrawMode } from '../ir/draw-mode.ts';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { DiagramError } from '../errors.ts';
import type { Graph } from '../ir/schema.ts';
import { assertWithin, type Sandbox } from '../sandbox.ts';
import { fontBytes, monoFontBytes } from './font.ts';
import type { PngVariant } from './jobs.ts';
import type { Rankdir } from './model.ts';
import { getPngScale } from './png-scale.ts';
import { runInWorker, withRenderSlot } from './pool.ts';
import { getRenderStyle } from './style.ts';
import { DEFAULT_STYLE_ID, getStyle, isBuiltIn, specHash } from './styles/registry.ts';
import { THEMES, styledTheme, type ThemeName } from './theme.ts';

/** Bump when output bytes change on purpose (invalidates content-hash names). */
export const RENDER_VERSION = 2;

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
  /** File name stem in front of the content hash (default `graph`); a fixed word of the caller, never user text. */
  stem?: string;
  /** Saved as the source file instead of the engine's own source (the caller's IR; the picture is unchanged). */
  sourceText?: string;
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
    /** Labels cut with an ellipsis to fit their boxes (their full text is in the saved source). */
    truncatedLabels: number;
    /** Draw-mode ELK graphs only, present when above 0: edge labels with no place clear of the other lines. */
    unattachedLabels?: number;
    pngWidth?: number;
    pngHeight?: number;
    durationMs: number;
  };
  /** The drawn picture's size in SVG user units. */
  size: { width: number; height: number };
  preview?: { png: Uint8Array; width: number; height: number };
}

const FULL_PNG: PngVariant = { maxWidth: 2400, maxHeight: 4000, maxBytes: 5_000_000 };
const PREVIEW_PNG: PngVariant = { maxWidth: 800, maxHeight: 1000, maxBytes: 150_000 };
/** The full PNG at `pngScale` 2: twice the pixels under doubled caps, same byte cap. A separate constant so that
 * FULL_PNG (hashed into every file name) stays the same object at scale 1. */
const FULL_PNG_2X: PngVariant = { maxWidth: 4800, maxHeight: 8000, maxBytes: 5_000_000, scale: 2 };

/**
 * Per-engine render caps, from M1 measurements on adversarial seeded random cyclic graphs (worst case; sparse
 * DAG-like graphs are far faster, e.g. a 2000-node DAG renders in ~3 s with Graphviz):
 *   Graphviz flat 1000 nodes / 2500 edges ~30 s; grouped 500 / 1000 ~1.7 s (large-graph profile on).
 *   ELK grouped 250 / 600 ~21 s, 400 / 1000 over 60 s and >1 GB heap.
 * Shape mode on Graphviz (layout then read-back) at the 1,000-node cap measured 23 s flat and 31 s grouped under load, so
 * it can pass the default 30 s deadline and end in TIMEOUT (no behavior change).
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
  // a style that draws pills, dotted groups and rounded orthogonal edges does it only through ELK: it prefers ELK
  // (`layout.preferElk`) within the caps
  const preferElk = THEMES[styledTheme('light', getRenderStyle())].tokens.layout.preferElk;
  const wantsElk = g.groups.length > 0 || preferElk || inDrawMode(g);
  return wantsElk && g.edges.length > 0 && within(g, 'elk') ? 'elk' : 'graphviz';
}

/** The configured node and edge limits apply to every graph that is drawn, however it was loaded. */
function assertConfiguredLimits(g: Graph, sandbox: Sandbox): void {
  const lim = sandbox.limits;
  if (!lim) return;
  assertWithin('node count', g.nodes.length, lim.maxNodes);
  assertWithin('edge count', g.edges.length, lim.maxEdges);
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
let monoHash: string | undefined;
/** Everything outside the IR that changes output bytes: engine versions, bundled font, PNG policy, our render version. */
export function engineFingerprint(): string {
  // the PNG scale changes the full PNG: at 2 every file name changes too (svg and source keep their bytes)
  const styled = styledFingerprint();
  return getPngScale() === 2 ? `${styled}-png2` : styled;
}

/** The fingerprint of the engines and the configured style (the scale-1 name part). */
function styledFingerprint(): string {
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
  // the style changes every drawn byte: a style switch must never reuse a file name of the other style
  const style = getRenderStyle();
  if (style === DEFAULT_STYLE_ID) return fingerprint;
  const spec = getStyle(style);
  if (!spec) throw new Error(`unknown style: ${JSON.stringify(style.slice(0, 40))}`);
  // a built-in is pinned by a spec hash test (an edit forces a RENDER_VERSION bump); any other style carries its hash
  const own = isBuiltIn(style) ? '' : `-${specHash(spec).slice(0, 12)}`;
  const mono = [spec.variants.light, spec.variants.dark].some((v) =>
    Object.values(v.type).some((f) => f.family === 'mono'),
  );
  if (!mono) return `${fingerprint}-${style}${own}`;
  monoHash ??= createHash('sha256').update(monoFontBytes()).digest('hex').slice(0, 12);
  return `${fingerprint}-${style}${own}-${monoHash}`;
}

/** `attrs.highlight` changes the drawing; appended only when present so existing names stay stable. */
const highlightOf = (attrs: Record<string, unknown> | undefined): unknown[] =>
  attrs && attrs.highlight !== undefined ? [attrs.highlight] : [];

/** JSON text with the keys of every object in code-unit order (the panel value, whatever the order it was given in). */
function canonicalJson(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    typeof x === 'object' && x !== null && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x,
  );
}

/** Hash of exactly what influences the drawing (not attrs, meta, provenance or reasons) plus the engine fingerprint. */
export function contentHash(g: Graph, engine: string, req: RenderRequest): string {
  // draw fields are appended only when present (fixed field order), so graphs without `draw` keep their names
  const noteEdges = new Set(
    (g.draw?.notes ?? []).flatMap((x) => (x.edge === undefined ? [] : [x.edge])),
  );
  const drawMode = inDrawMode(g);
  const drawn: unknown[] = [
    g.directed,
    g.nodes.map((n) => [
      n.id,
      n.label ?? null,
      n.kind ?? null,
      n.group ?? null,
      n.unresolved === true,
      ...highlightOf(n.attrs),
      ...(n.draw
        ? [
            [
              'd',
              n.draw.subtitle ?? null,
              n.draw.description ?? null,
              n.draw.badge ?? null,
              n.draw.emphasis ?? null,
              ...(n.draw.shape !== undefined ||
              n.draw.role !== undefined ||
              n.draw.tone !== undefined
                ? [n.draw.shape ?? null, n.draw.role ?? null, n.draw.tone ?? null]
                : []),
              ...(n.draw.compartments !== undefined
                ? [
                    n.draw.compartments.map((k) => [
                      k.title ?? null,
                      k.more ?? null,
                      k.rows.map((r) => [r.name, r.type ?? null, r.vis ?? null, r.key ?? null]),
                    ]),
                  ]
                : []),
            ],
          ]
        : []),
    ]),
    g.edges.map((e) => [
      e.source,
      e.target,
      e.label ?? null,
      e.unresolved === true,
      ...highlightOf(e.attrs),
      ...(drawMode ? [['k', e.kind ?? null]] : []), // the legend prints edge kinds
      ...(e.draw
        ? [
            [
              'd',
              e.draw.style ?? null,
              e.draw.step ?? null,
              e.draw.emphasis ?? null,
              ...(e.draw.head !== undefined || e.draw.tail !== undefined
                ? [e.draw.head ?? null, e.draw.tail ?? null]
                : []),
              ...(e.draw.endLabels !== undefined
                ? [[e.draw.endLabels.head ?? null, e.draw.endLabels.tail ?? null]]
                : []),
              ...(e.draw.spine === true ? ['spine'] : []),
              ...(e.draw.tone !== undefined ? [['tone', e.draw.tone]] : []),
            ],
          ]
        : []),
      ...(e.id !== undefined && noteEdges.has(e.id) ? [['i', e.id]] : []),
    ]),
    g.groups.map((x) => [x.id, x.label ?? null, x.parent ?? null]),
  ];
  if (g.draw)
    drawn.push([
      'd',
      g.draw.title ?? null,
      g.draw.takeaway ?? null,
      g.draw.legend ?? 'auto',
      (g.draw.notes ?? []).map((x) => [x.text, x.on ?? null, x.edge ?? null]),
      // only when given, so the names of every older graph stay as they were
      ...(g.draw.legendLabels !== undefined
        ? [g.draw.legendLabels.map((x) => [x.key, x.label])]
        : []),
      // the raw dress value (schema-to-dressed-er.md D4, K2): every value gets its own name
      ...(g.draw.dress !== undefined
        ? [['dress', g.draw.dress.numbers ?? null, g.draw.dress.domains ?? null]]
        : []),
      // only when non-empty (empty draws as no key): the whole panel value, keys in sorted order
      ...(g.draw.panels !== undefined && g.draw.panels.length > 0
        ? [['panels', canonicalJson(g.draw.panels)]]
        : []),
    ]);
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
 * PNG rendering, validation, then writes: everything is validated before the first byte is written and a write
 * failure removes what this call created (`publishOut`); the PNG step only gets the time the layout step left over.
 */
export async function finishRender(f: FinishInput, sandbox: Sandbox): Promise<Finished> {
  const wantPng = f.format !== 'svg';
  const variants: PngVariant[] = [];
  if (wantPng) variants.push(getPngScale() === 2 ? FULL_PNG_2X : FULL_PNG);
  if (f.preview) variants.push(PREVIEW_PNG);
  const remaining = f.budgetEnd - Date.now();
  if (variants.length && remaining <= 0)
    throw new DiagramError('TIMEOUT', `render exceeded ${f.timeoutMs} ms`, {
      expected: `<= ${f.timeoutMs} ms`,
    });
  const pngs = variants.length
    ? await runInWorker(
        { kind: 'png', svg: f.svg, variants, endAt: f.budgetEnd },
        f.timeoutMs,
        f.budgetEnd,
      )
    : [];
  // the byte-cap retries stopped at the call's deadline: the same report as a worker timeout
  if (pngs.some((p) => p.timedOut))
    throw new DiagramError('TIMEOUT', `render exceeded ${f.timeoutMs} ms`, {
      expected: `<= ${f.timeoutMs} ms`,
      hint: 'use format "svg", a smaller input, or raise limits.timeoutMs',
    });
  const full = wantPng ? pngs[0] : undefined;
  const prev = f.preview ? pngs[wantPng ? 1 : 0] : undefined;
  if (full?.overCap)
    throw new DiagramError('LIMIT_EXCEEDED', 'PNG exceeds the size cap even when downscaled', {
      hint: 'use format "svg" or a smaller input',
    });

  const out: { kind: RenderedFile['kind']; name: string; data: string | Uint8Array }[] = [];
  if (f.format !== 'png') out.push({ kind: 'svg', name: f.names.svg, data: f.svg });
  out.push({ kind: 'source', name: f.names.source, data: f.sourceText });
  if (full) out.push({ kind: 'png', name: f.names.png, data: full.png });
  const paths = sandbox.publishOut(out);
  const files: RenderedFile[] = out.map((o, i) => ({
    kind: o.kind,
    path: paths[i]!,
    bytes: typeof o.data === 'string' ? Buffer.byteLength(o.data) : o.data.length,
  }));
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
  assertConfiguredLimits(g, sandbox);
  const budgetEnd = t0 + req.timeoutMs;
  const base = `${req.name ? `${req.name}-` : ''}${req.stem ?? 'graph'}-${contentHash(g, engine, req)}`;
  const opts = { theme: req.theme, rankdir: req.rankdir };

  // fail on bad names before doing any work
  const names = {
    svg: `${base}.svg`,
    png: `${base}.png`,
    source: `${base}${engine === 'graphviz' ? '.dot' : '.json'}`,
  };
  for (const nm of Object.values(names)) sandbox.resolveOutPath(nm);

  // one slot for the whole render: layout, PNG and publication (the PNG step must not queue behind newcomers)
  const fin = await withRenderSlot(budgetEnd, async () => {
    const svgRes = await runInWorker({ kind: engine, graph: g, opts }, req.timeoutMs, budgetEnd);
    const finished = await finishRender(
      {
        svg: svgRes.svg,
        sourceText: req.sourceText ?? svgRes.source,
        names,
        format: req.format,
        preview: req.preview,
        timeoutMs: req.timeoutMs,
        budgetEnd,
      },
      sandbox,
    );
    return {
      ...finished,
      truncatedLabels: svgRes.truncatedLabels ?? 0,
      unattachedLabels: svgRes.unattachedLabels ?? 0,
      size: svgSize(svgRes.svg),
    };
  });

  return {
    engine,
    files: fin.files,
    stats: {
      nodes: g.nodes.length,
      edges: g.edges.length,
      groups: g.groups.length,
      unresolved:
        g.nodes.filter((n) => n.unresolved).length + g.edges.filter((e) => e.unresolved).length,
      truncatedLabels: fin.truncatedLabels,
      ...(fin.unattachedLabels > 0 ? { unattachedLabels: fin.unattachedLabels } : {}),
      ...(fin.pngWidth ? { pngWidth: fin.pngWidth, pngHeight: fin.pngHeight } : {}),
      durationMs: Date.now() - t0,
    },
    size: fin.size,
    ...(fin.preview ? { preview: fin.preview } : {}),
  };
}

/** Width and height written on the root `<svg>` element of a picture this module drew (0 when absent). */
function svgSize(svg: string): { width: number; height: number } {
  const head = svg.slice(0, 400);
  const num = (name: string): number =>
    Number(new RegExp(`\\s${name}="(\\d+(?:\\.\\d+)?)"`).exec(head)?.[1] ?? 0);
  return { width: num('width'), height: num('height') };
}
