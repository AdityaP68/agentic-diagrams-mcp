// Shared pieces of the M4 tools: render option schema and the structured render summary.
import { z } from 'zod';
import type { ToolResult } from '../errors.ts';
import type { RenderOutcome, RenderOptions } from '../graph/render.ts';

/** The describe text of `detail`, one for the three code analyzers. */
export const detailShape = {
  detail: z
    .enum(['readable', 'full'])
    .default('readable')
    .describe(
      'readable: past 60 nodes collapse with counts, plus title and legend; full: as drawn before',
    ),
};

export const renderShape = {
  render: z.boolean().default(false).describe('Also draw it; big graphs are collapsed by folder'),
  engine: z.enum(['auto', 'graphviz', 'elk']).default('auto'),
  format: z.enum(['svg', 'png', 'both']).default('both'),
  theme: z.enum(['light', 'dark']).default('light'),
  rankdir: z.enum(['TB', 'LR', 'BT', 'RL']).default('TB'),
  highlightCycles: z.boolean().default(true).describe('Highlight cycles in the render'),
  renderExternals: z.boolean().default(false).describe('Draw external package nodes'),
  collapseDepth: z
    .number()
    .int()
    .min(1)
    .max(32)
    .optional()
    .describe('Collapse by folder to this depth before drawing'),
  preview: z.boolean().default(true),
};

export interface RenderArgs {
  render: boolean;
  engine: 'auto' | 'graphviz' | 'elk';
  format: 'svg' | 'png' | 'both';
  theme: 'light' | 'dark';
  rankdir: 'TB' | 'LR' | 'BT' | 'RL';
  highlightCycles: boolean;
  renderExternals: boolean;
  collapseDepth?: number;
  preview: boolean;
  detail?: 'readable' | 'full';
}

export function renderOptions(
  a: RenderArgs,
): Omit<RenderOptions, 'timeoutMs' | 'name'> | undefined {
  if (!a.render) return undefined;
  return {
    engine: a.engine,
    format: a.format,
    theme: a.theme,
    rankdir: a.rankdir,
    highlightCycles: a.highlightCycles,
    hideExternals: !a.renderExternals,
    ...(a.collapseDepth !== undefined ? { collapseDepth: a.collapseDepth } : {}),
    preview: a.preview,
    ...(a.detail !== undefined ? { detail: a.detail } : {}),
  };
}

/** Structured (JSON-safe) summary of a render, without the PNG bytes. */
export function renderSummary(r: RenderOutcome): Record<string, unknown> {
  const x = r.result;
  return {
    status: r.status,
    ...(r.reason ? { reason: r.reason } : {}),
    ...(r.collapsedToDepth !== undefined ? { collapsedToDepth: r.collapsedToDepth } : {}),
    cycles: r.cycles,
    highlighted: r.highlighted,
    shown: r.shown,
    ...(r.readable ? { readable: r.readable } : {}),
    ...(r.rows ? { rows: r.rows } : {}),
    ...(r.rows && x && x.stats.truncatedLabels > 0
      ? { truncatedLabels: x.stats.truncatedLabels }
      : {}),
    ...(x
      ? {
          engine: x.engine,
          files: x.files,
          stats: x.stats,
          ...(x.preview ? { preview: { width: x.preview.width, height: x.preview.height } } : {}),
        }
      : {}),
  };
}

export function addRenderPreview(result: ToolResult, r: RenderOutcome | undefined): void {
  const png = r?.result?.preview?.png;
  if (png)
    result.content.push({
      type: 'image',
      data: Buffer.from(png).toString('base64'),
      mimeType: 'image/png',
    });
}
