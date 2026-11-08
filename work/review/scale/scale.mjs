#!/usr/bin/env node
// W7 scale run (product review, research only). Generates TypeScript repositories of several sizes and measures the
// real stdio server: cold (new server per call), warm (same server, repeated call: does it re-parse?), parallel
// (4 calls at once in one server) and real corpus repositories. Records time, peak server RSS, errors, truncation,
// render size or skip. Usage: node work/review/scale/scale.mjs <sizes comma list> [--runs 3] [--real]
// Output: work/review/scale/results-<stamp>.json. Generated repos live in work/review/scale/gen/ (not committed).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, loadavg } from 'node:os';
import { join, resolve, dirname, delimiter } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const req = createRequire(join(root, 'package.json'));
const { Client } = await import(pathToFileURL(req.resolve('@modelcontextprotocol/sdk/client/index.js')).href);
const { StdioClientTransport } = await import(
  pathToFileURL(req.resolve('@modelcontextprotocol/sdk/client/stdio.js')).href
);

const sizes = (process.argv[2] ?? '10,1000').split(',').map(Number);
const runs = Number(process.argv[process.argv.indexOf('--runs') + 1]) || 3;
const real = process.argv.includes('--real');
const gen = join(here, 'gen');
const out = join(here, 'out');
mkdirSync(out, { recursive: true });

let seed = 11;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

// A repo of n TS files in folders of 50: each file imports 3 earlier files, exports a class that extends or uses
// another class, an interface, and functions that call imported functions (so imports, calls and types all have work).
function genRepo(n) {
  const dir = join(gen, `ts${n}`);
  if (existsSync(join(dir, '.done'))) return dir;
  rmSync(dir, { recursive: true, force: true });
  for (let i = 0; i < n; i++) {
    const d = join(dir, 'src', `pkg${Math.floor(i / 50)}`);
    mkdirSync(d, { recursive: true });
    const deps = i === 0 ? [] : Array.from({ length: Math.min(3, i) }, () => Math.floor(rnd() * i));
    const uniq = [...new Set(deps)];
    const lines = uniq.map((j) => `import { f${j}, C${j} } from '../pkg${Math.floor(j / 50)}/m${j}';`);
    lines.push(`export interface I${i} { id: number; peer?: ${uniq.length ? `C${uniq[0]}` : 'number'} }`);
    lines.push(
      `export class C${i}${uniq.length && rnd() < 0.3 ? ` extends C${uniq[0]}` : ''} { run(x: number): number { return ${uniq.length ? uniq.map((j) => `f${j}(x)`).join(' + ') : 'x'}; } }`,
    );
    lines.push(`export function f${i}(x: number): number { return helper${i}(x) + 1; }`);
    lines.push(`function helper${i}(x: number): number { return x * 2; }`);
    writeFileSync(join(d, `m${i}.ts`), lines.join('\n') + '\n');
  }
  writeFileSync(join(dir, '.done'), '');
  return dir;
}

const rssMb = (pid) => {
  try {
    return Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }).trim()) / 1024;
  } catch {
    return 0;
  }
};

async function session(fn) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  Object.assign(env, {
    DIAGRAM_MCP_OUT_DIR: out,
    DIAGRAM_MCP_OUT_LAYOUT: 'flat',
    DIAGRAM_MCP_READ_ROOTS: [gen, join(homedir(), 'trial-repos'), root].join(delimiter),
  });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(root, 'bin/diagram-mcp.mjs')],
    env,
    cwd: root,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'scale', version: '0.0.0' });
  await client.connect(transport);
  let peak = 0;
  const sampler = setInterval(() => (peak = Math.max(peak, rssMb(transport.pid))), 100);
  try {
    return await fn(client, () => Math.max(peak, rssMb(transport.pid)));
  } finally {
    clearInterval(sampler);
    await client.close();
  }
}

