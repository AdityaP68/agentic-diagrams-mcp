// Small Graph IR builders for the M4 graph tests.
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';

export interface EdgeSpec {
  s: string;
  t: string;
  kind?: string;
  attrs?: Record<string, string | number | boolean | null>;
  unresolved?: boolean;
}

/** Build a valid IR: nodes from ids (kind "file", group = folder when the id has one), edges from specs. */
export function mkGraph(
  ids: string[],
  edges: (EdgeSpec | [string, string])[],
  opts: { groups?: boolean; kinds?: Record<string, string> } = {},
): Graph {
  const dirs = new Set<string>();
  const nodes = ids.map((id) => {
    const slash = id.lastIndexOf('/');
    const dir = slash > 0 && opts.groups ? id.slice(0, slash) : undefined;
    if (dir) {
      let d: string | undefined = dir;
      while (d) {
        dirs.add(d);
        const i = d.lastIndexOf('/');
        d = i > 0 ? d.slice(0, i) : undefined;
      }
    }
    const kind = opts.kinds?.[id] ?? 'file';
    return {
      id,
      label: id.slice(id.lastIndexOf('/') + 1),
      kind,
      ...(kind === 'unresolved' ? { unresolved: true, reason: 'r' } : {}),
      ...(dir ? { group: dir } : {}),
      attrs: {},
    };
  });
  const groups = [...dirs].sort().map((d) => {
    const i = d.lastIndexOf('/');
    return { id: d, label: d.slice(i + 1), ...(i > 0 ? { parent: d.slice(0, i) } : {}), attrs: {} };
  });
  const es = edges.map((e) => {
    const x: EdgeSpec = Array.isArray(e) ? { s: e[0], t: e[1] } : e;
    return {
      source: x.s,
      target: x.t,
      kind: x.kind ?? 'import',
      attrs: x.attrs ?? {},
      ...(x.unresolved ? { unresolved: true, reason: 'r' } : {}),
    };
  });
  return GraphSchema.parse({
    version: 1,
    directed: true,
    nodes,
    edges: es,
    groups,
    meta: {},
  });
}

/** Naive reachability sets (Floyd-Warshall style closure) for cross-checking the optimized algorithms. */
export function naiveReach(ids: string[], pairs: [string, string][]): Map<string, Set<string>> {
  const reach = new Map<string, Set<string>>(ids.map((i) => [i, new Set<string>()]));
  for (const [a, b] of pairs) reach.get(a)!.add(b);
  for (const k of ids)
    for (const i of ids)
      if (reach.get(i)!.has(k)) for (const j of reach.get(k)!) reach.get(i)!.add(j);
  return reach;
}
