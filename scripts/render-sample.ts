// Dev helper: render a Graph IR JSON file into ./diagram-out (gitignored) for visual inspection.
// Usage: npx tsx scripts/render-sample.ts <ir.json> [graphviz|elk|auto] [LR|TB] [light|dark]
import { readFileSync } from 'node:fs';
import { loadConfig } from '../src/config.ts';
import { GraphSchema } from '../src/ir/schema.ts';
import { renderGraph } from '../src/render/index.ts';
import { Sandbox } from '../src/sandbox.ts';

const [file, engine = 'auto', rankdir = 'TB', theme = 'light'] = process.argv.slice(2);
if (!file) {
  console.error('usage: render-sample.ts <ir.json> [graphviz|elk|auto] [TB|LR|BT|RL] [light|dark]');
  process.exit(1);
}
const config = loadConfig();
const graph = GraphSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
const r = await renderGraph(
  graph,
  {
    engine: engine as 'auto',
    format: 'both',
    theme: theme as 'light',
    rankdir: rankdir as 'TB',
    preview: false,
    timeoutMs: config.limits.timeoutMs,
  },
  new Sandbox(config),
);
console.log(JSON.stringify({ engine: r.engine, files: r.files, stats: r.stats }, null, 2));
