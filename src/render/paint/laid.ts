// The engine-neutral result of a layout: what the shared painter reads (spec: docs/knowledge/spec/shapes-and-ends.md,
// "Painting"). Boxes are absolute (the origin is the top-left of the drawing), in the order they are painted: a group
// before the groups and nodes inside it. Pure; worker-safe.

export interface LaidPt {
  x: number;
  y: number;
}
/** A node or group box; `index` is the position in the model's `nodes` or `groups`. */
export interface LaidBox {
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
/** The box of an edge label (top-left corner and size). */
export interface LaidLabel {
  x: number;
  y: number;
  width: number;
  height: number;
}
/**
 * A route from the tail to the head: a polyline (ELK) or a cubic Bezier spline (Graphviz: 3n + 1 points, the first of
 * each segment being the last of the one before).
 */
export interface LaidEdge {
  index: number;
  kind: 'poly' | 'bezier';
  pts: LaidPt[];
  label?: LaidLabel;
}
export interface Laid {
  width: number;
  height: number;
  groups: LaidBox[];
  nodes: LaidBox[];
  edges: LaidEdge[];
}
