// Graph IR: the only contract between analyzers and renderers. Source of truth for the exported JSON Schema.
import { z } from 'zod';
import { EdgeDrawSchema, GraphDrawSchema, NodeDrawSchema, checkDraw } from './draw.ts';

export const IR_VERSION = 1;
export const MAX_NODES = 50_000;
export const MAX_EDGES = 200_000;
export const MAX_GROUPS = 20_000;
export const MAX_GROUP_DEPTH = 32;

// Ids end up in tooltips and <title> elements: no C0 controls, DEL, or line/paragraph separators.
const Id = z
  .string()
  .min(1)
  .max(512)
  .refine(
    (v) =>
      ![...v].some(
        (c) =>
          c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f || c === '\u2028' || c === '\u2029',
      ),
    {
      message: 'id must not contain control characters',
    },
  );
const Label = z.string().max(2_000);
const Scalar = z.union([z.string().max(2_000), z.number(), z.boolean(), z.null()]);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const AttrKey = z
  .string()
  .max(128)
  .refine((k) => !FORBIDDEN_KEYS.has(k), { message: 'reserved attribute name' });
const AttrRecord = z.record(AttrKey, Scalar);
// z.record silently drops an own "__proto__" key, so reject reserved names on the raw input first.
const Attrs = z
  .preprocess((v, ctx) => {
    if (v && typeof v === 'object' && !Array.isArray(v))
      for (const k of Object.keys(v))
        if (FORBIDDEN_KEYS.has(k))
          ctx.issues.push({
            code: 'custom',
            message: 'reserved attribute name',
            input: v,
            path: [k],
          });
    return v;
  }, AttrRecord)
  .default({});

export const NodeSchema = z.strictObject({
  id: Id,
  label: Label.optional(),
  kind: z.string().max(64).optional(),
  group: Id.optional(),
  attrs: Attrs,
  /** True when the entity could not be resolved statically; never silently dropped. */
  unresolved: z.boolean().optional(),
  reason: z.string().max(500).optional(),
  /** Presentation only (spec: docs/knowledge/spec/draw.md). */
  draw: NodeDrawSchema.optional(),
});

export const EdgeSchema = z.strictObject({
  id: Id.optional(),
  source: Id,
  target: Id,
  kind: z.string().max(64).optional(),
  label: Label.optional(),
  attrs: Attrs,
  unresolved: z.boolean().optional(),
  reason: z.string().max(500).optional(),
  draw: EdgeDrawSchema.optional(),
});

export const GroupSchema = z.strictObject({
  id: Id,
  label: Label.optional(),
  parent: Id.optional(),
  attrs: Attrs,
});

export const ProvenanceSchema = z.strictObject({
  analyzer: z.string().max(128).optional(),
  version: z.string().max(64).optional(),
  notes: z.string().max(1_000).optional(),
});

const GraphBase = z.strictObject({
  version: z.literal(IR_VERSION),
  directed: z.boolean().default(true),
  nodes: z.array(NodeSchema).max(MAX_NODES),
  edges: z.array(EdgeSchema).max(MAX_EDGES).default([]),
  groups: z.array(GroupSchema).max(MAX_GROUPS).default([]),
  meta: Attrs,
  provenance: ProvenanceSchema.optional(),
  draw: GraphDrawSchema.optional(),
});

/**
 * Graph IR with referential integrity: unique ids, edge endpoints and group references exist,
 * and the group hierarchy is acyclic. (Cross-field rules are not expressible in JSON Schema.)
 */
export const GraphSchema = GraphBase.superRefine((g, ctx) => {
  const add = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: 'custom', path, message });
  const nodeIds = new Set<string>();
  g.nodes.forEach((n, i) => {
    if (nodeIds.has(n.id)) add(['nodes', i, 'id'], `duplicate node id "${n.id}"`);
    nodeIds.add(n.id);
  });
  const groupParent = new Map<string, string | undefined>();
  g.groups.forEach((gr, i) => {
    if (groupParent.has(gr.id)) add(['groups', i, 'id'], `duplicate group id "${gr.id}"`);
    else if (nodeIds.has(gr.id))
      add(
        ['groups', i, 'id'],
        `group id "${gr.id}" collides with a node id (nodes and groups share one id namespace)`,
      );
    groupParent.set(gr.id, gr.parent);
  });
  g.groups.forEach((gr, i) => {
    if (gr.parent !== undefined && !groupParent.has(gr.parent))
      add(['groups', i, 'parent'], `unknown group "${gr.parent}"`);
  });
  // Linear cycle detection over the parent forest: 0 = unseen, 1 = on current path, 2 = known acyclic.
  const state = new Map<string, 1 | 2>();
  const cyclic = new Set<string>();
  for (const start of groupParent.keys()) {
    const path: string[] = [];
    let cur: string | undefined = start;
    while (cur !== undefined && groupParent.has(cur) && state.get(cur) !== 2) {
      if (state.get(cur) === 1) {
        for (let k = path.indexOf(cur); k < path.length; k++) cyclic.add(path[k]!);
        break;
      }
      state.set(cur, 1);
      path.push(cur);
      cur = groupParent.get(cur);
    }
    for (const p of path) state.set(p, 2);
  }
  g.groups.forEach((gr, i) => {
    if (cyclic.has(gr.id)) add(['groups', i, 'parent'], `group hierarchy cycle through "${gr.id}"`);
  });
  // Depth of the (acyclic part of the) group forest, memoized so the pass stays linear.
  const depth = new Map<string, number>();
  const depthOf = (id: string): number => {
    const stack: string[] = [];
    let cur: string | undefined = id;
    while (cur !== undefined && groupParent.has(cur) && !cyclic.has(cur) && !depth.has(cur)) {
      stack.push(cur);
      cur = groupParent.get(cur);
    }
    let d = cur !== undefined && depth.has(cur) ? depth.get(cur)! : 0;
    while (stack.length) depth.set(stack.pop()!, ++d);
    return depth.get(id) ?? 0;
  };
  g.groups.forEach((gr, i) => {
    if (!cyclic.has(gr.id) && depthOf(gr.id) > MAX_GROUP_DEPTH)
      add(['groups', i, 'parent'], `groups nest deeper than ${MAX_GROUP_DEPTH} levels`);
  });
  g.nodes.forEach((n, i) => {
    if (n.group !== undefined && !groupParent.has(n.group))
      add(['nodes', i, 'group'], `unknown group "${n.group}"`);
  });
  const edgeIds = new Set<string>();
  g.edges.forEach((e, i) => {
    if (!nodeIds.has(e.source))
      add(['edges', i, 'source'], `edge source "${e.source}" is not a node`);
    if (!nodeIds.has(e.target))
      add(['edges', i, 'target'], `edge target "${e.target}" is not a node`);
    if (e.id !== undefined) {
      if (edgeIds.has(e.id)) add(['edges', i, 'id'], `duplicate edge id "${e.id}"`);
      edgeIds.add(e.id);
    }
  });
  checkDraw(g, nodeIds, add);
});

export type Graph = z.infer<typeof GraphSchema>;
export type GraphNode = z.infer<typeof NodeSchema>;
export type GraphEdge = z.infer<typeof EdgeSchema>;

/** JSON Schema (draft 2020-12) of the structural part of the IR; cross-field rules are enforced by GraphSchema. */
export function graphJsonSchema(): Record<string, unknown> {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'diagram-mcp Graph IR',
    ...(z.toJSONSchema(GraphBase, { io: 'input' }) as Record<string, unknown>),
  };
}
