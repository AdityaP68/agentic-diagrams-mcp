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
