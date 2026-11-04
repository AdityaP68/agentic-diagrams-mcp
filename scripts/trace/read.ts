// Reads Claude Code transcripts (JSONL) into tool-call records. Pure: text in, records out.
// Transcript lines are untrusted data: every field is type-checked, nothing throws, and no prompt, result or file text is
// copied into a TraceCall (prompts.ts is the only place input text is kept, in its own records).
import { createHash } from 'node:crypto';
import { setSidecar, type Sidecar } from './sidecar.ts';
import type { Stage, SubagentInput, TraceCall } from './types.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export const sha12 = (s: string): string =>
  createHash('sha256').update(s).digest('hex').slice(0, 12);

const MAX_DEPTH = 64;
/** JSON with keys sorted at every level, so key order never changes a hash. */
export function canonical(v: unknown, depth = 0): string {
  if (depth > MAX_DEPTH) return '"~deep~"';
  if (Array.isArray(v)) return '[' + v.map((x) => canonical(x, depth + 1)).join(',') + ']';
  if (isObj(v)) {
    const keys = Object.keys(v).sort(codeUnit);
    return (
      '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(v[k], depth + 1)).join(',') + '}'
    );
  }
  return JSON.stringify(v) ?? 'null';
}

export function codeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function stageForRole(description: string): Stage {
  const d = description.toLowerCase();
  if (d.includes('inventory') || d.includes('facts')) return 'inventory';
  if (/review|fact-check|critic|reader/.test(d)) return 'review';
  if (/\bfix/.test(d)) return 'fix';
  return 'generate';
}

/** A tool call as found in a transcript, with its input (kept for prompts.ts; never copied into TraceCall). */
export interface ScannedCall {
  call: TraceCall;
  input: Obj;
  /** Timestamp string of the assistant line, or null. */
  ts: string | null;
  /** Line number in its file, for ordering against owner messages. */
  line: number;
}
export interface ScannedOwner {
  text: string;
  ts: string | null;
  line: number;
}
export interface Scanned {
  calls: ScannedCall[];
  owners: ScannedOwner[];
}

interface Turn {
  ts: string | null;
  usage: Obj | null;
  ids: string[];
  uses: Map<string, { name: string; input: Obj; ts: string | null; line: number }>;
}

function parseLines(text: string): { d: Obj; line: number }[] {
  const out: { d: Obj; line: number }[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (!l.trim()) continue;
    try {
      const d: unknown = JSON.parse(l);
      if (isObj(d)) out.push({ d, line: i });
    } catch {
      // not JSON: skipped
    }
  }
  return out;
}

function isPath(s: string): boolean {
  if (!s.startsWith('/') || s.length > 4096) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 32 || c === 127) return false;
  }
  return true;
}

function targetOf(tool: string, input: Obj): string | null {
  if (tool.startsWith('mcp__'))
    return /^mcp__[A-Za-z0-9_-]+__[A-Za-z0-9_]+$/.test(tool) ? tool : null;
  let p: string | null;
  switch (tool) {
    case 'Read':
    case 'Edit':
    case 'Write':
      p = str(input.file_path);
      break;
    case 'Grep':
    case 'Glob':
      p = str(input.path);
      break;
    case 'NotebookEdit':
      p = str(input.notebook_path);
      break;
    default:
      p = null;
  }
  return p !== null && isPath(p) ? p : null;
}

