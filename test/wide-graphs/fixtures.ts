// Shared builders for the wide-graph tests: Java/Python/TypeScript trees for analyze_types grouping, and graphs for
// the render readability rules (shared group-label prefix, packing of disconnected parts).
import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';
import { renderGraph, type RenderRequest } from '../../src/render/index.ts';
import { Sandbox } from '../../src/sandbox.ts';

// ---- analyze_types trees -------------------------------------------------------------------------------------

const J = 'src/main/java';
export const JAVA_FILES: Record<string, string> = {
  [`${J}/org/acme/model/BaseEntity.java`]:
    'package org.acme.model;\npublic class BaseEntity { protected int id; }\n',
  [`${J}/org/acme/model/NamedEntity.java`]:
    'package org.acme.model;\npublic class NamedEntity extends BaseEntity { private String name; }\n',
  [`${J}/org/acme/owner/Owner.java`]:
    'package org.acme.owner;\nimport org.acme.model.BaseEntity;\npublic class Owner extends BaseEntity { private String city; }\n',
  [`${J}/org/acme/owner/Pet.java`]:
    'package org.acme.owner;\nimport org.acme.model.NamedEntity;\npublic class Pet extends NamedEntity { private Owner owner; }\n',
  [`${J}/org/acme/owner/PetController.java`]:
    'package org.acme.owner;\npublic class PetController { private Owner owner; private Pet pet; }\n',
  [`${J}/org/acme/vet/Vet.java`]:
    'package org.acme.vet;\nimport org.acme.model.NamedEntity;\npublic class Vet extends NamedEntity { }\n',
  [`${J}/org/acme/App.java`]: 'package org.acme;\npublic class App extends MissingBase { }\n',
  // two types directly in the analyzed directory: still no group in folder mode
  [`${J}/Top.java`]: 'public class Top { }\n',
  [`${J}/Top2.java`]: 'public class Top2 { }\n',
};
export const JAVA_ROOT = J;

export const PY_FILES: Record<string, string> = {
  'pkg/a/x.py': 'class X:\n    pass\n',
  'pkg/a/y.py': 'class Y:\n    pass\n',
  'pkg/b/z.py': 'class Z:\n    pass\n',
  'top.py': 'class Top:\n    pass\n',
};

export const TS_FILES: Record<string, string> = {
  'src/a/x.ts': 'export class X {}\n',
  'src/a/y.ts': 'export class Y {}\n',
  'src/b/z.ts': 'export class Z {}\n',
  'top.ts': 'export class Top {}\n',
};

/** Hub (dir h, with H2), L1 (dir l, extends Hub), L2 (dir l, unconnected), Z (dir z, unconnected). */
export const TRUNCATION_FILES: Record<string, string> = {
  'h/Hub.java': 'package h;\npublic class Hub { }\n',
  'h/H2.java': 'package h;\npublic class H2 extends Hub { }\n',
  'l/L1.java': 'package l;\nimport h.Hub;\npublic class L1 extends Hub { }\n',
  'l/L2.java': 'package l;\npublic class L2 { }\n',
  'z/Z.java': 'package z;\npublic class Z { }\n',
};

// ---- render graphs -------------------------------------------------------------------------------------------

export const mkGraph = (g: {
  nodes: { id: string; label?: string; group?: string }[];
  edges?: [string, string][];
  groups?: { id: string; label: string; parent?: string }[];
}): Graph =>
  GraphSchema.parse({
    version: 1,
    directed: true,
    nodes: g.nodes,
    edges: (g.edges ?? []).map(([source, target]) => ({ source, target })),
    groups: g.groups ?? [],
    meta: {},
  });

/** Groups with the given labels, each with two connected nodes, plus a cross-group edge. */
export function labelledGroups(labels: string[]): Graph {
  const nodes: { id: string; label: string; group: string }[] = [];
  const edges: [string, string][] = [];
  const groups = labels.map((label, i) => {
    nodes.push({ id: `a${i}`, label: `Alpha${i}`, group: `g${i}` });
    nodes.push({ id: `b${i}`, label: `Beta${i}`, group: `g${i}` });
    edges.push([`a${i}`, `b${i}`]);
    if (i > 0) edges.push([`a${i - 1}`, `a${i}`]);
    return { id: `g${i}`, label };
  });
  return mkGraph({ nodes, edges, groups });
}

