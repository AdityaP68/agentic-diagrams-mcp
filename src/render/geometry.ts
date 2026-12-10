// The geometry of a draw-mode graph on ELK as plain numbers (a test and benchmark seam; the render path uses the same
// layout through `layoutElkLaid`). Pure: no fs, no time, no randomness. Coordinates are the layout's own system, before
// the frame (title, legend, notes) is added.
import { inDrawMode } from '../ir/draw-mode.ts';
import type { Graph } from '../ir/schema.ts';
import { layoutElkLaid } from './elk.ts';
import { buildModel } from './model.ts';

export interface GeometryRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Geometry {
  width: number;
  height: number;
  /** Position in the IR `nodes` array. */
  nodes: ({ index: number } & GeometryRect)[];
  groups: ({ index: number } & GeometryRect)[];
  /** Routes from tail to head; the label box is as the painter places it. */
  edges: { index: number; points: [number, number][]; label?: GeometryRect }[];
}

export interface GeometryOptions {
  engine: 'elk';
  theme?: 'light' | 'dark';
}

/** The layout of `graph` (already parsed) in draw mode. Rejects on a graph that is not in draw mode. */
export async function graphGeometry(graph: Graph, opts: GeometryOptions): Promise<Geometry> {
  if (opts.engine !== 'elk') throw new Error('graphGeometry supports the elk engine only');
  if (!inDrawMode(graph)) throw new Error('graphGeometry needs a graph in draw mode');
  const m = buildModel(graph, { theme: opts.theme ?? 'light', rankdir: 'TB' });
  const { laid } = await layoutElkLaid(m, 'TB');
  const rect = (b: { index: number; x: number; y: number; w: number; h: number }) => ({
    index: b.index,
    x: b.x,
    y: b.y,
    w: b.w,
    h: b.h,
  });
  return {
    width: laid.width,
    height: laid.height,
    nodes: laid.nodes.map(rect).sort((a, b) => a.index - b.index),
    groups: laid.groups.map(rect).sort((a, b) => a.index - b.index),
    edges: laid.edges
      .map((e) => ({
        index: e.index,
        points: e.pts.map((p): [number, number] => [p.x, p.y]),
        ...(e.label
          ? { label: { x: e.label.x, y: e.label.y, w: e.label.width, h: e.label.height } }
          : {}),
      }))
      .sort((a, b) => a.index - b.index),
  };
}
