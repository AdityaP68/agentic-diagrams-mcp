// Dev aid: draw every M11 fixture to diagram-out/m11/<name>.<theme>.png for a visual check.
// Usage: npx tsx scripts/chart-preview.ts [name-prefix] [dark]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { drawDiagram } from '../src/diagrams/index.ts';
import { FONT_FAMILY, SYSTEM_FONT_STACK, fontBytes } from '../src/render/font.ts';
import { SPECS } from '../test/fixtures/m11/specs.ts';

const prefix = process.argv[2] ?? '';
const theme = process.argv[3] === 'dark' ? 'dark' : 'light';
await initWasm(
  readFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')),
);
mkdirSync('diagram-out/m11', { recursive: true });
for (const [name, spec] of Object.entries(SPECS)) {
  if (!name.startsWith(prefix)) continue;
  const kind = name.replace(/-(grouped|stacked|nested|large|small)$/, '');
  const d = drawDiagram(kind, spec, theme);
  const r = new Resvg(d.svg.split(SYSTEM_FONT_STACK).join(FONT_FAMILY), {
    font: {
      fontBuffers: [fontBytes()],
      loadSystemFonts: false,
      defaultFontFamily: FONT_FAMILY,
      sansSerifFamily: FONT_FAMILY,
    },
  });
  writeFileSync(`diagram-out/m11/${name}.${theme}.png`, r.render().asPng());
  console.log(name, d.width, d.height);
}
