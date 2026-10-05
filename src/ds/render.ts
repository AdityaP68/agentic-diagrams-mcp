// Main-thread orchestration for render_data_structure / render_algorithm_trace: validate, build, render, report.
import { ModelError } from './common.ts';
import { buildStructure } from './build/index.ts';
import { buildTrace, selectFrames } from './trace/index.ts';
import type { FrameBase } from './trace/types.ts';
import {
  fromModelError,
  parseDsParams,
  parseTraceParams,
  type DsKind,
  type TraceKind,
} from './schema.ts';
import type { Config } from '../config.ts';
import { renderCustom } from '../render/custom.ts';
import type { RenderedFile } from '../render/index.ts';
import type { Format } from '../render/index.ts';
import type { Sandbox } from '../sandbox.ts';

export interface RenderOpts {
  format: Format;
  theme: 'light' | 'dark';
  name?: string | undefined;
  preview: boolean;
}

export interface StructureResult {
  kind: string;
  files: RenderedFile[];
  summary: Record<string, unknown>;
  warnings: string[];
  stats: {
    drawn: number;
    width: number;
    height: number;
    pngWidth?: number;
    pngHeight?: number;
    durationMs: number;
  };
  preview?: { width: number; height: number };
  previewPng?: Uint8Array;
}

function guard<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ModelError) throw fromModelError(e);
    throw e;
  }
}

export async function renderStructure(
  kind: DsKind,
  rawParams: unknown,
  o: RenderOpts,
  sandbox: Sandbox,
  config: Config,
): Promise<StructureResult> {
  const t0 = Date.now();
  const params = parseDsParams(kind, rawParams);
  const built = guard(() => buildStructure(kind, params));
  const sourceText = JSON.stringify(
    {
      version: 1,
      tool: 'render_data_structure',
      kind,
      params,
      summary: built.summary,
      warnings: built.warnings,
      model: built.model,
    },
    null,
    1,
  );
  const r = await renderCustom(
    {
      name: 'm5',
      payload: { type: 'ds', model: built.model, theme: o.theme },
      stem: `${o.name ? `${o.name}-` : ''}ds-${kind}`,
      hashParts: [kind, o.theme, sourceText],
      sourceText,
      format: o.format,
      preview: o.preview,
      timeoutMs: config.limits.timeoutMs,
    },
    sandbox,
  );
  return {
    kind,
    files: r.files,
    summary: built.summary,
    warnings: built.warnings,
    stats: {
      drawn: r.stats?.drawn ?? 0,
      width: r.stats?.width ?? 0,
      height: r.stats?.height ?? 0,
      ...(r.pngWidth ? { pngWidth: r.pngWidth, pngHeight: r.pngHeight } : {}),
      durationMs: Date.now() - t0,
    },
    ...(r.preview ? { preview: { width: r.preview.width, height: r.preview.height } } : {}),
    ...(r.preview ? { previewPng: r.preview.png } : {}),
  };
}

export interface TraceOpts extends RenderOpts {
  maxFrames: number;
  frames: 'first' | 'spread';
}
export interface TraceResult {
  kind: string;
  files: RenderedFile[];
  frames: { total: number; drawn: number; indices: number[]; truncated: boolean };
  summary: Record<string, unknown>;
  warnings: string[];
  stats: {
    width: number;
    height: number;
    pngWidth?: number;
    pngHeight?: number;
    durationMs: number;
  };
  preview?: { width: number; height: number };
  previewPng?: Uint8Array;
}

export async function renderTrace(
  kind: TraceKind,
  rawParams: unknown,
  o: TraceOpts,
  sandbox: Sandbox,
  config: Config,
): Promise<TraceResult> {
  const t0 = Date.now();
  const params = parseTraceParams(kind, rawParams);
  const built = guard(() => buildTrace(kind, params));
  const all = built.model.frames as FrameBase[];
  const indices = selectFrames(all.length, o.maxFrames, o.frames);
  const { frames, ...rest } = built.model;
  const sourceText = JSON.stringify(
    {
      version: 1,
      tool: 'render_algorithm_trace',
      kind,
      params,
      summary: built.summary,
      warnings: built.warnings,
      model: rest,
      frames,
      selection: { mode: o.frames, maxFrames: o.maxFrames, indices },
    },
    null,
    1,
  );
  const subset = { ...built.model, frames: indices.map((i) => all[i]!) };
  const r = await renderCustom(
    {
      name: 'm5',
      payload: { type: 'trace', model: subset, total: all.length, theme: o.theme },
      stem: `${o.name ? `${o.name}-` : ''}trace-${kind}`,
      hashParts: [kind, o.theme, sourceText],
      sourceText,
      format: o.format,
      preview: o.preview,
      timeoutMs: config.limits.timeoutMs,
    },
    sandbox,
  );
  return {
    kind,
    files: r.files,
    frames: {
      total: all.length,
      drawn: indices.length,
      indices,
      truncated: indices.length < all.length,
    },
    summary: built.summary,
    warnings: built.warnings,
    stats: {
      width: r.stats?.width ?? 0,
      height: r.stats?.height ?? 0,
      ...(r.pngWidth ? { pngWidth: r.pngWidth, pngHeight: r.pngHeight } : {}),
      durationMs: Date.now() - t0,
    },
    ...(r.preview ? { preview: { width: r.preview.width, height: r.preview.height } } : {}),
    ...(r.preview ? { previewPng: r.preview.png } : {}),
  };
}
