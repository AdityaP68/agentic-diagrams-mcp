#!/usr/bin/env node
// Blind judging packs for the repository-scale round (product review, research only).
// Input: questions-only.json and <cond>/final.json ({ "<repo>": "<relative png>" }) for cond in ours, hand, ref.
// Output per condition: judge/<cond>/questions-only.json and judge/<cond>/pics/set-NN.png (neutral names, no repo path
// or tool name in the file name). One judge per condition sees only its own pack.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const questions = JSON.parse(readFileSync(join(here, 'questions-only.json'), 'utf8'));
for (const cond of process.argv.slice(2).length ? process.argv.slice(2) : ['ours', 'hand', 'ref']) {
  const finalFile = join(here, cond, 'final.json');
  if (!existsSync(finalFile)) { console.log(cond, 'skipped: no final.json'); continue; }
  const final = JSON.parse(readFileSync(finalFile, 'utf8'));
  const out = join(here, 'judge', cond);
  mkdirSync(join(out, 'pics'), { recursive: true });
  const pack = questions.map((set, i) => {
    const png = final[set.repo];
    if (!png) throw new Error(`${cond}: no picture for ${set.repo}`);
    const pic = `pics/set-${String(i + 1).padStart(2, '0')}.png`;
    copyFileSync(join(here, cond, png), join(out, pic));
    return { set: `set-${String(i + 1).padStart(2, '0')}`, picture: pic, audience: set.audience, questions: set.questions.map((q) => ({ n: q.n, q: q.q })) };
  });
  writeFileSync(join(out, 'questions-only.json'), JSON.stringify(pack, null, 1) + '\n');
  console.log(cond, 'pack:', pack.length, 'sets');
}
