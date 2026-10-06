#!/usr/bin/env node
// Performance budgets (brief 9.3), measured through the real stdio server:
//   cold start to first tool call < 1.5 s; 500-node Graphviz render < 3 s; import analysis of a 5,000-file repo
//   < 20 s; folder tree of 50,000 files with ignore rules < 5 s; peak server RSS < 1 GB.
// Each number is compared with the recorded baseline of the SAME machine (a regression above 20% fails). Baselines
// live in docs/evidence/perf-baseline.json; `--update-baseline` rewrites this machine's entry (an explicit act).
// Usage: npm run perf [-- --update-baseline] [-- --runs 3]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, platform, arch } from 'node:os';
import { performance } from 'node:perf_hooks';
import { clearInterval, setInterval } from 'node:timers';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureBuilt } from './lib-built.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
ensureBuilt(root);
const work = join(root, 'diagram-out', 'perf');
const baselineFile = join(root, 'docs', 'evidence', 'perf-baseline.json');
const update = process.argv.includes('--update-baseline');
const runs = Number(process.argv[process.argv.indexOf('--runs') + 1]) || 3;
const machine = `${platform()}-${arch()}-${cpus()[0]?.model.replace(/\s+/g, ' ') ?? 'cpu'}-${cpus().length}c`;

const BUDGETS = {
  coldStartMs: 1500,
  graphviz500Ms: 3000,
  imports5000Ms: 20_000,
  tree50000Ms: 5000,
  peakRssMb: 1024,
};

let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

function genImportsRepo(dir) {
  rmSync(dir, { recursive: true, force: true });
  const N = 5000;
  for (let i = 0; i < N; i++) {
    const d = join(dir, `pkg${i % 50}`);
    mkdirSync(d, { recursive: true });
    const imports = Array.from({ length: 4 }, () => {
      const j = Math.floor(rnd() * N);
      return `import { v${j} } from '../pkg${j % 50}/f${j}';`;
    });
    writeFileSync(join(d, `f${i}.ts`), `${imports.join('\n')}\nexport const v${i} = ${i};\n`);
  }
}

function genTreeRepo(dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '.gitignore'), 'build/\n*.log\ncache/\n');
  for (let i = 0; i < 50_000; i++) {
    const d = join(dir, i % 7 === 0 ? 'build' : `d${i % 200}`, `s${i % 25}`);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, `f${i}.${i % 11 === 0 ? 'log' : 'txt'}`), 'x\n');
  }
}

function graph500() {
  const nodes = Array.from({ length: 500 }, (_, i) => ({ id: `n${i}`, label: `Node ${i}` }));
  const edges = [];
  for (let i = 1; i < 500; i++) {
    edges.push({ source: `n${Math.floor(rnd() * i)}`, target: `n${i}` });
    if (rnd() < 0.4) edges.push({ source: `n${Math.floor(rnd() * i)}`, target: `n${i}` });
  }
  return { version: 1, nodes, edges };
}

function rssMb(pid) {
  try {
    return (
      Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }).trim()) /
      1024
    );
  } catch {
    return 0;
  }
}

async function session(env, fn) {
  const clean = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') clean[k] = v;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(root, 'bin/diagram-mcp.mjs')],
    env: { ...clean, ...env },
    cwd: root,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'perf', version: '0.0.0' });
  const t0 = performance.now();
  await client.connect(transport);
  let peak = 0;
  const sampler = setInterval(() => (peak = Math.max(peak, rssMb(transport.pid))), 100);
  try {
    return await fn(client, t0, () => Math.max(peak, rssMb(transport.pid)));
  } finally {
    clearInterval(sampler);
    await client.close();
  }
}

const medianOf = async (n, fn) => {
  const xs = [];
  for (let i = 0; i < n; i++) xs.push(await fn());
  return median(xs);
};
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const call = (c, name, args) =>
  c.callTool({ name, arguments: args }, undefined, { timeout: 300_000 });
const results = {};
const outDir = join(work, 'out');
mkdirSync(outDir, { recursive: true });
const env = {
  DIAGRAM_MCP_OUT_DIR: outDir,
  DIAGRAM_MCP_READ_ROOTS: work,
  DIAGRAM_MCP_TIMEOUT_MS: '120000',
};

