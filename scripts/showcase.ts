#!/usr/bin/env tsx
// A wide, free look at what the tools draw: one real call per diagram kind through the built server, no model and no
// cost, into work/showcase/out, then the gallery page over it. It answers "what can it draw and how does it look",
// while the trial (npm run trial:*) answers "does an agent get it right". The code-derived entries use the trial
// repositories when they are in ~/trial-repos (npm run trial:setup) and this repository otherwise.
//   npm run build && npm run showcase [-- --style line] [-- --only charts|structures|code|specs]
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { SPECS as M6 } from '../test/fixtures/m6/specs.ts';
import { SPECS as M11 } from '../test/fixtures/m11/specs.ts';
import { ensureBuilt } from './lib-built.mjs';

const root = resolve(import.meta.dirname, '..');
ensureBuilt(root);
const arg = (n: string, d = ''): string => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? (process.argv[i + 1] ?? d) : d;
};
const only = arg('only');
const style = arg('style', 'classic');
const out = join(root, 'work/showcase', style === 'classic' ? 'out' : `out-${style}`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const trial = join(homedir(), 'trial-repos');
const haveTrial = existsSync(join(trial, 'axios'));

const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env))
  if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(root, 'bin/diagram-mcp.mjs')],
  env: {
    ...env,
    DIAGRAM_MCP_OUT_DIR: out,
    DIAGRAM_MCP_READ_ROOTS: [root, ...(haveTrial ? [trial] : [])].join(delimiter),
    DIAGRAM_MCP_STYLE: style,
  },
  cwd: root,
});
const client = new Client({ name: 'showcase', version: '0.0.0' });
await client.connect(transport);

const rows: { group: string; name: string; ok: boolean; note: string }[] = [];
async function call(group: string, name: string, tool: string, args: Record<string, unknown>) {
  if (only && only !== group) return;
  try {
    const r = await client.callTool(
      { name: tool, arguments: { ...args, preview: false } },
      undefined,
      {
        timeout: 120_000,
      },
    );
    const sc = r.structuredContent as { error?: { code?: string } } | undefined;
    rows.push({ group, name, ok: !r.isError, note: r.isError ? (sc?.error?.code ?? 'error') : '' });
  } catch (e) {
    rows.push({ group, name, ok: false, note: `protocol: ${(e as Error).message.slice(0, 60)}` });
  }
}

// 1. structured specs and charts (the fixtures every kind is tested with)
for (const [name, spec] of Object.entries({ ...M6, ...M11 })) {
  const kind = name.replace(/-(grouped|stacked|nested|large|small)$/, '');
  await call(
    /^(sequence|timeline|gantt|fishbone|swot|two-by-two|comparison-matrix|pyramid|cycle|venn|railroad)$/.test(
      name,
    )
      ? 'specs'
      : 'charts',
    name,
    'render_diagram',
    { kind, spec, name },
  );
}

// 2. data structures and algorithm traces
const ds: [string, Record<string, unknown>][] = [
  ['array', { values: [5, 3, 8, 1], highlight: [1], pointers: [{ label: 'i', index: 0 }] }],
  ['singly-linked-list', { values: [1, 2, 3], ops: [{ op: 'push_front', value: 0 }] }],
  ['doubly-linked-list', { values: [1, 2, 3] }],
  ['stack', { values: [1, 2], ops: [{ op: 'push', value: 3 }] }],
  [
    'queue',
    { ops: [{ op: 'enqueue', value: 'a' }, { op: 'enqueue', value: 'b' }, { op: 'dequeue' }] },
  ],
  ['bst', { keys: [50, 30, 70, 20, 40, 60, 80] }],
  ['avl-tree', { keys: [10, 20, 30, 40, 50, 25] }],
  ['red-black-tree', { keys: [10, 20, 30, 15, 25, 5, 1] }],
  ['heap', { type: 'max', values: [3, 9, 2, 7, 5] }],
  ['trie', { words: ['tea', 'ten', 'to', 'inn'] }],
  ['b-tree', { keys: [1, 2, 3, 4, 5, 6, 7, 8, 9], minDegree: 2 }],
  ['segment-tree', { values: [2, 5, 1, 4, 3, 6], op: 'sum', query: { l: 1, r: 4 } }],
  [
    'graph',
    {
      edges: [
        { from: 'A', to: 'B', weight: 3 },
        { from: 'B', to: 'C', weight: 1 },
        { from: 'A', to: 'C', weight: 5 },
      ],
      directed: true,
    },
  ],
  [
    'adjacency-matrix',
    {
      edges: [
        { from: 'A', to: 'B' },
        { from: 'B', to: 'C' },
      ],
      directed: true,
    },
  ],
  [
    'union-find',
    {
      size: 6,
      ops: [
        { op: 'union', a: 0, b: 1 },
        { op: 'union', a: 2, b: 3 },
        { op: 'union', a: 1, b: 3 },
      ],
      byRank: true,
      pathCompression: true,
    },
  ],
  [
    'hash-table',
    { mode: 'open-addressing', capacity: 7, keys: [1, 8, 15, 'abc'], probing: 'linear' },
  ],
  [
    'lru-cache',
    {
      capacity: 2,
      ops: [
        { op: 'put', key: 'a', value: 1 },
        { op: 'put', key: 'b', value: 2 },
        { op: 'get', key: 'a' },
        { op: 'put', key: 'c', value: 3 },
      ],
    },
  ],
  ['skip-list', { keys: [3, 6, 9, 12], maxLevel: 4, seed: 7 }],
];
for (const [kind, params] of ds)
  await call('structures', kind, 'render_data_structure', { kind, params, name: kind });
