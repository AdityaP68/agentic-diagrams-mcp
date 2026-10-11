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
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, out);
    else if (e.isFile()) out.push(p);
  }
  return out;
}

/** What a run left behind: its text, and which files are images, for the diagram-mode coverage check. */
export function collectArtifacts(dirs) {
  const files = dirs.flatMap((d) => walkFiles(d)).filter((f) => !f.endsWith('index.jsonl'));
  let text = '';
  for (const f of files)
    if (TEXT_EXT.test(f) && statSync(f).size < 3_000_000) text += `\n${readFileSync(f, 'utf8')}`;
  return { files, text, images: files.filter((f) => IMAGE_EXT.test(f)).length };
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
