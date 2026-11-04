// Tasks: one per owner message. A task owns the main-thread calls up to the next owner message and the subagent calls
// whose tool_use time falls in the same span [this message, next message).
import { DIAGRAM_CLASSES, classOf, sizeBand } from './classify.ts';
import { scan, sha12, codeUnit } from './read.ts';
import { getSidecar } from './sidecar.ts';
import { attachServer } from './serverrec.ts';
import { callTokens } from './stages.ts';
import type {
  Outcome,
  ServerRecord,
  SubagentInput,
  TaskClass,
  TaskRecord,
  TraceCall,
} from './types.ts';

export function readTasks(
  mainText: string,
  subs: SubagentInput[],
  opts: { servers?: ServerRecord[] } = {},
): TaskRecord[] {
  const s = scan(mainText, subs);
  const owners = [...s.owners].sort((a, b) => a.line - b.line);
  if (owners.length === 0) return [];
  const calls = attachServer(
    s.calls.map((c) => c.call),
    opts.servers ?? [],
  );
  const starts = owners.map((o) => {
    const t = o.ts === null ? NaN : Date.parse(o.ts);
    return Number.isFinite(t) ? t : null;
  });
  const buckets: TraceCall[][] = owners.map(() => []);
  s.calls.forEach((sc, i) => {
    const call = calls[i]!;
    let k = -1;
    if (call.role === 'main') {
      for (let j = 0; j < owners.length; j++) if (owners[j]!.line < sc.line) k = j;
    } else {
      const t0 = getSidecar(call).t0;
      if (t0 !== null && t0 !== undefined) {
        for (let j = 0; j < owners.length; j++) {
          const st = starts[j];
          if (st !== null && st !== undefined && st <= t0) k = j;
        }
      }
    }
    if (k >= 0) buckets[k]!.push(call);
  });
  return owners.map((o, index) => {
    const cs = buckets[index]!;
    const classes = new Set<TaskClass>();
    const diagram: TraceCall[] = [];
    let nodes: number | null = null;
    for (const c of cs) {
      const k = classOf(c.tool);
      if (k !== 'other') classes.add(k);
      if (DIAGRAM_CLASSES.has(k)) diagram.push(c);
      const n = getSidecar(c).server?.nodes;
      if (n !== null && n !== undefined && (nodes === null || n > nodes)) nodes = n;
    }
    let outcome: Outcome = 'no-diagram';
    if (diagram.length > 0) {
      const last = diagram[diagram.length - 1]!;
      const earlierFailed = diagram.slice(0, -1).some((c) => c.error !== null);
      outcome = last.error !== null ? 'abandoned' : earlierFailed ? 'retried' : 'delivered';
    }
    return {
      index,
      startedAt: o.ts,
      promptHash: sha12(o.text),
      calls: cs.length,
      tokens: cs.reduce((a, c) => a + callTokens(c), 0),
      ms: cs.reduce((a, c) => a + (c.ms ?? 0), 0),
      classes: classes.size > 0 ? [...classes].sort(codeUnit) : ['other'],
      size: sizeBand(nodes),
      outcome,
    };
  });
}
