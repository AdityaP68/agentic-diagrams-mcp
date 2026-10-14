// Scoring and bookkeeping shared by the trial scripts. Nothing here knows about diagram-mcp: a condition is just a
// set of `claude` arguments, so the same harness can compare any two ways of working (it is meant to be reused).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';

/** The last `ANSWER: [...]` line of a reply, parsed; undefined when absent or not a JSON array of strings. */
export function extractAnswer(text) {
  const found = [...String(text ?? '').matchAll(/^\s*\**ANSWER:?\**\s*(\[.*\])\s*$/gm)];
  if (!found.length) return undefined;
  try {
    const v = JSON.parse(found[found.length - 1][1]);
    return Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : undefined;
  } catch {
    return undefined;
  }
}

const NORMALIZERS = {
  none: (s) => s,
  /** a Python file path becomes its dotted module name (src/flask/json/__init__.py -> flask.json) */
  pymodule: (s) => {
    const m = /^(?:src\/)?(.+?)(?:\/__init__)?\.py$/.exec(s);
    return m ? m[1].replaceAll('/', '.') : s;
  },
};

export function normalize(item, kind = 'none') {
  let s = String(item)
    .trim()
    .replace(/^`+|`+$/g, '')
    .replace(/^\.\//, '');
  s = (NORMALIZERS[kind] ?? NORMALIZERS.none)(s);
  return s.replace(/\s+/g, ' ');
}

/** Precision, recall and F1 of an answer against the truth (both lists of strings). Empty truth: exact match. */
export function score(answer, truth, kind) {
  if (answer === undefined)
    return { answered: false, precision: 0, recall: 0, f1: 0, tp: 0, fp: 0, fn: truth.length };
  const a = new Set(answer.map((x) => normalize(x, kind)));
  const t = new Set(truth.map((x) => normalize(x, kind)));
  if (t.size === 0) {
    const ok = a.size === 0;
    return {
      answered: true,
      precision: ok ? 1 : 0,
      recall: 1,
      f1: ok ? 1 : 0,
      tp: 0,
      fp: a.size,
      fn: 0,
    };
  }
  const tp = [...a].filter((x) => t.has(x)).length;
  const precision = a.size ? tp / a.size : 0;
  const recall = tp / t.size;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { answered: true, precision, recall, f1, tp, fp: a.size - tp, fn: t.size - tp };
}

/** The entity names an item mentions: file basenames, class names, table names, service names. */
export function entitiesOf(item) {
  const fk = /^fk:(\w+)\.\w+->(\w+)$/.exec(String(item));
  if (fk) return [fk[1], fk[2]];
  const parts = String(item).split(/-\w+->|->|\|/);
  const out = [];
  for (const p of parts) {
    let s = p.trim();
    s = s.replace(/^(table|fk):/, '');
    s = s.split(':').pop();
    if (s.includes('/')) s = posix.basename(s);
    s = s.replace(/\.(js|ts|py|java)$/, '');
    if (s.includes('.')) s = s.split('.').pop();
    if (s) out.push(s);
  }
  return out;
}

const TEXT_EXT = /\.(svg|mmd|md|dot|json|puml|txt|html|d2)$/i;
const IMAGE_EXT = /\.(svg|png)$/i;

function walkFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  const entries = readdirSync(dir, { withFileTypes: true }).sort((x, y) =>
    x.name < y.name ? -1 : 1,
  );
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, out);
    else if (e.isFile()) out.push(p);
  }
  return out;
}

/** The words of an SVG: its <text> and <title> contents. Coordinates and styles are not evidence of anything. */
export function svgWords(svg) {
  const out = [];
  for (const m of svg.matchAll(/<(?:text|title)\b[^>]{0,400}>([^<]{0,400})</g)) out.push(m[1]);
  return out.join(' ');
}