export const PETCLINIC_PREFIX = 'org/acme/petclinic/';
export const petclinicSharedPrefix = (): Graph =>
  labelledGroups(['owner', 'vet', 'model'].map((n) => PETCLINIC_PREFIX + n));

/**
 * About 27 nodes in 8 flat groups (all labelled under one prefix): the first four groups hold a small inheritance tree
 * (child -> parent), the last four hold unconnected nodes, plus 7 ungrouped isolated nodes. 15 components.
 */
export function petclinicLike(): Graph {
  const names = ['model', 'owner', 'vet', 'visit', 'system', 'util', 'web', 'config'];
  const nodes: { id: string; label: string; group?: string }[] = [];
  const edges: [string, string][] = [];
  const groups = names.map((n, gi) => {
    const count = gi < 4 ? 3 : 2;
    for (let k = 0; k < count; k++)
      nodes.push({ id: `${n}${k}`, label: `${n}Type${k}`, group: `g-${n}` });
    if (gi < 4) {
      edges.push([`${n}1`, `${n}0`]);
      edges.push([`${n}2`, `${n}0`]);
    }
    return { id: `g-${n}`, label: `${PETCLINIC_PREFIX}${n}` };
  });
  for (let i = 0; i < 7; i++) nodes.push({ id: `iso${i}`, label: `Isolated${i}` });
  return mkGraph({ nodes, edges, groups });
}

export const isolatedNodes = (n: number): Graph =>
  mkGraph({ nodes: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, label: `Node ${i}` })) });

export const chain = (n: number): Graph =>
  mkGraph({
    nodes: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, label: `Step ${i}` })),
    edges: Array.from({ length: n - 1 }, (_, i): [string, string] => [`c${i}`, `c${i + 1}`]),
  });

export const twoSmallChains = (): Graph =>
  mkGraph({
    nodes: ['p0', 'p1', 'q0', 'q1'].map((id) => ({ id, label: id.toUpperCase() })),
    edges: [
      ['p0', 'p1'],
      ['q0', 'q1'],
    ],
  });

// ---- rendering helpers ---------------------------------------------------------------------------------------

export function makeSandbox(): Sandbox {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'wide-graphs-')));
  return new Sandbox({ readRoots: [tmp], outDir: join(tmp, 'out') });
}

export const req = (over: Partial<RenderRequest> = {}): RenderRequest => ({
  engine: 'graphviz',
  format: 'svg',
  theme: 'light',
  rankdir: 'TB',
  preview: false,
  timeoutMs: 60_000,
  ...over,
});

export async function renderSvg(
  sb: Sandbox,
  graph: Graph,
  over: Partial<RenderRequest> = {},
): Promise<string> {
  const r = await renderGraph(graph, req(over), sb);
  return readFileSync(r.files.find((f) => f.kind === 'svg')!.path, 'utf8');
}

/** Width and height of the drawing from the root svg element (Graphviz writes `pt` units). */
export function svgSize(svg: string): { w: number; h: number } {
  const tag = /<svg\b[^>]*>/.exec(svg)![0];
  const num = (name: string) => {
    const m = new RegExp(`\\s${name}="([\\d.]+)`).exec(tag);
    return m ? Number(m[1]) : NaN;
  };
  let w = num('width');
  let h = num('height');
  if (Number.isNaN(w) || Number.isNaN(h)) {
    const vb = /viewBox="([-\d.\s]+)"/.exec(tag)![1]!.trim().split(/\s+/).map(Number);
    w = vb[2]!;
    h = vb[3]!;
  }
  return { w, h };
}

export const countClass = (svg: string, cls: string): number =>
  [...svg.matchAll(new RegExp(`class="${cls}[" ]`, 'g'))].length;

/** Class name used for group boxes by each engine. */
export const GROUP_CLASS = { graphviz: 'cluster', elk: 'group' } as const;
