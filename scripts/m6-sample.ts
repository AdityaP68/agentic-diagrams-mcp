// Dev helper: draw the M6 sample specs (or one kind) to ./work/previews/kit/<kind>-<theme>.svg and .png for visual
// inspection. Usage: npx tsx scripts/m6-sample.ts [kind|all] [light|dark]
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { drawDiagram } from '../src/diagrams/index.ts';
import { FONT_FAMILY, SYSTEM_FONT_STACK, fontBytes } from '../src/render/font.ts';
import { NESTED_VENN, SPECS } from '../test/fixtures/m6/specs.ts';

const [which = 'all', theme = 'light'] = process.argv.slice(2);
const all: Record<string, unknown> = { ...SPECS, 'venn-nested': NESTED_VENN };
const wasm = createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm');
await initWasm(readFileSync(wasm));
mkdirSync('work/previews/kit', { recursive: true });
for (const [name, spec] of Object.entries(all)) {
  if (which !== 'all' && which !== name) continue;
  const kind = name === 'venn-nested' ? 'venn' : name;
  const t0 = Date.now();
  const d = drawDiagram(kind, spec, theme as 'light');
  const ms = Date.now() - t0;
  const base = `work/previews/kit/${name}-${theme}`;
  writeFileSync(`${base}.svg`, d.svg);
  const svg = d.svg.split(SYSTEM_FONT_STACK).join(FONT_FAMILY);
  const r = new Resvg(svg, {
    font: {
      fontBuffers: [fontBytes()],
      loadSystemFonts: false,
      defaultFontFamily: FONT_FAMILY,
      sansSerifFamily: FONT_FAMILY,
    },
  });
  writeFileSync(`${base}.png`, r.render().asPng());
  console.log(
    `${name}: ${d.width}x${d.height} drawn=${d.drawn} truncated=${d.truncatedLabels} ${ms}ms`,
  );
}