const traces: [string, Record<string, unknown>][] = [
  [
    'bfs-dfs-trace',
    {
      traversal: 'bfs',
      edges: [
        { from: 'A', to: 'B' },
        { from: 'A', to: 'C' },
        { from: 'B', to: 'D' },
      ],
      start: 'A',
      directed: false,
    },
  ],
  ['recursion-tree', { fn: 'fibonacci', n: 4, memo: false }],
  ['dp-table', { problem: 'lcs', a: 'ABCB', b: 'BDCB' }],
  ['sorting-frames', { algorithm: 'quick', values: [5, 2, 9, 1, 7] }],
  ['call-stack-snapshot', { fn: 'factorial', n: 3 }],
];
for (const [kind, params] of traces)
  await call('structures', kind, 'render_algorithm_trace', { kind, params, name: kind });

// 3. graphs written by hand
for (const f of ['flat', 'modules']) {
  const graph = JSON.parse(readFileSync(join(root, `test/fixtures/graphs/${f}.json`), 'utf8'));
  await call('code', `graph-${f}`, 'render_graph', { graph, name: `graph-${f}` });
}

// 4. diagrams derived from code
const self = join(root, 'src');
await call('code', 'own-folders', 'analyze_filesystem', {
  path: self,
  render: 'tree',
  name: 'own-folders',
});
await call('code', 'own-treemap', 'analyze_filesystem', {
  path: self,
  render: 'treemap',
  name: 'own-treemap',
});
await call('code', 'own-imports-render', 'analyze_imports', {
  path: join(self, 'render'),
  render: true,
  name: 'own-imports-render',
});
await call('code', 'own-calls-graph', 'analyze_calls', {
  path: join(self, 'graph'),
  render: true,
  name: 'own-calls-graph',
});
await call('code', 'own-classes', 'analyze_types', {
  path: join(self, 'ir'),
  render: true,
  name: 'own-classes',
});
if (haveTrial) {
  await call('code', 'axios-core-imports', 'analyze_imports', {
    path: join(trial, 'axios/lib/core'),
    render: true,
    name: 'axios-core-imports',
  });
  await call('code', 'axios-folders', 'analyze_filesystem', {
    path: join(trial, 'axios/lib'),
    render: 'tree',
    name: 'axios-folders',
  });
  await call('code', 'flask-inheritance', 'analyze_types', {
    path: join(trial, 'flask/src/flask'),
    render: true,
    associations: false,
    externals: false,
    unresolved: false,
    memberLimit: 0,
    name: 'flask-inheritance',
  });
  await call('code', 'petclinic-classes', 'analyze_types', {
    path: join(trial, 'spring-petclinic/src/main/java'),
    render: true,
    memberLimit: 0,
    externals: false,
    name: 'petclinic-classes',
  });
  await call('code', 'petclinic-er', 'analyze_schema', {
    path: join(trial, 'spring-petclinic/src/main/resources/db/h2'),
    render: 'both',
  });
  await call('code', 'k8s-map', 'analyze_infra', {
    path: join(trial, 'microservices-demo/kubernetes-manifests'),
    render: 'both',
  });
  await call('code', 'self-git', 'analyze_git', {
    path: join(trial, 'self'),
    render: 'both',
  });
}
await call('code', 'own-mermaid', 'export_mermaid', {
  type: 'flowchart',
  spec: {
    version: 1,
    nodes: [
      { id: 'a', label: 'Request' },
      { id: 'b', label: 'Validate' },
      { id: 'c', label: 'Render' },
    ],
    edges: [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
    ],
  },
  name: 'own-mermaid',
});

await client.close();
const failed = rows.filter((r) => !r.ok);
console.log(
  `${rows.length - failed.length} of ${rows.length} calls drew a diagram${failed.length ? '; failed:' : ''}`,
);
for (const f of failed) console.log(`  ${f.group}/${f.name}: ${f.note}`);
const g = spawnSync(
  process.execPath,
  ['--import', 'tsx', join(root, 'scripts/gallery.ts'), '--dir', out],
  { stdio: 'inherit', cwd: root },
);
if (g.status === 0) console.log(`Open it: open "${join(out, 'index.html')}"`);
