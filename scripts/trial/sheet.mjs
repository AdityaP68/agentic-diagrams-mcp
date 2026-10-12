#!/usr/bin/env node
// Build the rating sheet for the diagram tasks, or import the ratings people exported from it.
//   node scripts/trial/sheet.mjs [--base A] [--with C] [--mermaid-cdn] [--seed N]    writes work/trial/rating/
//   node scripts/trial/sheet.mjs --import ratings.json                              appends docs/trials/ratings.jsonl
// --mermaid-cdn lets YOUR browser load Mermaid from a CDN while you look at the sheet, so hand-written Mermaid is
// drawn like the pictures of the tool; without it Mermaid is shown as source. Nothing in the product uses a network.
import {
  appendFileSync,
  statSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSheet, importRatings } from './rating.mjs';
import { selectTrial } from './summary.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const dir = join(root, 'work/trial/rating');
const runsDir = join(root, 'work/trial/runs');

function files(d, out = []) {
  if (!existsSync(d)) return out;
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) files(p, out);
    else if (e.isFile()) out.push(p);
  }
  return out.sort();
}

/** What to show for a run: its picture (png before svg), else the text of what it wrote by hand. */
function show(run) {
  const base = join(runsDir, run.id);
  const all = [...files(join(base, 'out')), ...files(join(base, 'artifacts'))];
  // the picture the agent delivered last, not the first one in name order
  const newest = (xs) => xs.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  const image =
    newest(all.filter((f) => f.endsWith('.png'))) ?? newest(all.filter((f) => f.endsWith('.svg')));
  if (image) return { id: run.id, image };
  const file = newest(all.filter((f) => /\.(mmd|md|dot|txt|html)$/.test(f)));
  if (!file) return { id: run.id, text: undefined };
  const text = readFileSync(file, 'utf8');
  const fence = /```mermaid[^\n]*\n([\s\S]*?)```/.exec(text);
  return { id: run.id, text: fence ? fence[1] : text };
}

if (process.argv.includes('--import')) {
  const keyFile = join(dir, 'key.json');
  if (!existsSync(keyFile)) throw new Error('no key.json: build the sheet first');
  const key = JSON.parse(readFileSync(keyFile, 'utf8'));
  const exported = JSON.parse(readFileSync(resolve(arg('import')), 'utf8'));
  const { ratings, problems, sheet } = importRatings(exported, key);
  const out = join(root, 'docs/trials/ratings.jsonl');
  if (
    sheet &&
    existsSync(out) &&
    readFileSync(out, 'utf8')
      .split('\n')
      .some((l) => l.includes(`"sheet":"${sheet}"`))
  ) {
    console.log(`the ratings of sheet ${sheet} were already imported: nothing done`);
    process.exit(0);
  }
  const time = new Date().toISOString();
  for (const r of ratings) appendFileSync(out, `${JSON.stringify({ time, sheet, ...r })}\n`);
  console.log(`imported ${ratings.length} ratings into docs/trials/ratings.jsonl`);
  for (const p of problems) console.log(`skipped: ${p}`);
} else {
  const base = arg('base', 'A');
  const against = arg('with', 'C');
  const tasks = JSON.parse(readFileSync(join(root, 'test/trials/tasks.json'), 'utf8')).tasks;
  const runs = selectTrial(
    readFileSync(join(root, 'docs/trials/results.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l)),
  ).runs.filter((r) => r.ok);
  const items = [];
  for (const t of tasks.filter((x) => x.group === 'diagram')) {
    const pick = (c) => runs.filter((r) => r.task === t.id && r.condition === c).at(-1);
    const a = pick(base);
    const b = pick(against);
    if (a && b) items.push({ task: t.id, runs: { [base]: show(a), [against]: show(b) } });
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'img'), { recursive: true });
  const { html, key, images } = buildSheet(items, {
    seed: arg('seed', '20261012'),
    cdn: process.argv.includes('--mermaid-cdn'),
  });
  for (const i of images) cpSync(i.from, join(dir, i.to));
  const unblind = items.filter((it) => Object.values(it.runs).some((r) => !r.image)).length;
  if (unblind)
    console.log(
      `${unblind} of ${items.length} tasks show one side as source text, so the sheet is not fully blind for them; add --mermaid-cdn to have your browser draw Mermaid.`,
    );
  writeFileSync(join(dir, 'sheet.html'), html);
  writeFileSync(join(dir, 'key.json'), `${JSON.stringify(key, null, 2)}\n`);
  console.log(
    `${items.length} diagram tasks in ${join(dir, 'sheet.html')}; the key is in key.json (do not open it before rating).\nOpen the sheet in a browser, rate, press Export, then: node scripts/trial/sheet.mjs --import <downloaded ratings.json>`,
  );
}
