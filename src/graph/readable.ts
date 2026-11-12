// The readable pass of the code analyzers' renders: a graph over READABLE_NODES nodes is collapsed (by folder path, or
// by group) to the deepest depth that gives at most that many nodes. Pure: no I/O, no drawing, no file text. Nodes are
// never removed: those that cannot be merged (unresolved, packages, no folder or group) stay as they are ("kept"),
// every other node goes into exactly one box, and every edge weight is either drawn on a line or counted as internal.
import { DiagramError } from '../errors.ts';
import type { Graph } from '../ir/schema.ts';
import { addWeights, collapse, edgeWeight, isPreserved } from './transform.ts';

/** A picture with more nodes than this is collapsed (owner decision O3; a constant on purpose, see the plan, D2). */
export const READABLE_NODES = 60;
/**
 * A collapse is also kept shallower while it still draws more lines than this (a picture with 24 boxes and 100 lines is
 * as unreadable as the original); when no depth meets both limits the depth with the fewest lines among those within the box limit is used (the deepest on a tie), else depth 1.
 */
export const READABLE_EDGES = 40;
/** The deepest depth ever tried; also the cap of the attempts per render. */
export const MAX_ATTEMPT_DEPTH = 32;
/** Group chains are followed this far (the same walk as `collapse`). */
const MAX_GROUP_CHAIN = 64;

export type NotCollapsed = 'under-threshold' | 'no-folders' | 'no-groups';

export interface CollapsedInfo {
  by: 'path' | 'group';
  depth: number;
  from: { nodes: number; edges: number; weight: number };
  to: { nodes: number; edges: number };
  /** Nodes of the result that hold merged nodes. */
  boxes: number;
  /** Nodes of the source that went into a box. */
  merged: number;
  /** Nodes that stayed as they are. */
  kept: number;
  /** Weight of the lines that ran inside one box, plus self-loops on kept nodes (they are not drawn). */
  internalWeight: number;
  overThreshold?: true;
}

export interface ReadableInfo {
  threshold: number;
  collapsed?: CollapsedInfo;
  notCollapsed?: NotCollapsed;
}

export interface ReadableOptions {
  by: 'path' | 'group';
  threshold: number;
  /** Collapse to exactly this depth (analyze_imports `collapseDepth`), whatever the size. */
  explicitDepth?: number;
  /** Epoch milliseconds; past it the pass throws TIMEOUT (never a different depth). */
  deadline: number;
  /** Counts the collapses made (shared with the cap loop of the render). */
  budget?: AttemptBudget;
}

/** Sum of the edge weights of a graph. */
export const totalWeight = (g: Graph): number => {
  let w = 0;
  for (const e of g.edges) w = addWeights(w, edgeWeight(e));
  return w;
};

/** Most folder segments of a node id that `collapse` by path would merge (preserved nodes and root files are out). */
export function maxCollapsibleFolderDepth(g: Graph): number {
  let d = 0;
  for (const n of g.nodes) {
    if (isPreserved(n)) continue;
    const slash = n.id.lastIndexOf('/');
    if (slash > 0) {
      let segs = 1;
      for (let i = 0; i < slash; i++) if (n.id.charCodeAt(i) === 47) segs++;
      if (segs > d) d = segs;
    }
  }
  return d;
}

/** Longest group chain above a node that `collapse` by group would merge (the same 64-step walk). */
export function maxGroupDepth(g: Graph): number {
  const parent = new Map<string, string | undefined>();
  for (const x of g.groups) parent.set(x.id, x.parent);
  const memo = new Map<string, number>();
  const chainLength = (gid: string): number => {
    const known = memo.get(gid);
    if (known !== undefined) return known;
    let len = 0;
    let cur: string | undefined = gid;
    while (cur !== undefined && len < MAX_GROUP_CHAIN) {
      len++;
      cur = parent.get(cur);
    }
    memo.set(gid, len);
    return len;
  };
  let d = 0;
  for (const n of g.nodes) {
    if (isPreserved(n) || n.group === undefined) continue;
    const len = chainLength(n.group);
    if (len > d) d = len;
  }
  return d;
}

