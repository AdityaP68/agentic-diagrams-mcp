#!/usr/bin/env node
// One page with the picture every task of a trial produced, with its score, so the pictures can be judged by eye:
//   npm run trial:pictures [-- --since 2026-10-13T07:30] [--with C]       then: open work/trial/pictures/index.html
// The page and its images are written to work/trial/pictures/ (images are copied there, so the page is self-contained).
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

/** items: [{ task, quality, calls, failed, image (relative file name) | undefined, svg }]. A pure function of them. */
export function renderPictures(items) {
  const cards = items.map((it) => {
    const q = Number.isFinite(it.quality) ? it.quality.toFixed(2) : '-';
    return `<figure><div class="pic">${
      it.image
        ? `<a href="${esc(it.image)}"><img src="${esc(it.image)}" alt="${esc(it.task)}"></a>`
        : `<p>no picture: this run wrote only ${
            it.source
              ? `<a href="${esc(it.source)}">${esc(it.source.split('.').pop())} text</a>`
              : 'no diagram file'
          }</p>`
    }</div><figcaption><b>${esc(it.task)}</b><br><small>quality ${esc(q)} · ${esc(it.calls)} calls · ${esc(it.failed)} failed${
      it.svg ? ` · <a href="${esc(it.svg)}">svg</a>` : ''
    }</small></figcaption></figure>`;
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'">
<title>Trial pictures</title>
<style>
body{margin:0 auto;max-width:1400px;padding:16px;font:14px/1.5 system-ui,sans-serif;background:#fff;color:#111}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:16px}
figure{margin:0;border:1px solid #ddd;border-radius:8px;padding:8px}.pic{overflow:auto;max-height:520px}
img{max-width:100%}small{color:#555}a{color:inherit}
@media (prefers-color-scheme:dark){body{background:#111;color:#eee}figure{border-color:#333}small{color:#aaa}}
</style></head><body>
<h1>Trial pictures</h1>
<main>${cards.join('\n') || '<p>No runs selected.</p>'}</main>
</body></html>
`;
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const arg = (n, d) => {
    const i = process.argv.indexOf(`--${n}`);
    return i > 0 ? process.argv[i + 1] : d;
  };
  const against = arg('with', 'C');
  const since = arg('since', '');
  const tasks = new Map(
    JSON.parse(readFileSync(join(root, 'test/trials/tasks.json'), 'utf8')).tasks.map((t) => [
      t.id,
      t,
    ]),
  );
  const last = new Map();
  for (const l of readFileSync(join(root, 'docs/trials/results.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)) {
    const r = JSON.parse(l);
    if (r.ok && r.seed !== undefined && r.condition === against && String(r.time) >= since)
      last.set(r.task, r);
  }
  const outDir = join(root, 'work/trial/pictures');
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, 'img'), { recursive: true });
  const walk = (d, acc = []) => {
    if (!existsSync(d)) return acc;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p, acc);
      else if (e.isFile()) acc.push(p);
    }
    return acc;
  };
  const items = [];
  for (const [task, r] of last) {
    if (tasks.get(task)?.mode !== 'diagram') continue; // questions and controls draw nothing
    const run = join(root, 'work/trial/runs', String(r.id));
    const files = [...walk(join(run, 'out')), ...walk(join(run, 'artifacts'))];
    const newest = (xs) => xs.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
    const png = newest(files.filter((f) => f.endsWith('.png')));
    const svg = newest(files.filter((f) => f.endsWith('.svg')));
    const copy = (f) => {
      if (!f) return undefined;
      const name = `img/${task}.${f.endsWith('.svg') ? 'svg' : 'png'}`;
      cpSync(f, join(outDir, name));
      return name;
    };
    const copyText = (fs) => {
      const f = newest(fs.filter((x) => /\.(mmd|dot|json)$/.test(x) && !x.endsWith('index.jsonl')));
      if (!f) return undefined;
      const name = `img/${task}.${f.split('.').pop()}`;
      cpSync(f, join(outDir, name));
      return name;
    };
    const q = r.score?.edgeF1 ?? r.score?.coverage ?? r.score?.f1;
    items.push({
      task,
      quality: q,
      calls: r.diagramCalls ?? 0,
      failed: r.diagramErrors ?? 0,
      image: copy(png) ?? copy(svg),
      svg: png ? copy(svg) : undefined,
      source: png || svg ? undefined : copyText(files),
    });
  }
  writeFileSync(join(outDir, 'index.html'), renderPictures(items));
  console.log(
    `${items.length} pictures in ${join(outDir, 'index.html')}\nOpen it: open "${join(outDir, 'index.html')}"`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
