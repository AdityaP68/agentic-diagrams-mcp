// Bounded local assessment, no model calls or network. Run against an isolated, freshly built snapshot.
// Usage: node this-file.mjs /absolute/path/to/snapshot /absolute/path/to/results.json
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { cpus, platform, arch, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = resolve(process.argv[2]);
const resultPath = resolve(process.argv[3]);
const work = join(root, 'work', 'review-measurements');
mkdirSync(work, { recursive: true });
const wrapper = join(dirname(fileURLToPath(import.meta.url)), '2026-10-15-measure-server.mjs');
const results = {
  timestamp: new Date().toISOString(),
  root,
  machine: {
    platform: platform(),
    arch: arch(),
    node: process.version,
    cpu: cpus()[0]?.model,
    cores: cpus().length,
    totalMemoryGiB: +(totalmem() / 2 ** 30).toFixed(1),
  },
  method:
    'Local stdio MCP, default 30s server deadline, instrumented 50ms whole-server RSS sampling; sparse synthetic graphs; no model calls; no sustained-load or cross-platform claim.',
  sourceSha256: '',
  cases: [],
};
const hash = createHash('sha256');
function hashTree(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )) {
    const p = join(dir, e.name);
    if (e.isDirectory()) hashTree(p);
    else hash.update(p.slice(root.length)).update(readFileSync(p));
  }
}
hashTree(join(root, 'src'));
results.sourceSha256 = hash.digest('hex');
const round = (n) => Math.round(n * 10) / 10;
const summarize = (xs) => {
  const ys = [...xs].sort((a, b) => a - b);
  return { min: round(ys[0]), median: round(ys[Math.floor(ys.length / 2)]), max: round(ys.at(-1)) };
};
async function session(fn) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([k, v]) => v !== undefined && k !== 'NODE_OPTIONS' && !k.startsWith('DIAGRAM_MCP_'),
    ),
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [wrapper, root],
    cwd: root,
    stderr: 'pipe',
    env: {
      ...env,
      DIAGRAM_MCP_READ_ROOTS: root,
      DIAGRAM_MCP_OUT_DIR: join(work, 'out'),
      DIAGRAM_MCP_OUT_LAYOUT: 'flat',
    },
  });
  let peakRss = 0;
  let stderr = '';
  transport.stderr.on('data', (b) => {
    stderr += b.toString();
    for (const m of b.toString().matchAll(/REVIEW_RSS (\d+)/g))
      peakRss = Math.max(peakRss, Number(m[1]));
  });
  const c = new Client({ name: 'review-measure', version: '1.0.0' });
  const t0 = performance.now();
  try {
    await c.connect(transport);
    const value = await fn(c, t0);
    return {
      ...value,
      sampledPeakRssMiB: round(peakRss / 2 ** 20),
      serverErrors: stderr
        .split('\n')
        .filter((l) => l && !l.startsWith('REVIEW_RSS') && !l.includes('ready (stdio)')),
    };
  } finally {
    await c.close();
  }
}
async function call(c, name, args) {
  const t0 = performance.now();
  try {
    const r = await c.callTool({ name, arguments: args }, undefined, { timeout: 60000 });
    return {
      elapsedMs: round(performance.now() - t0),
      ok: !r.isError,
      error: r.structuredContent?.error ?? null,
      structured: r.structuredContent,
      textChars: r.content.filter((x) => x.type === 'text').reduce((n, x) => n + x.text.length, 0),
      imageBytes: r.content
        .filter((x) => x.type === 'image')
        .reduce((n, x) => n + Buffer.from(x.data, 'base64').length, 0),
    };
  } catch (e) {
    return { elapsedMs: round(performance.now() - t0), ok: false, error: { message: String(e) } };
  }
}
function graph(n, grouped = false) {
  return {
    version: 1,
    directed: true,
    nodes: Array.from({ length: n }, (_, i) => ({
      id: `n${i}`,
      label: `Node ${i}`,
      ...(grouped ? { group: `g${Math.floor(i / 10)}` } : {}),
    })),
    edges: Array.from({ length: n - 1 }, (_, i) => ({
      source: `n${Math.floor(i / 2)}`,
      target: `n${i + 1}`,
    })),
    ...(grouped
      ? {
          groups: Array.from({ length: Math.ceil(n / 10) }, (_, i) => ({
            id: `g${i}`,
            label: `package/${i}`,
          })),
        }
      : {}),
  };
}
async function record(name, fn) {
  const result = await fn();
  results.cases.push({ name, ...result });
  writeFileSync(resultPath, JSON.stringify(results, null, 2) + '\n');
  console.log(JSON.stringify({ name, ...result }));
}
mkdirSync(dirname(resultPath), { recursive: true });
await record('cold-start-to-catalog-three-processes', async () => {
  const runs = [];
  for (let i = 0; i < 3; i++)
    runs.push(
      await session(async (c, t0) => {
        await c.listTools();
        const r = await call(c, 'diagram_catalog', { type: 'flowchart' });
        return { elapsedMs: round(performance.now() - t0), ok: r.ok };
      }),
    );
  return { runs, elapsedMs: summarize(runs.map((r) => r.elapsedMs)) };
});
await record('fresh-tool-surface', () =>
  session(async (c) => {
    const { tools } = await c.listTools();
    const rows = tools.map((t) => ({
      name: t.name,
      chars: JSON.stringify({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        annotations: t.annotations,
      }).length,
      params: Object.keys(t.inputSchema.properties ?? {}).length,
    }));
    const totalChars = rows.reduce((n, r) => n + r.chars, 0);
    return {
      tools: rows.length,
      totalChars,
      approximateTokensCharsDiv4: Math.round(totalChars / 4),
      rows,
    };
  }),
);
for (const [name, n, grouped, engine] of [
  ['graphviz-50', 50, false, 'graphviz'],
  ['graphviz-500', 500, false, 'graphviz'],
  ['elk-grouped-100', 100, true, 'elk'],
]) {
  await record(name, () =>
    session(async (c) => {
      const runs = [];
      for (let i = 0; i < 3; i++) {
        const r = await call(c, 'render_graph', {
          graph: graph(n, grouped),
          engine,
          format: 'both',
          preview: true,
        });
        runs.push({ ...r, structured: undefined, stats: r.structured?.stats });
      }
      return { runs, elapsedMs: summarize(runs.map((r) => r.elapsedMs)) };
    }),
  );
}
const imp = join(work, 'imports5000');
mkdirSync(imp, { recursive: true });
for (let i = 0; i < 5000; i++)
  writeFileSync(
    join(imp, `f${i}.ts`),
    `import { v${(i + 1) % 5000} } from './f${(i + 1) % 5000}';\nexport const v${i} = ${i};\n`,
  );