function digest(r) {
  const sc = r.structuredContent ?? {};
  const text = r.content?.map((c) => c.text ?? '').join('') ?? '';
  const files = (sc.files ?? []).filter?.((f) => f && typeof f === 'object') ?? [];
  return {
    error: r.isError ? (sc.error?.code ?? text.slice(0, 200)) : null,
    truncated: sc.truncated ?? sc.summary?.truncated ?? null,
    stats: sc.stats ?? null,
    nodes: sc.stats?.nodes ?? sc.graph?.nodes ?? sc.summary?.nodes ?? null,
    renders: files.map((f) => f.kind ?? f.path?.split('.').pop()),
    warnings: sc.warnings ?? sc.render?.warnings ?? null,
    render: sc.render ? { ...sc.render, files: (sc.render.files ?? []).map((f) => ({ kind: f.kind, bytes: f.bytes, width: f.width, height: f.height })) } : null,
    summaryTruncated: sc.summary?.truncated ?? null,
    files: sc.files && !Array.isArray(sc.files) ? sc.files : null,
    textHead: text.slice(0, 600),
  };
}

const tools = (path) => [
  ['analyze_filesystem', { path, render: 'tree', format: 'png', preview: false }],
  ['analyze_imports', { path, render: true, preview: false }],
  ['analyze_calls', { path, render: true, preview: false }],
  ['analyze_types', { path, render: true, preview: false }],
];

async function timed(c, rss, name, args) {
  const t = performance.now();
  let r;
  try {
    r = await c.callTool({ name, arguments: args }, undefined, { timeout: 600_000 });
  } catch (e) {
    return { tool: name, ms: Math.round(performance.now() - t), error: String(e.message).slice(0, 200) };
  }
  return { tool: name, ms: Math.round(performance.now() - t), rssMb: Math.round(rss()), ...digest(r) };
}

const results = { started: new Date().toISOString(), loadStart: loadavg(), runs, cases: [] };
const targets = sizes.map((n) => ({ label: `gen-${n}`, path: genRepo(n), files: n }));
if (real)
  for (const [label, p] of [
    ['nest', join(homedir(), 'trial-repos/review/nest/packages')],
    ['fastapi', join(homedir(), 'trial-repos/review/fastapi')],
    ['self-src', join(root, 'src')],
  ])
    targets.push({ label, path: p });

for (const tg of targets) {
  const coldRuns = tg.files >= 50_000 ? 1 : runs;
  for (const [name, args] of tools(tg.path)) {
    // cold: a new server per call
    for (let i = 0; i < coldRuns; i++) {
      const load = loadavg()[0];
      const res = await session((c, rss) => timed(c, rss, name, args));
      results.cases.push({ target: tg.label, mode: 'cold', run: i, load, ...res });
      console.log(tg.label, name, 'cold', res.ms, 'ms', res.rssMb, 'MB', res.error ?? '', JSON.stringify(res.truncated ?? ''));
    }
    // warm: same server, the same call twice more (re-parse or cache?)
    const warm = await session(async (c, rss) => {
      const a = [];
      for (let i = 0; i < 3; i++) a.push(await timed(c, rss, name, args));
      return a;
    });
    warm.forEach((res, i) => results.cases.push({ target: tg.label, mode: 'warm', run: i, load: loadavg()[0], ...res }));
    console.log(tg.label, name, 'warm', warm.map((w) => w.ms).join(' / '));
  }
  // parallel: the four tools at once in one server
  const par = await session(async (c, rss) => {
    const t = performance.now();
    const all = await Promise.all(tools(tg.path).map(([n, a]) => timed(c, rss, n, a)));
    return { wall: Math.round(performance.now() - t), all };
  });
  par.all.forEach((res) => results.cases.push({ target: tg.label, mode: 'parallel', wall: par.wall, load: loadavg()[0], ...res }));
  console.log(tg.label, 'parallel wall', par.wall, par.all.map((x) => `${x.tool}:${x.ms}${x.error ? '!' + x.error : ''}`).join(' '));
}
results.loadEnd = loadavg();
results.ended = new Date().toISOString();
const file = join(here, `results-${results.started.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify(results, null, 1));
console.log('wrote', file);
