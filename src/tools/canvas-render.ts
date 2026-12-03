// render_diagram for kind `canvas` (docs/knowledge/spec/authoring-canvas.md sections 2 to 4): a full spec, or a patch
// `{ base, ops }` on a spec this server saved earlier. The picture is drawn by a worker (layout, routing, painting, the
// layout-phase checks); the spec-phase checks run here. A check error never stops the picture.
import type { Config } from '../config.ts';
import { canvasStats, canvasSummary } from '../diagrams/canvas-checks.ts';
import { applyPatch } from '../diagrams/canvas-patch.ts';
import {
  CANVAS_ID,
  MAX_BASE_BYTES,
  isPatchForm,
  parseCanvas,
  parsePatchForm,
  type CanvasSpec,
} from '../diagrams/canvas.ts';
import { DiagramError, ok } from '../errors.ts';
import type { CanvasStats } from '../render/custom/canvas.ts';
import { renderCustom } from '../render/custom.ts';
import type { Sandbox } from '../sandbox.ts';
import { addPreview } from './context.ts';
import { invalidSpec } from './spec-errors.ts';

/** render_diagram returns at most this many check items; `total` and `counts` still count every finding. */
const RENDER_ITEMS = 10;
const TIMEOUT_MESSAGE =
  'Canvas layout ran out of time; reduce boxes or edges, or raise the time limit.';

export interface CanvasRenderArgs {
  spec: unknown;
  theme: 'light' | 'dark';
  format: 'svg' | 'png' | 'both';
  name: string | undefined;
  preview: boolean;
}

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The spec of a base file this server saved: `{ diagram: "canvas", spec }`, validated as untrusted input. */
function readBase(name: string, sandbox: Sandbox): CanvasSpec {
  const bytes = sandbox.readOutFile(name, MAX_BASE_BYTES); // NOT_FOUND, LIMIT_EXCEEDED, PATH_DENIED
  let doc: unknown;
  try {
    doc = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw invalidSpec('canvas', [
      { path: 'base', expected: 'a canvas source file (JSON)', got: 'not JSON' },
    ]);
  }
  if (!isPlain(doc) || doc['diagram'] !== CANVAS_ID || !Object.hasOwn(doc, 'spec'))
    throw invalidSpec('canvas', [
      { path: 'base', expected: 'a source file of a canvas diagram', got: 'another kind of file' },
    ]);
  const parsed = parseCanvas(doc['spec']);
  if (!parsed.ok) throw invalidSpec('canvas', parsed.issues);
  return parsed.spec;
}

/** The validated spec to draw, and what a patch did. */
function resolveSpec(
  input: unknown,
  sandbox: Sandbox,
): { spec: CanvasSpec; patch?: { applied: number; removedEdges: number } } {
  if (!isPatchForm(input)) {
    const p = parseCanvas(input);
    if (!p.ok) throw invalidSpec('canvas', p.issues);
    return { spec: p.spec };
  }
  const form = parsePatchForm(input);
  if (!form.ok) throw invalidSpec('canvas', form.issues);
  const base = readBase(form.spec.base, sandbox);
  const merged = applyPatch(base, form.spec.ops);
  if (!merged.ok) throw invalidSpec('canvas', merged.issues);
  const p = parseCanvas(merged.spec);
  if (!p.ok) throw invalidSpec('canvas', p.issues);
  return { spec: p.spec, patch: { applied: merged.applied, removedEdges: merged.removedEdges } };
}

export async function renderCanvas(
  args: CanvasRenderArgs,
  config: Config,
  sandbox: Sandbox,
  t0: number,
) {
  const timeoutMs = config.limits.timeoutMs;
  const { spec, patch } = resolveSpec(args.spec, sandbox);
  const r = await renderCustom(
    {
      name: 'canvas',
      payload: { spec, theme: args.theme, budgetEnd: t0 + timeoutMs },
      stem: args.name ? `${args.name}-${CANVAS_ID}` : CANVAS_ID,
      hashParts: [CANVAS_ID, args.theme, spec],
      sourceText: JSON.stringify({ diagram: CANVAS_ID, spec }, null, 2) + '\n',
      format: args.format,
      preview: args.preview,
      timeoutMs: Math.max(1, timeoutMs - (Date.now() - t0)),
    },
    sandbox,
  ).catch((e: unknown) => {
    // the pool's text speaks of graphs; a canvas has its own fixed words and no spec text
    if (e instanceof DiagramError && e.code === 'TIMEOUT')
      throw new DiagramError('TIMEOUT', TIMEOUT_MESSAGE);
    throw e;
  });
  const s = r.stats as unknown as CanvasStats;
  // the worker ran every rule: spec phase on the spec, layout phase on the layout it drew
  const checks = canvasSummary(s.findings, RENDER_ITEMS);
  let truncatedLabels = 0;
  for (const f of s.findings) if (f.code === 'canvas-text-clipped') truncatedLabels++;
  const warnings: string[] = [];
  if (checks.counts.error > 0) warnings.push(`${checks.counts.error} check error(s): see checks`);
  if (truncatedLabels > 0)
    warnings.push(
      `${truncatedLabels} label(s) were shortened with an ellipsis to fit their boxes; the full text is in the SVG tooltips and the saved source`,
    );
  const result = ok({
    kind: CANVAS_ID,
    files: r.files,
    stats: {
      ...canvasStatsWithoutLegend(spec),
      width: s.width,
      height: s.height,
      crossings: s.crossings,
      truncatedLabels,
      ...(r.pngWidth ? { pngWidth: r.pngWidth, pngHeight: r.pngHeight } : {}),
      durationMs: Date.now() - t0,
    },
    checks,
    ...(warnings.length ? { warnings } : {}),
    ...(patch ? { patch } : {}),
    ...(r.preview ? { preview: { width: r.preview.width, height: r.preview.height } } : {}),
  });
  return addPreview(result, r.preview?.png);
}

/** The render stats list boxes, edges, rows, columns, zones (the legend count is a validate_diagram number). */
function canvasStatsWithoutLegend(spec: CanvasSpec) {
  const c = canvasStats(spec);
  return { boxes: c.boxes, edges: c.edges, rows: c.rows, columns: c.columns, zones: c.zones };
}