await record('imports5000-one-import-per-file-no-render', () =>
  session(async (c) => {
    const runs = [];
    for (let i = 0; i < 3; i++)
      runs.push(await call(c, 'analyze_imports', { path: imp, render: false }));
    return { runs, elapsedMs: summarize(runs.map((r) => r.elapsedMs)) };
  }),
);
for (const concurrency of [1, 2, 4, 8]) {
  await record(`render-burst-${concurrency}`, () =>
    session(async (c) => {
      const start = performance.now();
      const tasks = Array.from({ length: concurrency }, () =>
        call(c, 'render_graph', {
          graph: graph(500),
          engine: 'graphviz',
          format: 'both',
          preview: false,
        }),
      );
      const probe = await call(c, 'diagram_catalog', { type: 'flowchart' });
      const runs = await Promise.all(tasks);
      const elapsedMs = round(performance.now() - start);
      return {
        elapsedMs,
        successes: runs.filter((r) => r.ok).length,
        errors: runs.filter((r) => !r.ok),
        successfulLatencyMs: summarize(runs.filter((r) => r.ok).map((r) => r.elapsedMs)),
        catalogLatencyMs: probe.elapsedMs,
        catalogOk: probe.ok,
        recovery: await call(c, 'render_graph', {
          graph: graph(10),
          preview: false,
          format: 'svg',
        }),
      };
    }),
  );
}
await record('render-over-cap', () =>
  session(async (c) =>
    call(c, 'render_graph', { graph: graph(1001), engine: 'graphviz', preview: false }),
  ),
);
console.log(`Results: ${resultPath}`);
