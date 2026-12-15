// Render jobs. They run inside a worker thread (see pool.ts) so a hard timeout can terminate them.
// Pure and worker-safe: no fs writes (this file runs under Node type stripping in tests, so DiagramError is written erasable).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { instance, type Viz } from '@viz-js/viz';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { parsePanels } from '../ir/panels.ts';
import type { Graph } from '../ir/schema.ts';
import { renderFs } from '../fs/render/index.ts';
import type { FsKind, FsRenderOpts } from '../fs/render/index.ts';
import type { FsNode } from '../fs/walk.ts';
import { CUSTOM, type CustomName } from './custom/index.ts';
import { toDot } from './dot.ts';
import { layoutElk } from './elk.ts';
import {
  FONT_FAMILY,
  MONO_FONT_FAMILY,
  MONO_FONT_STACK,
  SYSTEM_FONT_STACK,
  fontBytes,
  monoFontBytes,
} from './font.ts';
import { frameSvg } from './draw/frame.ts';
import { attachPanels } from './draw/panels.ts';
import { fixGraphvizDash } from './draw/gv-dash.ts';
import { buildModel, countTruncated, type Model, type RenderOptions } from './model.ts';
import type { ThemeName } from './theme.ts';
import { components, mayPack, packColumns, tooElongated } from './pack.ts';
import { layoutDot, readLayout } from './paint/gv-layout.ts';
import { drawSvg } from './paint/paint.ts';
import { DiagramError } from '../errors.ts';

export interface PngVariant {
  maxWidth: number;
  maxHeight: number;
  maxBytes: number;
  /** Pixels per SVG unit before the caps (absent = 1, so the variants of scale 1 hash as before). */
  scale?: number;
}
export type Job =
  | { kind: 'custom'; name: CustomName; payload: unknown }
  | { kind: 'fs'; tree: FsNode; fsKind: FsKind; opts: FsRenderOpts }
  | { kind: 'graphviz'; graph: Graph; opts: RenderOptions }
  | { kind: 'elk'; graph: Graph; opts: RenderOptions }
  | { kind: 'png'; svg: string; variants: PngVariant[]; endAt?: number };

export interface SvgResult {
  svg: string;
  /** DOT text (graphviz) or the ELK input graph as JSON (elk), saved next to the render. */
  source: string;
  /** Labels cut with an ellipsis to fit their boxes (graph renders). */
  truncatedLabels?: number;
  /** Draw-mode ELK graphs: edge labels left without a place clear of the other lines (drawn nearest their own arrow). */
  unattachedLabels?: number;
  /** Renderer-specific numbers (filesystem renders). */
  stats?: { drawn: number; width: number; height: number };
}
export interface PngResult {
  png: Uint8Array;
  width: number;
  height: number;
  /** True when the variant's byte cap could not be met even at the minimum size (or before the deadline). */
  overCap: boolean;
  /** True when the byte-cap retries stopped at the job's deadline (`overCap` is then true too). */
  timedOut?: boolean;
}

/** The smallest retry width is 120 px. */
const MIN_RETRY_WIDTH = 120;

/**
 * The next width of the byte-cap retry: 0.8x (floor). Above scale 1 (`scale1Width` given), a step never skips the
 * width scale 1 would use: when it would fall below it, that width is tried once, then the 0.8x steps go on.
 */
export function nextPngWidth(width: number, scale1Width?: number): number {
  const next = Math.floor(width * 0.8);
  return scale1Width !== undefined && width > scale1Width && next < scale1Width
    ? scale1Width
    : next;
}

let vizPromise: Promise<Viz> | undefined;
let wasmPromise: Promise<void> | undefined;

/** Drop the XML prolog, DOCTYPE and comments (they carry tool versions), and use the system font stack. */
export function normalizeSvg(svg: string): string {
  return (
    svg
      .replace(/<\?xml[^>]*\?>\s*/g, '')
      .replace(/<!DOCTYPE[^>]*>\s*/g, '')
      .replace(/<!--[\s\S]*?-->\s*/g, '')
      .replace(
        new RegExp(`font-family="${MONO_FONT_FAMILY}"`, 'g'),
        `font-family="${MONO_FONT_STACK}"`,
      )
      .replace(
        new RegExp(`font-family="${FONT_FAMILY}"`, 'g'),
        `font-family="${SYSTEM_FONT_STACK}"`,
      )
      .trim() + '\n'
  );
}

