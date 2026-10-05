import { z } from 'zod';
import { ok } from '../errors.ts';
import { DS_KINDS } from '../ds/schema.ts';
import { renderStructure } from '../ds/render.ts';
import { addPreview, safe, type ToolContext } from './context.ts';

const DESCRIPTION = `Draw a data structure from values or operations; the tool BUILDS the structure (so its invariants hold) and renders SVG/PNG plus a saved JSON source into the output directory. Returns file paths, a summary (size, height, ...), warnings and a small PNG preview. Deterministic.
params by kind (Key = number or string up to 64 chars; ordered kinds need all keys of one type; caps give LIMIT_EXCEEDED):
array {values, highlight?: idx[], pointers?: [{label,index}]}; singly-/doubly-/circular-linked-list {values?, ops?: [{op: push_front|push_back|insert|remove|pop_front|pop_back, value?, index?}]}; stack {values?, ops: push|pop}; queue {ops: enqueue|dequeue}; deque {ops: push_front|push_back|pop_front|pop_back};
bst | avl-tree | red-black-tree {keys?, ops?: [{op: insert|delete, key}]}; heap {type?: min|max, values?, build?: insert|heapify, ops?: [{op: insert|extract, value?}]}; trie {words}; b-tree {keys, minDegree?: 2..5}; segment-tree {values: number[], op?: sum|min|max, query?: {l,r}};
graph | adjacency-list | adjacency-matrix {nodes?: string[], edges: [{from,to,weight?}], directed?}; union-find {size | elements, ops: [{op: union, a, b} | {op: find, x}], byRank?, pathCompression?};
hash-table {mode: chaining|open-addressing, capacity, keys?, ops?: [{op: insert|delete, key}], probing?: linear|quadratic}; lru-cache {capacity, ops: [{op: put, key, value?} | {op: get, key}]}; skip-list {keys, maxLevel?, seed?, heights?}.
Example: kind "avl-tree", params {"keys":[10,20,30,40,50,25]}.`;

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;
  server.registerTool(
    'render_data_structure',
    {
      title: 'Render a data structure',
      description: DESCRIPTION,
      inputSchema: {
        kind: z.enum(DS_KINDS).describe('Which structure to build and draw'),
        params: z
          .unknown()
          .describe(
            'Kind-specific parameters (see the tool description); unknown keys are rejected',
          ),
        format: z.enum(['svg', 'png', 'both']).default('both'),
        theme: z.enum(['light', 'dark']).default('light'),
        name: z
          .string()
          .regex(/^[A-Za-z0-9._-]{1,48}$/)
          .optional()
          .describe('Readable file-name prefix'),
        preview: z.boolean().default(true).describe('Include a small inline PNG preview'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    safe(async ({ kind, params, format, theme, name, preview }) => {
      const { previewPng, ...rest } = await renderStructure(
        kind,
        params,
        { format, theme, name, preview },
        sandbox,
        config,
      );
      return addPreview(ok(rest), previewPng);
    }),
  );
}
