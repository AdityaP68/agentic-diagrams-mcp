#!/usr/bin/env node
// The pair sheet (npm run golden:pairs): one PNG per changed SVG golden with the picture before on the left and the
// picture after on the right (blank on the left for a new golden), so the eye check is one look per golden.
//   node scripts/golden-pairs.mjs --base <ref> [--head <ref>] [--out <dir>]
// Without --head the "after" side is the working tree (and untracked goldens count). Writes only <out>/index.json and the
// PNGs `<NN>-<stem>.png` (default out: <repo>/work/golden-pairs/). Stdout: `<status> <path> <png|->` lines, then
// `golden-pairs: <n> goldens`. Exit 0, 1 on a render or git failure, 2 usage. The body runs only when this file is the
// program; importing it (a test does) runs nothing.
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import {
  FONT_FAMILY,
  MONO_FONT_FAMILY,
  MONO_FONT_STACK,
  SYSTEM_FONT_STACK,
  fontBytes,
  monoFontBytes,
} from '../src/render/font.ts';
import { gitRunner, isGoldenPath, readGoldenChanges } from '../test/helpers/golden-moves.ts';
import { resolveOutDir } from './lib-out-dir.mjs';

const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const REF = /^(refs\/tags\/)?[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const CELL_WIDTH = 1400; // a side is shrunk to this width when wider
const PAD = 16;
const GAP = 24;

/** The out directory: under <root>/work/ or an absolute path outside the repo; throws for anything else. */
export function resolveOut(out, root) {
  return resolveOutDir(out, root, 'golden-pairs');
}

/** The file name without `.svg`, every character outside [A-Za-z0-9._-] turned into `_`. */
export function safeStem(path) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return (name.endsWith('.svg') ? name.slice(0, -4) : name).replace(/[^A-Za-z0-9._-]/gu, '_');
}

/** One entry per changed golden in path order; each SVG gets `<NN>-<stem>.png` (NN counts the SVGs from 1). */
export function pairPlan(changes) {
  let n = 0;
  return [...changes]
    .sort((a, b) => byCodeUnit(a.path, b.path))
    .map(({ path, status }) => ({
      path,
      status,
      png: path.endsWith('.svg') ? `${String(++n).padStart(2, '0')}-${safeStem(path)}.png` : null,
    }));
}

// ---- rendering (resvg with the bundled font, as the server does for PNG) ----
let wasmReady;
const initResvg = () =>
  (wasmReady ??= initWasm(
    readFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')),
  ));

function fontOptions(svg) {
  const usesMono = svg.includes(MONO_FONT_STACK);
  return {
    fontBuffers: usesMono ? [fontBytes(), monoFontBytes()] : [fontBytes()],
    loadSystemFonts: false,
    defaultFontFamily: FONT_FAMILY,
    sansSerifFamily: FONT_FAMILY,
    serifFamily: FONT_FAMILY,
    monospaceFamily: usesMono ? MONO_FONT_FAMILY : FONT_FAMILY,
  };
}

const forPng = (svg) =>
  svg.split(SYSTEM_FONT_STACK).join(FONT_FAMILY).split(MONO_FONT_STACK).join(MONO_FONT_FAMILY);

function naturalSize(svg) {
  const r = new Resvg(forPng(svg), { font: fontOptions(svg) });
  const size = { w: r.width, h: r.height };
  r.free();
  return size;
}

function rasterize(svg, zoom) {
  const r = new Resvg(forPng(svg), {
    font: fontOptions(svg),
    fitTo: { mode: 'zoom', value: zoom },
  });
  const img = r.render();
  const out = { png: Buffer.from(img.asPng()), w: img.width, h: img.height };
  img.free();
  r.free();
  return out;
}

/** One PNG with `before` (or an empty frame) on the left and `after` (or an empty frame) on the right. */
export function pairPng(before, after) {
  const sizes = [before, after].filter((s) => s !== null).map(naturalSize);
  const zoom = Math.min(1, CELL_WIDTH / Math.max(1, ...sizes.map((s) => s.w)));
  const cells = [before, after].map((s) => (s === null ? null : rasterize(s, zoom)));
  const cw = Math.max(1, ...cells.map((c) => c?.w ?? 0));
  const ch = Math.max(1, ...cells.map((c) => c?.h ?? 0));
  const width = PAD * 2 + cw * 2 + GAP;
  const height = PAD * 2 + ch;
  const parts = cells.map((c, i) => {
    const x = PAD + i * (cw + GAP);
    const frame = `<rect x="${x}" y="${PAD}" width="${cw}" height="${ch}" fill="none" stroke="#b0b0b0" stroke-width="1"/>`;
    const image =
      c === null
        ? ''
        : `<image x="${x}" y="${PAD}" width="${c.w}" height="${c.h}" href="data:image/png;base64,${c.png.toString('base64')}"/>`;
    return frame + image;
  });
  const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#ffffff"/>${parts.join('')}</svg>`;
  return rasterize(sheet, 1).png;
}

function isMain() {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

function usage(message) {
  console.error(`golden-pairs: ${message}`);
  process.exit(2);
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2);
  const given = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    if (!['--base', '--head', '--out'].includes(flag) || given.has(flag) || i + 1 >= args.length)
      usage(`unknown or incomplete argument ${JSON.stringify(String(flag).slice(0, 40))}`);
    given.set(flag, args[i + 1]);
  }
  if (!given.has('--base')) usage('--base <ref> is required');
  for (const flag of ['--base', '--head'])
    if (given.has(flag) && (!REF.test(given.get(flag)) || given.get(flag).includes('..')))
      usage(`${flag} is not a plain ref name`);
  let out;
  try {
    out = resolveOut(given.get('--out'), root);
  } catch (e) {
    usage(e.message);
  }
  const base = given.get('--base');
  const head = given.get('--head');

  try {
    const git = gitRunner(root);
    const changes = readGoldenChanges(base, { head, git });
    const odd = changes.find((c) => !isGoldenPath(c.path));
    if (odd)
      throw new Error(`a golden path out of scope: ${JSON.stringify(odd.path.slice(0, 80))}`);
    const plan = pairPlan(changes);
    mkdirSync(out, { recursive: true });
    await initResvg();
    const show = (ref, path) => git(['show', `${ref}:${path}`]);
    const worktree = (path) => {
      const file = join(root, path);
      if (!lstatSync(file).isFile()) throw new Error(`${path} is not a regular file`);
      return readFileSync(file, 'utf8');
    };
    for (const item of plan) {
      if (item.png === null) continue;
      const before = item.status === 'A' ? null : show(base, item.path);
      const after =
        item.status === 'D'
          ? null
          : head === undefined
            ? worktree(item.path)
            : show(head, item.path);
      writeFileSync(join(out, item.png), pairPng(before, after));
    }
    writeFileSync(join(out, 'index.json'), `${JSON.stringify(plan, null, 2)}\n`);
    for (const p of plan) console.log(`${p.status} ${p.path} ${p.png ?? '-'}`);
    console.log(`golden-pairs: ${plan.length} goldens`);
  } catch (e) {
    console.error(`golden-pairs: ${String(e.message).split('\n')[0]}`);
    process.exit(1);
  }
}

if (isMain()) await main();
