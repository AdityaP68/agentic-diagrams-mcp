// Entry for the M5 worker module: model + theme in, SVG out. Pure; worker-safe.
import type { DsModel } from '../../ds/model.ts';
import type { TraceModel } from '../../ds/trace/types.ts';
import type { ThemeName } from '../theme.ts';
import { drawAdjList, drawAdjMatrix, drawGraph, drawUnionFind } from './graphs.ts';
import { pal, wrapSvg, type Frag } from './kit.ts';
import { drawArray, drawLinear, drawList } from './linear.ts';
import { drawSheet } from './sheet.ts';
import { drawHash, drawLru, drawSkip } from './tables.ts';
import {
  drawBfsDfs,
  drawCallStack,
  drawDp,
  drawRecursion,
  drawSorting,
  type FrameFrag,
} from './traces.ts';
import { drawBTree, drawHeap, drawSegTree, drawTree, drawTrie } from './trees.ts';

export interface Drawn {
  svg: string;
  width: number;
  height: number;
  drawn: number;
}

export function drawStructure(m: DsModel, theme: ThemeName): Drawn {
  const p = pal(theme);
  let f: Frag;
  switch (m.kind) {
    case 'array':
      f = drawArray(m, p, '');
      break;
    case 'singly-linked-list':
    case 'doubly-linked-list':
    case 'circular-linked-list':
      f = drawList(m, p, '');
      break;
    case 'stack':
    case 'queue':
    case 'deque':
      f = drawLinear(m, p, '');
      break;
    case 'bst':
    case 'avl-tree':
    case 'red-black-tree':
      f = drawTree(m, p, '');
      break;
    case 'heap':
      f = drawHeap(m, p, '');
      break;
    case 'trie':
      f = drawTrie(m, p, '');
      break;
    case 'b-tree':
      f = drawBTree(m, p, '');
      break;
    case 'segment-tree':
      f = drawSegTree(m, p, '');
      break;
    case 'graph':
      f = drawGraph(m, p, '');
      break;
    case 'adjacency-list':
      f = drawAdjList(m, p, '');
      break;
    case 'adjacency-matrix':
      f = drawAdjMatrix(m, p, '');
      break;
    case 'union-find':
      f = drawUnionFind(m, p, '');
      break;
    case 'hash-table':
      f = drawHash(m, p, '');
      break;
    case 'lru-cache':
      f = drawLru(m, p, '');
      break;
    case 'skip-list':
      f = drawSkip(m, p, '');
      break;
  }
  return { svg: wrapSvg(f.w, f.h, p, f.svg), width: f.w, height: f.h, drawn: f.drawn };
}

const SORT_NAMES = { bubble: 'Bubble', insertion: 'Insertion', merge: 'Merge', quick: 'Quick' };
const DP_NAMES = { lcs: 'LCS', 'edit-distance': 'Edit distance', knapsack: 'Knapsack' };

/** `m.frames` holds only the frames to draw (their `index` is the position in the whole run). */
export function drawTraceSheet(m: TraceModel, total: number, theme: ThemeName): Drawn {
  const p = pal(theme);
  let frames: FrameFrag[];
  let title: string;
  switch (m.kind) {
    case 'bfs-dfs-trace':
      frames = drawBfsDfs(m, p);
      title = `${m.traversal.toUpperCase()} from ${m.nodes[m.start]}`;
      break;
    case 'recursion-tree':
      frames = drawRecursion(m, p);
      title = `Recursion tree: ${m.calls[0]!.name}(${m.calls[0]!.args})${m.calls.some((c) => c.hit) ? ' with memo' : ''}`;
      break;
    case 'dp-table':
      frames = drawDp(m, p);
      title = `${DP_NAMES[m.problem]} table`;
      break;
    case 'sorting-frames':
      frames = drawSorting(m, p);
      title = `${SORT_NAMES[m.algorithm]} sort`;
      break;
    case 'call-stack-snapshot':
      frames = drawCallStack(m, p);
      title = 'Call stack snapshots';
      break;
  }
  return drawSheet(frames, total, title, p);
}