/**
 * The side panels of the graph's `draw.panels`, drawn beside the framed picture (panels-for-lifecycle-and-graph.md
 * G5, G6). The worker never trusts its caller: the panels are parsed again here and a failure is an internal error.
 * No panels (absent or empty): the picture as it is, byte for byte.
 */
function withPanels(
  graph: Graph,
  framedSvg: string,
  theme: ThemeName,
): { svg: string; cuts: number } {
  const given: unknown = graph.draw?.panels;
  if (given === undefined) return { svg: framedSvg, cuts: 0 };
  const panels = parsePanels(given);
  if (!panels) throw new Error('draw.panels failed validation in the worker');
  if (panels.length === 0) return { svg: framedSvg, cuts: 0 };
  const drawn = attachPanels(framedSvg, panels, theme);
  return { svg: drawn.svg, cuts: drawn.cuts };
}

/** Draw mode: fix the dashes Graphviz cannot set, wrap the picture in the frame, then add the panels. Otherwise the result as it is. */
function finishDraw(
  m: ReturnType<typeof buildModel>,
  r: SvgResult,
  truncatedLabels: number,
  graph: Graph,
  opts: RenderOptions,
): SvgResult {
  if (!m.draw) return { ...r, truncatedLabels };
  const framed = frameSvg(fixGraphvizDash(r.svg, m), m);
  const panelled = withPanels(graph, framed.svg, opts.theme);
  return {
    ...r,
    svg: panelled.svg,
    truncatedLabels: truncatedLabels + framed.cuts + panelled.cuts,
  };
}

async function graphviz(graph: Graph, opts: RenderOptions): Promise<SvgResult> {
  const m = buildModel(graph, opts);
  const truncatedLabels = countTruncated(m);
  const viz = await (vizPromise ??= instance());
  if (m.shapeMode) return graphvizShaped(viz, m, graph, opts, truncatedLabels);
  const first = renderDot(viz, toDot(m, opts.rankdir));
  const size = /<svg width="([\d.]+)pt" height="([\d.]+)pt"/.exec(first.svg);
  if (!mayPack(m, 'graphviz') || !size || !tooElongated(Number(size[1]), Number(size[2])))
    return finishDraw(m, first, truncatedLabels, graph, opts);
  const count = components(m).length;
  if (count < 2) return finishDraw(m, first, truncatedLabels, graph, opts);
  return finishDraw(
    m,
    renderDot(viz, toDot(m, opts.rankdir, packColumns(m, count))),
    truncatedLabels,
    graph,
    opts,
  );
}

/** Shape mode: Graphviz lays out (json0), the shared painter draws; the saved source is the layout DOT. */
function graphvizShaped(
  viz: Viz,
  m: Model,
  graph: Graph,
  opts: RenderOptions,
  truncatedLabels: number,
): SvgResult {
  const run = (columns: number) => {
    const dot = layoutDot(m, opts.rankdir, columns);
    const r = viz.render(dot, { format: 'json0', engine: 'dot' });
    if (r.status !== 'success') throw new DiagramError('INTERNAL', 'graphviz layout failed');
    return { dot, laid: readLayout(m, r.output) };
  };
  let got = run(0);
  if (mayPack(m, 'graphviz') && tooElongated(got.laid.width, got.laid.height)) {
    const count = components(m).length;
    if (count >= 2) got = run(packColumns(m, count));
  }
  const framed = frameSvg(drawSvg(m, got.laid), m);
  const panelled = withPanels(graph, framed.svg, opts.theme);
  return {
    svg: panelled.svg,
    source: got.dot,
    truncatedLabels: truncatedLabels + framed.cuts + panelled.cuts,
  };
}

function renderDot(viz: Viz, dot: string): SvgResult {
  const r = viz.render(dot, { format: 'svg', engine: 'dot' });
  if (r.status !== 'success') {
    throw new Error(
      `graphviz failed: ${r.errors
        .map((e) => e.message)
        .join('; ')
        .slice(0, 500)}`,
    );
  }
  return { svg: normalizeSvg(r.output), source: dot };
}