/** What a run left behind: its text, and which files are images, for the diagram-mode coverage check. */
export function collectArtifacts(dirs) {
  const files = dirs.flatMap((d) => walkFiles(d)).filter((f) => !f.endsWith('index.jsonl'));
  let text = '';
  const docs = [];
  for (const f of files)
    if (TEXT_EXT.test(f) && statSync(f).size < 3_000_000) {
      const t = readFileSync(f, 'utf8');
      text += `\n${f.endsWith('.svg') ? svgWords(t) : t}`;
      docs.push({ path: f, text: t });
    }
  return { files, text, docs, images: files.filter((f) => IMAGE_EXT.test(f)).length };
}

/**
 * The documents that make up the FINAL diagram: of what the server wrote, only the files of its last render or export
 * call (earlier renders, saved analyzer graphs and intermediate files are not the picture the agent delivered),
 * plus everything the agent wrote by hand. `outDir` is the server's output directory.
 */
export function finalDocs(docs, outDir) {
  const inOut = (d) => d.path.startsWith(`${outDir}/`);
  const records = [];
  try {
    for (const day of readdirSync(outDir).sort()) {
      const f = join(outDir, day, 'index.jsonl');
      if (!existsSync(f)) continue;
      for (const l of readFileSync(f, 'utf8').split('\n').filter(Boolean)) {
        try {
          records.push({ day, rec: JSON.parse(l) });
        } catch {
          // a torn line
        }
      }
    }
  } catch {
    // no server output
  }
  const last = records
    .filter((r) => /^(render_|export_mermaid)/.test(String(r.rec.tool)) && r.rec.ok !== false)
    .at(-1);
  const names = new Set((last?.rec.files ?? []).map((f) => `${last.day}/${f.name}`));
  return docs.filter((d) =>
    inOut(d) ? names.size === 0 || names.has(d.path.slice(outDir.length + 1)) : true,
  );
}

/** Share of the truth's entities that appear in the artifacts. */
export function coverage(truthItems, artifactText, explicit) {
  const ents = explicit ?? [...new Set(truthItems.flatMap(entitiesOf))];
  if (!ents.length) return 1;
  return ents.filter((e) => artifactText.includes(e)).length / ents.length;
}

/** The error code of a failed tool result (our tools answer {"error":{"code":...}}); UNKNOWN when it has none. */
export function errorCodeOf(content) {
  const text = Array.isArray(content)
    ? content.map((x) => x?.text ?? '').join('')
    : String(content ?? '');
  try {
    const code = JSON.parse(text)?.error?.code;
    if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,40}$/.test(code)) return code;
  } catch {
    // not our JSON: the SDK rejected the arguments before the tool ran
  }
  return /Invalid arguments|validation/i.test(text) ? 'INVALID_PARAMS' : 'UNKNOWN';
}

/** Tokens and counters out of a stream-json run (one JSON object per line). */
export function digest(lines) {
  const tools = {};
  let init;
  let result;
  let firstInput;
  const diagramIds = new Set();
  const diagramErrorCodes = [];
  for (const l of lines) {
    let o;
    try {
      o = JSON.parse(l);
    } catch {
      continue;
    }
    if (o.type === 'system' && o.subtype === 'init') init = o;
    if (o.type === 'assistant') {
      const u = o.message?.usage;
      if (firstInput === undefined && u)
        firstInput =
          (u.input_tokens ?? 0) +
          (u.cache_creation_input_tokens ?? 0) +
          (u.cache_read_input_tokens ?? 0);
      for (const c of o.message?.content ?? [])
        if (c.type === 'tool_use') {
          tools[c.name] = (tools[c.name] ?? 0) + 1;
          if (c.name.includes('diagram-mcp')) diagramIds.add(c.id);
        }
    }
    // a failed call of one of our tools is a retry the agent had to make
    if (o.type === 'user' && Array.isArray(o.message?.content))
      for (const c of o.message.content)
        if (c?.type === 'tool_result' && c.is_error && diagramIds.has(c.tool_use_id))
          diagramErrorCodes.push(errorCodeOf(c.content));
    if (o.type === 'result') result = o;
  }
  const u = result?.usage ?? {};
  const diagramCalls = Object.entries(tools)
    .filter(([n]) => n.startsWith('mcp__diagram-mcp') || n.includes('diagram-mcp'))
    .reduce((a, [, c]) => a + c, 0);
  return {
    ok: result?.subtype === 'success' && !result?.is_error,
    resultText: result?.result ?? '',
    costUsd: result?.total_cost_usd ?? 0,
    durationMs: result?.duration_ms ?? 0,
    turns: result?.num_turns ?? 0,
    tokens: {
      input: u.input_tokens ?? 0,
      cacheCreate: u.cache_creation_input_tokens ?? 0,
      cacheRead: u.cache_read_input_tokens ?? 0,
      output: u.output_tokens ?? 0,
    },
    firstTurnInput: firstInput ?? 0,
    toolCalls: tools,
    diagramCalls,
    diagramErrors: diagramErrorCodes.length,
    diagramErrorCodes,
    toolCount: init?.tools?.length ?? 0,
    mcpServers: (init?.mcp_servers ?? []).map((s) => `${s.name}:${s.status}`),
    error: result?.is_error ? String(result?.result ?? '').slice(0, 300) : undefined,
  };
}