/** The numbers of a collapse of `g` (the source) into `out`; `internalWeight` is what the collapse itself reported. */
export function describeCollapse(
  g: Graph,
  out: Graph,
  o: { by: 'path' | 'group'; depth: number; internalWeight: number },
): CollapsedInfo {
  let boxes = 0;
  for (const n of out.nodes) if (n.attrs.collapsed === true) boxes++;
  const kept = out.nodes.length - boxes;
  return {
    by: o.by,
    depth: o.depth,
    from: { nodes: g.nodes.length, edges: g.edges.length, weight: totalWeight(g) },
    to: { nodes: out.nodes.length, edges: out.edges.length },
    boxes,
    merged: g.nodes.length - kept,
    kept,
    internalWeight: o.internalWeight,
  };
}

const timeout = (): DiagramError =>
  new DiagramError('TIMEOUT', 'the readable pass ran out of time before choosing a depth', {
    hint: 'use collapseDepth, or transform_graph (collapse, filter, focus) first',
  });

/** Throws TIMEOUT when `deadline` (epoch milliseconds) has passed. */
export function checkDeadline(deadline: number): void {
  if (Date.now() > deadline) throw timeout();
}

/** Collapses of one render, shared by the readable pass and the cap loop (never more than MAX_ATTEMPT_DEPTH in all). */
export interface AttemptBudget {
  used: number;
}

/** One collapse with the deadline checked first; `internalWeight` includes self-loops on kept nodes. */
export function collapseCounted(
  g: Graph,
  by: 'path' | 'group',
  depth: number,
  deadline: number,
  budget?: AttemptBudget,
): { graph: Graph; internalWeight: number } {
  checkDeadline(deadline);
  if (budget) budget.used++;
  const r = collapse(g, { by, depth });
  const loops = typeof r.stats.keptSelfLoops === 'number' ? r.stats.keptSelfLoops : 0;
  return { graph: r.graph, internalWeight: addWeights(Number(r.stats.internalEdges), loops) };
}

/**
 * Collapse `g` for a readable picture: `explicitDepth` when given; otherwise nothing when the graph is small or has
 * nothing to collapse by; otherwise the deepest depth (at most 32, at least 1) whose result has at most `threshold`
 * nodes, and depth 1 with `overThreshold` when none has. At most 32 collapses, each O(nodes + edges).
 */
export function readableCollapse(
  g: Graph,
  o: ReadableOptions,
): { graph: Graph; info: ReadableInfo } {
  if (o.explicitDepth !== undefined) {
    const r = collapseCounted(g, o.by, o.explicitDepth, o.deadline, o.budget);
    return {
      graph: r.graph,
      info: {
        threshold: o.threshold,
        collapsed: describeCollapse(g, r.graph, {
          by: o.by,
          depth: o.explicitDepth,
          internalWeight: r.internalWeight,
        }),
      },
    };
  }
  if (g.nodes.length <= o.threshold)
    return { graph: g, info: { threshold: o.threshold, notCollapsed: 'under-threshold' } };
  const max = Math.min(
    o.by === 'path' ? maxCollapsibleFolderDepth(g) : maxGroupDepth(g),
    MAX_ATTEMPT_DEPTH,
  );
  if (max === 0)
    return {
      graph: g,
      info: { threshold: o.threshold, notCollapsed: o.by === 'path' ? 'no-folders' : 'no-groups' },
    };
  let last: { graph: Graph; internalWeight: number } | undefined;
  let fewest: { depth: number; r: { graph: Graph; internalWeight: number } } | undefined;
  let depth = max;
  for (; depth >= 1; depth--) {
    last = collapseCounted(g, o.by, depth, o.deadline, o.budget);
    if (last.graph.nodes.length > o.threshold) continue;
    // the deepest depth wins a tie: only a strictly smaller number of lines moves the fallback shallower
    if (!fewest || last.graph.edges.length < fewest.r.graph.edges.length)
      fewest = { depth, r: last };
    if (last.graph.edges.length <= READABLE_EDGES) break;
  }
  if (depth < 1) {
    // no depth meets both limits: of those within the box limit the one with the fewest lines, else depth 1 (the last attempt) stays
    depth = fewest ? fewest.depth : 1;
    last = fewest ? fewest.r : last;
  }
  const chosen = last!;
  const collapsed = describeCollapse(g, chosen.graph, {
    by: o.by,
    depth,
    internalWeight: chosen.internalWeight,
  });
  if (chosen.graph.nodes.length > o.threshold) collapsed.overThreshold = true;
  return { graph: chosen.graph, info: { threshold: o.threshold, collapsed } };
}
