// Readability is judged by people: this builds the sheet they use (the pictures of two conditions side by side under
// random labels, four questions each, an export button) and turns their export back into ratings. The key that maps a
// label to a condition is a separate file, kept out of the page until the ratings are imported.
import { shuffled } from './lib.mjs';

export const QUESTIONS = [
  ['legible', 'Labels are readable'],
  ['clean', 'Nothing overlaps or is cut off'],
  ['structure', 'The structure is clear at a glance'],
  ['usable', 'I could use it as it is (README, slide, wiki)'],
];

const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const MERMAID_CDN = 'https://cdn.jsdelivr.net/npm/mermaid@11.4.0/dist/mermaid.min.js';

/**
 * `items`: [{ task, runs: { A: { id, image?: relativePath, text?: string }, C: {...} } }]. Returns the page, the key
 * (label to condition and run, per task) and the images to copy ({ from, to }).
 */
export function buildSheet(items, { seed = '20261012', cdn = false } = {}) {
  const key = {};
  let sheet = 5381;
  const images = [];
  const blocks = [];
  for (const it of items) {
    const conds = Object.keys(it.runs).sort();
    if (conds.length < 2) continue;
    const labels = shuffled(['X', 'Y', 'Z', 'W'].slice(0, conds.length), `${seed}/${it.task}`);
    key[it.task] = {};
    const order = conds
      .map((cond, i) => ({ cond, label: labels[i] }))
      .sort((a, b) => (a.label < b.label ? -1 : 1));
    const cards = order.map(({ cond, label }) => {
      const run = it.runs[cond];
      for (const ch of `${it.task}/${run.id}`)
        sheet = (Math.imul(sheet, 33) ^ ch.charCodeAt(0)) >>> 0;
      key[it.task][label] = { condition: cond, run: run.id };
      let shown;
      if (run.image) {
        const to = `img/${it.task}-${label}.${run.image.endsWith('.svg') ? 'svg' : 'png'}`;
        images.push({ from: run.image, to });
        shown = `<img src="${esc(to)}" alt="diagram ${esc(label)}">`;
      } else if (run.text !== undefined && cdn)
        shown = `<pre class="mermaid">${esc(run.text.slice(0, 20_000))}</pre>`;
      else
        shown = `<pre class="src">${esc((run.text ?? '(no diagram produced)').slice(0, 20_000))}</pre>`;
      const form = QUESTIONS.map(
        ([q, text]) =>
          `<div class="q"><span>${esc(text)}</span>${[1, 2, 3, 4, 5]
            .map(
              (n) =>
                `<label><input type="radio" name="${esc(`${it.task}|${label}|${q}`)}" value="${n}">${n}</label>`,
            )
            .join('')}</div>`,
      ).join('');
      return `<div class="card"><h3>${esc(label)}</h3><div class="pic">${shown}</div>${form}</div>`;
    });
    blocks.push(
      `<section><h2>${esc(it.task)}</h2><div class="pair">${cards.join('')}</div></section>`,
    );
  }
  const sheetId = sheet.toString(16).padStart(8, '0');
  key._sheet = sheetId;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'${cdn ? ' https://cdn.jsdelivr.net' : ''}">
<title>Rate the diagrams</title>
<style>
body{margin:0 auto;max-width:1300px;padding:16px;font:14px/1.5 system-ui,sans-serif;background:#fff;color:#111}
h2{border-bottom:1px solid #ddd}.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px}
.card{border:1px solid #ddd;border-radius:8px;padding:8px}.pic{overflow:auto;max-height:560px;background:#fff}
img{max-width:100%}pre{white-space:pre-wrap;font:12px/1.4 ui-monospace,monospace;margin:0}
.q{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:2px 0}.q span{flex:1 1 220px}
button{padding:8px 16px;margin:12px 0;font:inherit}
</style></head><body>
<h1>Rate the diagrams</h1>
<p>Each picture has a letter, not a name. Score 1 (poor) to 5 (excellent). Your answers stay in this browser until you press Export.</p>
${blocks.join('\n')}
<button id="export">Export ratings (JSON)</button>
<script>
const KEY='diagram-trial-ratings-${sheetId}';
const saved=(()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){return {}}})();
document.querySelectorAll('input[type=radio]').forEach(r=>{
  if(saved[r.name]===r.value)r.checked=true;
  r.addEventListener('change',()=>{saved[r.name]=r.value;try{localStorage.setItem(KEY,JSON.stringify(saved))}catch(e){}});
});
document.getElementById('export').addEventListener('click',()=>{
  const out={_sheet:'${sheetId}'};
  for(const [name,v] of Object.entries(saved)){const [task,label,q]=name.split('|');((out[task]??={})[label]??={})[q]=Number(v);}
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(out,null,2)],{type:'application/json'}));
  a.download='ratings.json';a.click();
});
${cdn ? `window.addEventListener('load',()=>{if(window.mermaid){mermaid.initialize({startOnLoad:false});mermaid.run({querySelector:'.mermaid'})}});` : ''}
</script>
${cdn ? `<script src="${MERMAID_CDN}"></script>` : ''}
</body></html>
`;
  return { html, key, images };
}

const QUESTION_IDS = new Set(QUESTIONS.map(([q]) => q));

/**
 * The exported ratings joined with the key: one entry per task, label and question, with the condition. Unknown
 * tasks, labels or questions and scores outside 1..5 are rejected, never guessed at.
 */
export function importRatings(exported, key) {
  const out = [];
  const problems = [];
  if (!exported || typeof exported !== 'object')
    return { ratings: out, problems: ['not an object'] };
  if (exported._sheet !== key._sheet)
    return { ratings: out, problems: ['these ratings are from another sheet'] };
  for (const [task, labels] of Object.entries(exported)) {
    if (task.startsWith('_')) continue;
    if (!Object.hasOwn(key, task)) {
      problems.push(`unknown task ${task}`);
      continue;
    }
    for (const [label, scores] of Object.entries(labels ?? {})) {
      const who = Object.hasOwn(key[task], label) ? key[task][label] : undefined;
      if (!who) {
        problems.push(`unknown label ${task}/${label}`);
        continue;
      }
      const clean = {};
      for (const [q, v] of Object.entries(scores ?? {})) {
        if (!QUESTION_IDS.has(q) || !Number.isInteger(v) || v < 1 || v > 5)
          problems.push(`bad score ${task}/${label}/${q}`);
        else clean[q] = v;
      }
      if (Object.keys(clean).length)
        out.push({ task, condition: who.condition, run: who.run, scores: clean });
    }
  }
  return { ratings: out, problems, sheet: key._sheet };
}

/** Mean score per condition over all tasks and questions, and per task. */
export function summarizeRatings(ratings) {
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
  const all = new Map();
  const per = new Map();
  for (const r of ratings) {
    const v = Object.values(r.scores);
    all.set(r.condition, [...(all.get(r.condition) ?? []), ...v]);
    const k = `${r.task}|${r.condition}`;
    per.set(k, [...(per.get(k) ?? []), ...v]);
  }
  return {
    byCondition: Object.fromEntries([...all].map(([c, v]) => [c, mean(v)])),
    byTask: Object.fromEntries([...per].map(([k, v]) => [k, mean(v)])),
  };
}