const BASH_STRUCTURE = /(^|[\s;&|(])(find|tree)(\s|$)|(^|[\s;&|(])ls\s+(-\w*R|-\w*\s+-\w*R)/;

function resultBytes(content: unknown): number {
  if (typeof content === 'string') return Buffer.byteLength(content);
  if (Array.isArray(content)) {
    let n = 0;
    for (const b of content)
      if (isObj(b) && typeof b.text === 'string') n += Buffer.byteLength(b.text);
    return n;
  }
  return 0;
}

function ownerText(content: unknown): string | null {
  if (typeof content === 'string') return content.length > 0 ? content : null;
  if (!Array.isArray(content)) return null;
  const parts: string[] = [];
  for (const b of content) {
    if (!isObj(b)) continue;
    if (b.type === 'tool_result') return null;
    if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text);
  }
  return parts.length > 0 ? parts.join('\n') : null;
}

function scanFile(
  text: string,
  role: string,
  stage: Stage,
  isMain: boolean,
  startSeq: number,
): Scanned {
  const turns = new Map<string, Turn>();
  const results = new Map<string, { bytes: number; ts: string | null; isError: boolean }>();
  const owners: ScannedOwner[] = [];
  let anon = 0;
  for (const { d, line } of parseLines(text)) {
    const msg = isObj(d.message) ? d.message : null;
    if (!msg) continue;
    const ts = str(d.timestamp);
    if (d.type === 'assistant') {
      if (!Array.isArray(msg.content)) continue;
      const key = str(d.requestId) ?? str(msg.id) ?? `anon${anon++}`;
      let t = turns.get(key);
      if (!t) {
        t = { ts, usage: null, ids: [], uses: new Map() };
        turns.set(key, t);
      }
      if (isObj(msg.usage)) t.usage = msg.usage;
      for (const b of msg.content) {
        if (!isObj(b) || b.type !== 'tool_use') continue;
        const id = str(b.id);
        const name = str(b.name);
        if (id === null || name === null || t.uses.has(id)) continue;
        t.ids.push(id);
        t.uses.set(id, { name, input: isObj(b.input) ? b.input : {}, ts, line });
      }
    } else if (d.type === 'user') {
      if (Array.isArray(msg.content)) {
        for (const b of msg.content) {
          if (!isObj(b) || b.type !== 'tool_result') continue;
          const id = str(b.tool_use_id);
          if (id !== null)
            results.set(id, { bytes: resultBytes(b.content), ts, isError: b.is_error === true });
        }
      }
      if (isMain) {
        const o = ownerText(msg.content);
        if (o !== null) owners.push({ text: o, ts, line });
      }
    }
  }
  const calls: ScannedCall[] = [];
  let seq = startSeq;
  for (const t of turns.values()) {
    const n = t.ids.length;
    if (n === 0) continue;
    const u = t.usage ?? {};
    const share = (v: unknown): number => Math.floor(num(v) / n);
    for (const id of t.ids) {
      const use = t.uses.get(id)!;
      const res = results.get(id);
      let ms: number | null = null;
      if (res && use.ts && res.ts) {
        const diff = Date.parse(res.ts) - Date.parse(use.ts);
        if (Number.isFinite(diff) && diff >= 0) ms = diff;
      }
      const call: TraceCall = {
        seq: seq++,
        role,
        stage,
        tool: use.name,
        argHash: sha12(canonical(use.input)),
        target: targetOf(use.name, use.input),
        resultBytes: res?.bytes ?? 0,
        error: res?.isError ? 'tool_error' : null,
        tokens: {
          input: share(u.input_tokens),
          cacheRead: share(u.cache_read_input_tokens),
          cacheWrite: share(u.cache_creation_input_tokens),
          output: share(u.output_tokens),
        },
        ms,
        label: 'unplaced',
        used: null,
      };
      const side: Sidecar = {
        t0: use.ts ? Date.parse(use.ts) : null,
        t1: res?.ts ? Date.parse(res.ts) : null,
      };
      if (side.t0 !== null && !Number.isFinite(side.t0)) side.t0 = null;
      if (side.t1 !== null && !Number.isFinite(side.t1)) side.t1 = null;
      if (typeof use.input.source === 'string') side.src = sha12(use.input.source);
      if (typeof use.input.kind === 'string') side.kind = use.input.kind;
      if (use.name === 'Bash' && typeof use.input.command === 'string')
        side.bashStructure = BASH_STRUCTURE.test(use.input.command);
      setSidecar(call, side);
      calls.push({ call, input: use.input, ts: use.ts, line: use.line });
    }
  }
  return { calls, owners };
}

/** Main transcript first, then the subagents sorted by file name (input order never matters). */
export function scan(
  mainText: string,
  subs: SubagentInput[],
  opts: { stage?: Stage } = {},
): Scanned {
  const main = scanFile(mainText, 'main', opts.stage ?? 'generate', true, 0);
  const calls = [...main.calls];
  const sorted = [...subs].sort((a, b) => codeUnit(String(a.name), String(b.name)));
  for (const s of sorted) {
    const desc =
      isObj(s.meta) && typeof s.meta.description === 'string' && s.meta.description.trim()
        ? s.meta.description.trim()
        : null;
    const role = desc ?? `subagent:${String(s.name)}`;
    const stage = opts.stage ?? (desc ? stageForRole(desc) : 'generate');
    const r = scanFile(typeof s.text === 'string' ? s.text : '', role, stage, false, calls.length);
    calls.push(...r.calls);
  }
  return { calls, owners: main.owners };
}

export function readCalls(
  mainText: string,
  subs: SubagentInput[],
  opts: { stage?: Stage } = {},
): TraceCall[] {
  return scan(mainText, subs, opts).calls.map((c) => c.call);
}
