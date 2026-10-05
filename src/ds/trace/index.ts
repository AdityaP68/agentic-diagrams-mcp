// Dispatch from (trace kind, validated params) to the trace model; frame selection. Pure.
import { CAPS, limit, type Built } from '../common.ts';
import { buildDp } from './dp.ts';
import { buildSorting } from './sorting.ts';
import { buildBfsDfs, buildCallStack, buildRecursion } from './traces.ts';
import type { FrameBase, TraceModel } from './types.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export function buildTrace(kind: string, p: any): Built<TraceModel> {
  let b: Built<TraceModel>;
  switch (kind) {
    case 'bfs-dfs-trace':
      b = buildBfsDfs(p);
      break;
    case 'recursion-tree':
      b = buildRecursion(p);
      break;
    case 'dp-table':
      b = buildDp(p);
      break;
    case 'sorting-frames':
      b = buildSorting(p);
      break;
    case 'call-stack-snapshot':
      b = buildCallStack(p);
      break;
    default:
      throw new Error(`unknown trace kind ${kind}`);
  }
  const total = (b.model.frames as FrameBase[]).length;
  if (total > CAPS.frames)
    throw limit('frame count', total, CAPS.frames, 'use smaller input (fewer steps)');
  return b;
}

/** Indices of the frames drawn on the sheet: "first" is 0..k-1; "spread" is evenly spaced, first and last included. */
export function selectFrames(total: number, maxFrames: number, mode: 'first' | 'spread'): number[] {
  if (total <= maxFrames) return Array.from({ length: total }, (_, i) => i);
  if (mode === 'first') return Array.from({ length: maxFrames }, (_, i) => i);
  if (maxFrames === 1) return [0];
  return Array.from({ length: maxFrames }, (_, i) =>
    Math.round((i * (total - 1)) / (maxFrames - 1)),
  );
}
