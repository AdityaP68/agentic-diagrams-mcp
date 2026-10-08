#!/usr/bin/env node
// Dev aid: rasterize SVG files with the same resvg and bundled font the server uses, to look at them.
// Usage: node scripts/svg-to-png.mjs <in.svg> [<out.png>] [--scale 2]
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { FONT_FAMILY, SYSTEM_FONT_STACK, fontBytes } from '../src/render/font.ts';

const [input, out] = process.argv.slice(2).filter((a) => !a.startsWith('--') && !/^\d+$/.test(a));
const s = process.argv.indexOf('--scale');
const scale = s > 0 ? Number(process.argv[s + 1]) : 1;
await initWasm(
  readFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')),
);
const svg = readFileSync(input, 'utf8').split(SYSTEM_FONT_STACK).join(FONT_FAMILY);
const r = new Resvg(svg, {
  fitTo: { mode: 'zoom', value: scale },
  font: {
    fontBuffers: [fontBytes()],
    loadSystemFonts: false,
    defaultFontFamily: FONT_FAMILY,
    sansSerifFamily: FONT_FAMILY,
  },
});
writeFileSync(out ?? input.replace(/\.svg$/, '.png'), r.render().asPng());
