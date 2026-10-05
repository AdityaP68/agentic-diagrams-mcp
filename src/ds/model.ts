// Models: the built (invariant-holding) structures that the worker lays out and draws. Plain JSON data.
import type { Key } from './common.ts';

export interface ArrayModel {
  kind: 'array';
  values: Key[];
  highlight: number[];
  pointers: { label: string; index: number }[];
}
export interface ListModel {
  kind: 'singly-linked-list' | 'doubly-linked-list' | 'circular-linked-list';
  values: Key[];
}
export interface LinearModel {
  kind: 'stack' | 'queue' | 'deque';
  values: Key[];
}
/** Binary tree node; `left`/`right` are indexes into `nodes` or -1. */
export interface BinNode {
  key: Key;
  left: number;
  right: number;
  red?: boolean;
  h?: number;
}
export interface TreeModel {
  kind: 'bst' | 'avl-tree' | 'red-black-tree';
  nodes: BinNode[];
  root: number;
}
export interface HeapModel {
  kind: 'heap';
  type: 'min' | 'max';
  values: Key[];
}
export interface TrieModel {
  kind: 'trie';
  /** Node 0 is the root. Children are sorted by character. */
  nodes: { ch: string; children: number[]; end: boolean }[];
}
export interface BTreeModel {
  kind: 'b-tree';
  minDegree: number;
  nodes: { keys: Key[]; children: number[] }[];
  root: number;
}
export interface SegModel {
  kind: 'segment-tree';
  op: 'sum' | 'min' | 'max';
  nodes: { l: number; r: number; value: number; left: number; right: number }[];
  root: number;
  highlight: number[];
}
export interface GraphModel {
  kind: 'graph' | 'adjacency-list' | 'adjacency-matrix';
  nodes: string[];
  edges: { from: number; to: number; weight?: number }[];
  directed: boolean;
  weighted: boolean;
}
export interface UnionFindModel {
  kind: 'union-find';
  elements: Key[];
  parent: number[];
  rank: number[];
}
export interface HashModel {
  kind: 'hash-table';
  mode: 'chaining' | 'open-addressing';
  capacity: number;
  /** Chaining: keys per bucket. */
  buckets: Key[][];
  /** Open addressing: key, null (empty) or {tomb: true}. */
  slots: (Key | null | { tomb: true })[];
}
export interface LruModel {
  kind: 'lru-cache';
  capacity: number;
  /** Most recent first. */
  entries: { key: Key; value?: Key }[];
}
export interface SkipModel {
  kind: 'skip-list';
  keys: Key[];
  heights: number[];
  levels: number;
}

export type DsModel =
  | ArrayModel
  | ListModel
  | LinearModel
  | TreeModel
  | HeapModel
  | TrieModel
  | BTreeModel
  | SegModel
  | GraphModel
  | UnionFindModel
  | HashModel
  | LruModel
  | SkipModel;