async function elk(graph: Graph, opts: RenderOptions): Promise<SvgResult> {
  const m = buildModel(graph, opts);
  const { unattachedLabels, ...r } = await layoutElk(m, opts.rankdir);
  if (!m.draw) return { ...r, truncatedLabels: countTruncated(m) };
  const framed = frameSvg(r.svg, m);
  const panelled = withPanels(graph, framed.svg, opts.theme);
  return {
    ...r,
    svg: panelled.svg,
    truncatedLabels: countTruncated(m) + framed.cuts + panelled.cuts,
    ...(unattachedLabels > 0 ? { unattachedLabels } : {}),
  };
}

function initResvg(): Promise<void> {
  const wasmPath = createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm');
  return (wasmPromise ??= initWasm(readFileSync(wasmPath)));
}

/**
 * The fonts resvg gets for a drawing. The mono face is loaded only for drawings that use it: glyphs missing from the
 * sans would otherwise fall back to the mono face and change the bytes of classic PNGs.
 */
export function pngFontOptions(svg: string) {
  const usesMono = svg.includes(MONO_FONT_STACK);
  return {
    fontBuffers: usesMono ? [fontBytes(), monoFontBytes()] : [fontBytes()],
    loadSystemFonts: false,
    defaultFontFamily: FONT_FAMILY,
    sansSerifFamily: FONT_FAMILY,
    serifFamily: FONT_FAMILY,
    monospaceFamily: usesMono ? MONO_FONT_FAMILY : FONT_FAMILY,
  };
}

/**
 * The PNG variants of an SVG. Each variant renders once at least; its byte-cap retries stop at `endAt` (epoch ms) with
 * `timedOut`, so a slow retry chain ends with a TIMEOUT report instead of the worker's hard timeout.
 */
async function png(svg: string, variants: PngVariant[], endAt?: number): Promise<PngResult[]> {
  await initResvg();
  const font = pngFontOptions(svg);
  // PNG always uses the bundled font so output is identical on every machine
  const forPng = svg
    .split(SYSTEM_FONT_STACK)
    .join(FONT_FAMILY)
    .split(MONO_FONT_STACK)
    .join(MONO_FONT_FAMILY);
  const probe = new Resvg(forPng, { font });
  const natural = { w: probe.width, h: probe.height };
  probe.free();
  return variants.map((v) => {
    const scale = v.scale ?? 1;
    // at scale 2 the byte-cap retry does not skip the width scale 1 would use (the caps of scale 1 = caps / scale)
    const scale1Width =
      scale > 1
        ? Math.max(
            1,
            Math.min(
              natural.w,
              Math.floor(v.maxWidth / scale),
              Math.floor(((v.maxHeight / scale) * natural.w) / natural.h),
            ),
          )
        : undefined;
    let width = Math.max(
      1,
      Math.min(natural.w * scale, v.maxWidth, Math.floor((v.maxHeight * natural.w) / natural.h)),
    );
    for (;;) {
      const r = new Resvg(forPng, { font, fitTo: { mode: 'width', value: width } });
      const img = r.render();
      const bytes = img.asPng();
      const out = { png: bytes, width: img.width, height: img.height };
      img.free();
      r.free();
      if (bytes.length <= v.maxBytes) return { ...out, overCap: false };
      const next = nextPngWidth(width, scale1Width);
      if (next < MIN_RETRY_WIDTH) return { ...out, overCap: true };
      if (endAt !== undefined && Date.now() >= endAt)
        return { ...out, overCap: true, timedOut: true };
      width = next;
    }
  });
}

async function fs(tree: FsNode, kind: FsKind, opts: FsRenderOpts): Promise<SvgResult> {
  const r = renderFs(tree, kind, opts);
  return {
    svg: normalizeSvg(r.svg),
    source: '',
    stats: { drawn: r.drawn, width: r.width, height: r.height },
  };
}

export async function runJob(job: Job): Promise<SvgResult | PngResult[]> {
  switch (job.kind) {
    case 'custom':
      return (await CUSTOM[job.name]()).run(job.payload);
    case 'fs':
      return fs(job.tree, job.fsKind, job.opts);
    case 'graphviz':
      return graphviz(job.graph, job.opts);
    case 'elk':
      return elk(job.graph, job.opts);
    case 'png':
      return png(job.svg, job.variants, job.endAt);
  }
}
