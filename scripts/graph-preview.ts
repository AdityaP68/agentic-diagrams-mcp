// Dev aid: draw a sample grouped graph in every theme and engine to work/previews/style/<engine>.<theme>.png.
// Usage: npx tsx scripts/graph-preview.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import {
  MONO_FONT_FAMILY,
  MONO_FONT_STACK,
  FONT_FAMILY,
  SYSTEM_FONT_STACK,
  fontBytes,
  monoFontBytes,
} from '../src/render/font.ts';
import { GraphSchema } from '../src/ir/schema.ts';
import { runJob } from '../src/render/jobs.ts';

const node = (id: string, label: string, group?: string, extra: Record<string, unknown> = {}) => ({
  id,
  label,
  ...(group ? { group } : {}),
  ...extra,
});
const raw = {
  version: 1,
  directed: true,
  nodes: [
    node('client', 'Client'),
    node('api', 'API gateway', undefined, { attrs: { highlight: true } }),
    node('orders', 'Orders', 'domain'),
    node('payments', 'Payments', 'domain'),
    node('inventory', 'Inventory', 'domain'),
    node('db', 'Database'),
    node('ext', 'Card network (not analyzed)', undefined, { unresolved: true, reason: 'external' }),
  ],
  edges: [
    { source: 'client', target: 'api', label: 'HTTPS' },
    { source: 'api', target: 'orders' },
    { source: 'api', target: 'payments', label: 'charge' },
    { source: 'orders', target: 'inventory' },
    { source: 'orders', target: 'db' },
    { source: 'payments', target: 'db' },
    { source: 'payments', target: 'ext', unresolved: true, reason: 'external', label: 'authorize' },
  ],
  groups: [{ id: 'domain', label: 'Order domain' }],
  meta: {},
};

const graph = GraphSchema.parse(raw);
await initWasm(
  readFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')),
);
mkdirSync('work/previews/style', { recursive: true });
for (const theme of ['light', 'dark', 'line-light', 'line-dark'] as const)
  for (const kind of ['elk', 'graphviz'] as const) {
    const r = (await runJob({ kind, graph, opts: { theme, rankdir: 'LR' } } as never)) as {
      svg: string;
    };
    const svg = r.svg
      .split(SYSTEM_FONT_STACK)
      .join(FONT_FAMILY)
      .split(MONO_FONT_STACK)
      .join(MONO_FONT_FAMILY);
    const png = new Resvg(svg, {
      fitTo: { mode: 'zoom', value: 1.5 },
      font: {
        fontBuffers: [fontBytes(), monoFontBytes()],
        loadSystemFonts: false,
        defaultFontFamily: FONT_FAMILY,
        sansSerifFamily: FONT_FAMILY,
        monospaceFamily: MONO_FONT_FAMILY,
      },
    })
      .render()
      .asPng();
    writeFileSync(`work/previews/style/${kind}.${theme}.png`, png);
    writeFileSync(`work/previews/style/${kind}.${theme}.svg`, r.svg);
  }
console.log('written to work/previews/style');
