#!/usr/bin/env node
// Human panel kit (product review, research only): blind ranking items, one HTML file + pics/, key kept apart.
// Usage: node work/review/panel/build.mjs   (needs macOS `sips` to cap picture size at 8000 px)
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const rs = join(root, 'work/review/repo-scale');
const finals = Object.fromEntries(['ours', 'hand', 'ref'].map((c) => [c, JSON.parse(readFileSync(join(rs, c, 'final.json'), 'utf8'))]));
const repoTitles = {
  nest: 'NestJS (large TypeScript framework)',
  fastapi: 'FastAPI (Python web framework)',
  flask: 'Flask (Python web framework)',
  'spring-petclinic-microservices': 'Spring PetClinic microservices (Java)',
  pagila: 'Pagila (movie rental database)',
};
const items = [];
for (const repo of Object.keys(repoTitles)) {
  items.push({
    id: `repo-${repo}`,
    title: repoTitles[repo],
    ask: 'You are new to this project and asked for a picture of its structure. Rank these pictures from most useful (1) to least useful.',
    pics: ['ours', 'hand', 'ref'].map((c) => ({ cond: c, src: join(rs, c, finals[c][repo]) })),
  });
}
const mocks = join(root, 'work/design/mocks');
items.push({
  id: 'look-architecture',
  title: 'The same system architecture in three looks',
  ask: 'Same content, three visual styles. Rank from the one you like most (1) to least.',
  pics: ['board', 'studio', 'blueprint'].map((c) => ({ cond: c, src: join(mocks, c, '03-architecture.png') })),
});
items.push({
  id: 'order-platform',
  title: 'An online order platform, drawn five ways',
  ask: 'Same facts, five pictures. Rank from the clearest for a new engineer (1) to the least clear.',
  pics: [
    { cond: 'board-mock', src: join(mocks, 'board/07-order-platform.png') },
    { cond: 'excalidraw', src: join(root, 'work/review/bakeoff/excalidraw/order-service-2.excalidraw.png') },
    { cond: 'mermaid', src: join(root, 'work/review/bakeoff/mermaid/order-service-2.mmd.png') },
    { cond: 'd2', src: join(root, 'work/review/bakeoff/d2/order-service.d2.png') },
    { cond: 'ours-today', src: join(root, 'work/review/comprehension/pictures/order-platform2-graph-5b961b0e9d92.png') },
  ],
});

// deterministic shuffle (mulberry32)
let s = 20261110;
const rnd = () => ((s = (s + 0x6d2b79f5) | 0), (((t) => ((t ^ (t >>> 14)) >>> 0) / 4294967296)(Math.imul(s ^ (s >>> 15), 1 | s) ^ (s + Math.imul(s ^ (s >>> 7), 61 | s)))));
mkdirSync(join(here, 'pics'), { recursive: true });
const key = {};
const out = items.map((it) => {
  const order = it.pics.map((p, i) => [rnd(), i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  key[it.id] = {};
  const pics = order.map((i, n) => {
    const letter = String.fromCharCode(65 + n);
    const file = `pics/${it.id}-${letter}.png`;
    copyFileSync(it.pics[i].src, join(here, file));
    execFileSync('sips', ['-Z', '8000', join(here, file)], { stdio: 'ignore' });
    key[it.id][letter] = it.pics[i].cond;
    return { letter, file };
  });
  return { id: it.id, title: it.title, ask: it.ask, pics };
});
writeFileSync(join(here, 'key-DO-NOT-SEND.json'), JSON.stringify(key, null, 1) + '\n');
writeFileSync(join(here, 'items.json'), JSON.stringify(out, null, 1) + '\n');
// The page must work wherever it is opened (a viewer pane renders it as a data: snapshot, so relative pics/ links
// break): embed each picture as a JPEG data URI capped at 4000 px. The full-size PNGs stay in pics/ for zooming.
const embedded = out.map((it) => ({
  ...it,
  pics: it.pics.map((p) => {
    const tmp = join(tmpdir(), `panel-${it.id}-${p.letter}.jpg`);
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '75', '-Z', '4000', join(here, p.file), '--out', tmp], { stdio: 'ignore' });
    const uri = 'data:image/jpeg;base64,' + readFileSync(tmp).toString('base64');
    unlinkSync(tmp);
    return { letter: p.letter, file: uri };
  }),
}));
const html = readFileSync(join(here, 'template.html'), 'utf8').replace('/*ITEMS*/[]', JSON.stringify(embedded));
writeFileSync(join(here, 'index.html'), html);
console.log('items:', out.length);
