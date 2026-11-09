#!/usr/bin/env node
// Builds one blind judging pack per bake-off condition (product review, research only).
// Input: work/review/comprehension/questions.json (19 sets, 95 questions) and each condition's final.json
// ({ "<scenario>" | "<scenario>/<exec|engineer>": "<png>" }). Output per condition:
// work/review/bakeoff/judge/<condition>/questions-only.json and pics/set-NN.png (neutral names: the judge does not
// learn which tool drew a picture from its file name). Conditions: ours (the Phase 2 pictures), mermaid, d2, excalidraw.
// Usage: node work/review/bakeoff/make-judge-packs.mjs [condition ...]
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const review = resolve(here, '..');
const questions = JSON.parse(readFileSync(join(review, 'comprehension/questions.json'), 'utf8'));
const sources = {
  ours: join(review, 'comprehension/pictures'),
  mermaid: join(here, 'mermaid'),
  d2: join(here, 'd2'),
  excalidraw: join(here, 'excalidraw'),
};
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(sources);

for (const cond of wanted) {
  const dir = sources[cond];
  const finalFile = join(dir, 'final.json');
  if (!existsSync(finalFile)) {
    console.log(cond, 'skipped: no final.json');
    continue;
  }
  const final = JSON.parse(readFileSync(finalFile, 'utf8'));
  const out = join(here, 'judge', cond);
  mkdirSync(join(out, 'pics'), { recursive: true });
  const pack = [];
  const map = {};
  questions.forEach((set, i) => {
    const key = `${set.scenario}/${set.audience}`;
    const png = final[key] ?? final[set.scenario];
    if (!png) throw new Error(`${cond}: no picture for ${key}`);
    // Sets that share one picture (one picture drawn for two audiences) share one neutral file.
    const pic = map[png] ?? `pics/set-${String(Object.keys(map).length + 1).padStart(2, '0')}.png`;
    if (!map[png]) {
      map[png] = pic;
      copyFileSync(join(dir, png), join(out, pic));
    }
    pack.push({
      set: key,
      picture: pic,
      audience: set.audience,
      questions: set.questions.map((q, n) => ({ n: n + 1, q: q.q })),
    });
    void i;
  });
  writeFileSync(join(out, 'questions-only.json'), JSON.stringify(pack, null, 1) + '\n');
  // The mapping back to the source pictures stays outside the judge's folder view by name only; the judge prompt
  // forbids reading it.
  writeFileSync(join(here, 'judge', `${cond}-picture-map.json`), JSON.stringify(map, null, 1) + '\n');
  console.log(cond, pack.length, 'sets,', Object.keys(map).length, 'pictures');
}
