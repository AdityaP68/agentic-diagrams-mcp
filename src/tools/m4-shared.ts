// Shared pieces of the M4 tools: render option schema and the structured render summary.
import { z } from 'zod';
import type { ToolResult } from '../errors.ts';
import type { RenderOutcome, RenderOptions } from '../graph/render.ts';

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
