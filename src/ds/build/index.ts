// Dispatch from (kind, validated params) to the built model. Pure.
import type { Built } from '../common.ts';
import type { DsModel } from '../model.ts';
import { buildBTree } from './btree.ts';
import { buildGraph, buildUnionFind } from './graphs.ts';
import { buildHeap } from './heap.ts';
import { buildArray, buildLinear, buildList } from './linear.ts';
import { buildSegTree } from './segtree.ts';
import { buildHash, buildLru, buildSkipList } from './tables.ts';
import { buildTrie } from './trie.ts';
import { buildTree } from './trees.ts';

// params were validated by the zod schema for `kind`, so the casts below only narrow
/* eslint-disable @typescript-eslint/no-explicit-any */
export function buildStructure(kind: string, p: any): Built<DsModel> {
  switch (kind) {
    case 'array':
      return buildArray(p);
    case 'singly-linked-list':
    case 'doubly-linked-list':
    case 'circular-linked-list':
      return buildList(kind, p);
    case 'stack':
    case 'queue':
    case 'deque':
      return buildLinear(kind, p);
    case 'bst':
    case 'avl-tree':
    case 'red-black-tree':
      return buildTree(kind, p);
    case 'heap':
      return buildHeap(p);
    case 'trie':
      return buildTrie(p);
    case 'b-tree':
      return buildBTree(p);
    case 'segment-tree':
      return buildSegTree(p);
    case 'graph':
    case 'adjacency-list':
    case 'adjacency-matrix':
      return buildGraph(kind, p);
    case 'union-find':
      return buildUnionFind(p);
    case 'hash-table':
      return buildHash(p);
    case 'lru-cache':
      return buildLru(p);
    case 'skip-list':
      return buildSkipList(p);
    default:
      throw new Error(`unknown kind ${kind}`);
  }
}
