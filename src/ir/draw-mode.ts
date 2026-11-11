// Pure and worker-safe (the render worker must not import errors.ts): is the graph in draw mode?
/** True when the graph has a `draw` key or any node or edge has one (an empty `{}` counts). */
export function inDrawMode(g: {
  draw?: unknown;
  nodes: { draw?: unknown }[];
  edges: { draw?: unknown }[];
}): boolean {
  if (g.draw !== undefined) return true;
  for (const n of g.nodes) if (n.draw !== undefined) return true;
  for (const e of g.edges) if (e.draw !== undefined) return true;
  return false;
}

/** True when any node `draw` has `shape`, `role` or `tone`, or any edge `draw` has `head` or `tail` (implies draw mode). */
export function inShapeMode(g: {
  nodes: { draw?: { shape?: unknown; role?: unknown; tone?: unknown } | undefined }[];
  edges: { draw?: { head?: unknown; tail?: unknown } | undefined }[];
}): boolean {
  for (const n of g.nodes) {
    const d = n.draw;
    if (d && (d.shape !== undefined || d.role !== undefined || d.tone !== undefined)) return true;
  }
  for (const e of g.edges) {
    const d = e.draw;
    if (d && (d.head !== undefined || d.tail !== undefined)) return true;
  }
  return false;
}
