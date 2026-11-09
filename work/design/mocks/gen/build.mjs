// Usage: node work/design/mocks/gen/build.mjs <board|studio|blueprint> [picture-prefix ...]
// Writes work/design/mocks/<direction>/NN-name.svg and .png (2x, bundled DejaVu fonts only, no system fonts).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { THEMES, doc } from './lib.mjs';
import { PICTURES } from './pictures.mjs';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../../../..');
const req = createRequire(join(root, 'package.json'));
await initWasm(readFileSync(req.resolve('@resvg/resvg-wasm/index_bg.wasm')));
const fonts = [readFileSync(join(root, 'assets/fonts/DejaVuSans.ttf')), readFileSync(join(root, 'assets/fonts/DejaVuSansMono.ttf'))];
const [dir, ...only] = process.argv.slice(2);
const th = THEMES[dir];
const outDir = join(here, '..', dir); mkdirSync(outDir, { recursive: true });
for (const [name, fn] of PICTURES) {
  if (only.length && !only.some((p) => name.startsWith(p))) continue;
  if (name.startsWith('07') && dir !== 'board') continue;
  const { w, h, body } = fn(th);
  const svg = doc(th, Math.ceil(w), Math.ceil(h), body);
  writeFileSync(join(outDir, name + '.svg'), svg);
  const r = new Resvg(svg, { font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: 'DejaVu Sans' }, fitTo: { mode: 'zoom', value: 2 } });
  const img = r.render(); writeFileSync(join(outDir, name + '.png'), img.asPng());
  { const q = new Resvg(svg, { font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: 'DejaVu Sans' }, fitTo: { mode: 'width', value: 1500 } }); mkdirSync(join(here, '../_preview'), { recursive: true }); writeFileSync(join(here, '../_preview', dir + '-' + name + '.png'), q.render().asPng()); }
  console.log(dir, name, `${img.width}x${img.height}`);
}