export const totalTokens = (t) => t.input + t.cacheCreate + t.cacheRead + t.output;

function hashSeed(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

/** A deterministic permutation of `items` for a seed string (Fisher-Yates over a seeded generator). */
export function shuffled(items, seed) {
  const next = hashSeed(String(seed));
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = next() % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Which trial tasks a set of changed files can affect: the tasks of every area whose paths the files fall under. A file
 * in shared code, or under src/ or plugin/ but in no area, can change any picture, so the answer is then the smoke set
 * (`fallback: true`, `ids` empty: the caller picks the smoke list). Files elsewhere (docs, tests) change nothing.
 */
export function affectedTasks(areas, files) {
  const hit = new Set();
  let fallback = false;
  for (const f of files) {
    let found = false;
    for (const [name, a] of Object.entries(areas.areas))
      if (a.paths.some((p) => f.startsWith(p))) {
        hit.add(name);
        found = true;
      }
    if (found) continue;
    if (
      areas.shared.some((p) => f.startsWith(p)) ||
      ['src/', 'plugin/', 'bin/'].some((p) => f.startsWith(p))
    )
      fallback = true;
  }
  const names = [...hit].sort();
  const ids = [...new Set(names.flatMap((n) => areas.areas[n].tasks))].sort();
  return { areas: names, ids: fallback ? [] : ids, fallback };
}

/** Tasks for a `--tasks` value: changed (the areas of the changed files, see affectedTasks), area:<name>, smoke (one of each family, the cheap check), all, default (diagram, analyzer, control groups), a group name, pilot or a list of ids. */
export function selectTasks(all, pick, pilot, smoke = [], areas = undefined, changed = []) {
  if (pick === 'all') return all;
  if (pick.startsWith('area:')) {
    const a = areas?.areas[pick.slice(5)];
    if (!a) throw new Error(`known areas: ${Object.keys(areas?.areas ?? {}).join(', ')}`);
    return all.filter((t) => a.tasks.includes(t.id));
  }
  if (pick === 'changed') {
    const r = affectedTasks(areas, changed);
    const want = r.fallback ? smoke : r.ids;
    return all.filter((t) => want.includes(t.id));
  }
  if (pick === 'default')
    return all.filter((t) => ['diagram', 'analyzer', 'control'].includes(t.group));
  if (pick === 'pilot') return all.filter((t) => pilot.includes(t.id));
  if (pick === 'smoke') return all.filter((t) => smoke.includes(t.id));
  const groups = new Set(all.map((t) => t.group));
  if (groups.has(pick)) return all.filter((t) => t.group === pick);
  const ids = pick.split(',');
  return all.filter((t) => ids.includes(t.id));
}