// cold start: spawn, connect, list tools, first tool call
const cold = [];
for (let i = 0; i < runs; i++)
  cold.push(
    await session(env, async (c, t0) => {
      await c.listTools();
      await call(c, 'diagram_catalog', {});
      return performance.now() - t0;
    }),
  );
results.coldStartMs = median(cold);

let peak = 0;
const g = graph500();
const gv = [];
for (let i = 0; i < runs; i++)
  gv.push(
    await session(env, async (c, _t0, rss) => {
      const t = performance.now();
      const r = await call(c, 'render_graph', {
        graph: g,
        engine: 'graphviz',
        format: 'both',
        preview: false,
        name: `p${i}`,
      });
      if (r.isError) throw new Error(`render failed: ${JSON.stringify(r.structuredContent)}`);
      peak = Math.max(peak, rss());
      return performance.now() - t;
    }),
  );
results.graphviz500Ms = median(gv);

const impDir = join(work, 'imports5000');
genImportsRepo(impDir);
results.imports5000Ms = await medianOf(runs, () =>
  session(env, async (c, _t0, rss) => {
    const t = performance.now();
    const r = await call(c, 'analyze_imports', { path: impDir });
    if (r.isError) throw new Error(`imports failed: ${JSON.stringify(r.structuredContent)}`);
    // the work must be the work the budget names: all 5,000 files analyzed, nothing cut
    const sc = r.structuredContent;
    if (sc.files.sources !== 5000 || sc.truncated.length)
      throw new Error(
        `imports run did not analyze 5,000 files: ${JSON.stringify([sc.files, sc.truncated])}`,
      );
    peak = Math.max(peak, rss());
    return performance.now() - t;
  }),
);

const treeDir = join(work, 'tree50000');
genTreeRepo(treeDir);
results.tree50000Ms = await medianOf(runs, () =>
  session(env, async (c, _t0, rss) => {
    const t = performance.now();
    const r = await call(c, 'analyze_filesystem', {
      path: treeDir,
      render: 'tree',
      format: 'svg',
      preview: false,
    });
    if (r.isError) throw new Error(`tree failed: ${JSON.stringify(r.structuredContent)}`);
    if (r.structuredContent.counts.files < 30_000 || r.structuredContent.truncated.length)
      throw new Error('tree run did not walk the generated 50,000-file tree');
    peak = Math.max(peak, rss());
    return performance.now() - t;
  }),
);
results.peakRssMb = Math.round(peak);
for (const k of Object.keys(results)) results[k] = Math.round(results[k]);
rmSync(impDir, { recursive: true, force: true });
rmSync(treeDir, { recursive: true, force: true });

const baselines = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, 'utf8')) : {};
const base = baselines[machine];
let failed = 0;
process.stdout.write(
  `machine: ${machine}\n${'metric'.padEnd(16)}${'now'.padEnd(10)}${'budget'.padEnd(10)}baseline\n`,
);
for (const [k, v] of Object.entries(results)) {
  const over = v > BUDGETS[k];
  const reg = base && base[k] ? v > base[k] * 1.2 : false;
  if (over || reg) failed++;
  process.stdout.write(
    `${k.padEnd(16)}${String(v).padEnd(10)}${String(BUDGETS[k]).padEnd(10)}${base?.[k] ?? '-'}${over ? '  OVER BUDGET' : ''}${reg ? '  REGRESSION >20%' : ''}\n`,
  );
}
mkdirSync(dirname(baselineFile), { recursive: true });
if (update && failed > 0) {
  process.stderr.write('refusing to record a baseline: a budget is exceeded\n');
  process.exit(1);
}
if (update) {
  baselines[machine] = results;
  writeFileSync(
    baselineFile,
    `${JSON.stringify(Object.fromEntries(Object.entries(baselines).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`,
  );
  process.stdout.write(`baseline for this machine written to ${baselineFile}\n`);
}
writeFileSync(join(work, 'result.json'), `${JSON.stringify({ machine, results }, null, 2)}\n`);
if (failed > 0) process.exit(1);
