#!/usr/bin/env node
// Bake-off renderer (product review, research only). Renders rival diagram sources fully locally:
//   .mmd  Mermaid (mermaid-cli + headless Chrome)      .d2   D2 (D2.js WASM)
//   .dot  Graphviz (@hpcc-js/wasm-graphviz)             .nomnoml  nomnoml
//   .excalidraw  Excalidraw scene JSON (exportScene from @excalidraw/utils, bundled with fonts, in headless Chrome)
// Every page blocks network requests (only data:, about: and file: load); blocked URLs are printed.
// Every SVG is rasterized to PNG by the same headless Chrome at 2x, so engines get the same rasterizer.
// Usage: node work/review/bakeoff/render.mjs <file> [<file> ...]   -> writes <file>.svg and <file>.png beside it.
// Exit code 1 when any file fails; the error text is printed (an agent reads it to retry).
// Tools live in ~/review-tools (docs/reviews/review-tools.md); nothing here touches the network.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, extname } from 'node:path';
import { pathToFileURL } from 'node:url';

const T = join(homedir(), 'review-tools/node');
const req = createRequire(join(T, 'package.json'));
const imp = (m) => import(pathToFileURL(req.resolve(m)).href);
const chromeDir = join(homedir(), 'review-tools/chrome/chrome-headless-shell');
const chrome = join(chromeDir, readdirSync(chromeDir)[0], 'chrome-headless-shell-mac-arm64/chrome-headless-shell');

let browser;
async function newPage() {
  if (!browser) {
    const puppeteer = (await imp('puppeteer')).default;
    browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  }
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    if (/^(data|about|file|blob):/.test(r.url())) return r.continue();
    console.log('BLOCKED network request', r.url().slice(0, 120));
    r.abort();
  });
  return page;
}

async function excalidrawSvg(src) {
  const page = await newPage();
  await page.setContent('<html><body></body></html>');
  await page.addScriptTag({ path: join(T, 'excalidraw-utils.iife.js') });
  const svg = await page.evaluate(async (json) => {
    const scene = JSON.parse(json);
    const el = await window.ExcalidrawUtils.exportScene({
      type: 'svg',
      data: {
        elements: scene.elements ?? [],
        appState: { exportBackground: true, viewBackgroundColor: '#ffffff', ...(scene.appState ?? {}) },
        files: scene.files ?? {},
      },
    });
    return el.outerHTML;
  }, src);
  await page.close();
  return svg;
}

async function png(svg, out) {
  const page = await newPage();
  await page.setViewport({ width: 800, height: 600, deviceScaleFactor: 2 });
  await page.setContent(`<html><body style="margin:0;background:#fff">${svg}</body></html>`, { waitUntil: 'load' });
  // SVGs that carry only a viewBox (D2) would stretch to the page: give them their natural size.
  await page.evaluate(() => {
    const s = document.querySelector('svg');
    const vb = s.viewBox?.baseVal;
    if (vb && vb.width && (!s.getAttribute('width') || /%/.test(s.getAttribute('width')))) {
      s.setAttribute('width', String(vb.width));
      s.setAttribute('height', String(vb.height));
      s.style.maxWidth = 'none';
    }
  });
  const el = await page.$('svg');
  const box = await el.boundingBox();
  if (!box || box.width < 1) throw new Error('SVG has no size');
  await el.screenshot({ path: out });
  await page.close();
  return box;
}

async function render(file) {
  const src = readFileSync(file, 'utf8');
  const ext = extname(file);
  let svg;
  if (ext === '.mmd') {
    const cfg = join(homedir(), 'review-tools/mmdc-puppeteer.json');
    writeFileSync(cfg, JSON.stringify({ executablePath: chrome, args: ['--no-sandbox'] }));
    execFileSync(join(T, 'node_modules/.bin/mmdc'), ['-i', file, '-o', file + '.svg', '-p', cfg, '-q'], { stdio: 'pipe' });
    svg = readFileSync(file + '.svg', 'utf8');
  } else if (ext === '.d2') {
    const { D2 } = await import(pathToFileURL(join(T, 'node_modules/@terrastruct/d2/dist/node-esm/index.js')).href);
    const d2 = new D2();
    const layout = /^#\s*layout:\s*(elk|dagre)/m.exec(src)?.[1] ?? 'elk';
    const r = await d2.compile(src, { layout });
    svg = await d2.render(r.diagram, { ...r.renderOptions, pad: 20 });
  } else if (ext === '.dot') {
    const { Graphviz } = await imp('@hpcc-js/wasm-graphviz');
    svg = (await Graphviz.load()).dot(src);
  } else if (ext === '.nomnoml') {
    svg = (await imp('nomnoml')).renderSvg(src);
  } else if (ext === '.excalidraw') {
    svg = await excalidrawSvg(src);
  } else throw new Error(`unknown source type ${ext}`);
  writeFileSync(file + '.svg', svg);
  const box = await png(svg, file + '.png');
  return `${file}.png ${Math.round(box.width * 2)}x${Math.round(box.height * 2)}`;
}

let failed = 0;
for (const f of process.argv.slice(2)) {
  try {
    console.log('ok', await render(f));
  } catch (e) {
    failed++;
    console.log('FAIL', f, (String(e.stderr ?? '') || e.message).split('\n').filter((l) => l.trim() && !/^\s+at /.test(l)).slice(0, 6).join('\n'));
  }
}
await browser?.close();
process.exit(failed ? 1 : 0);
