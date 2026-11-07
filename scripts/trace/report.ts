// The report: per-tool table, top redundant patterns, stage split, prompt table. Text only, deterministic.
// Prompt text is never printed here (prompts.jsonl holds it); the report shows counts, sizes and prefix hashes.
import { findRedundancy } from './redundant.ts';
import { codeUnit, sha12 } from './read.ts';
import { callTokens, stageSplit } from './stages.ts';
import type { Benchmark, PromptRecord, TraceCall } from './types.ts';

const PREFIX = 200;
const TOP = 5;

const pct = (n: number, d: number): string => (d > 0 ? `${Math.round((n / d) * 100)}%` : 'n/a');

function table(head: string[], rows: (string | number)[][]): string[] {
  const line = (cells: (string | number)[]): string => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)];
}

export function renderReport(
  calls: TraceCall[],
  prompts: PromptRecord[],
  bench?: Benchmark,
): string {
  const out: string[] = [];
  const total = calls.reduce((a, c) => a + callTokens(c), 0);
  out.push('# Tool-call trace report', '');
  out.push(`${calls.length} calls, ${total} tokens (input + cache write + output).`, '');

  // per tool
  const tools = new Map<string, TraceCall[]>();
  for (const c of calls) {
    const g = tools.get(c.tool);
    if (g) g.push(c);
    else tools.set(c.tool, [c]);
  }
  const usedKnown = calls.some((c) => c.used !== null);
  out.push('## Per tool', '');
  const rows = [...tools.entries()]
    .sort((a, b) => b[1].length - a[1].length || codeUnit(a[0], b[0]))
    .map(([tool, g]) => {
      const n = (l: string): number => g.filter((c) => c.label === l).length;
      const used = g.filter((c) => c.used !== null);
      return [
        tool,
        g.length,
        n('right'),
        n('wrong'),
        n('avoidable'),
        n('unplaced'),
        used.length > 0 ? pct(used.filter((c) => c.used).length, used.length) : 'n/a',
        g.reduce((a, c) => a + callTokens(c), 0),
        g.filter((c) => c.error !== null).length,
      ];
    });
  out.push(
    ...table(
      ['tool', 'calls', 'right', 'wrong', 'avoidable', 'unplaced', 'used', 'tokens', 'failures'],
      rows,
    ),
  );
  const labelled = calls.filter((c) => c.label !== 'unplaced');
  out.push(
    '',
    `Tool fit (right of labelled): ${pct(calls.filter((c) => c.label === 'right').length, labelled.length)}. ` +
      (usedKnown ? '' : 'Used share is n/a: no delivered list was given.'),
    '',
  );

  // redundancy
  const patterns = findRedundancy(calls).slice(0, TOP);
  out.push('## Top redundant patterns', '');
  if (patterns.length === 0) out.push('none found', '');
  else
    out.push(
      ...table(
        ['pattern', 'subject', 'calls', 'tokens', 'share'],
        patterns.map((p) => [p.pattern, p.subject, p.count, p.tokens, pct(p.tokens, total)]),
      ),
      '',
    );

  // stages
  out.push('## Stage split', '');
  const stages = stageSplit(calls);
  out.push(
    ...table(
      ['stage', 'role', 'calls', 'tokens', 'seconds'],
      stages.map((s) => [s.stage, s.role, s.calls, s.tokens, Math.round(s.ms / 1000)]),
    ),
    '',
  );

  // prompts
  out.push('## Prompts', '');
  const byTo = new Map<string, { kind: string; n: number; chars: number }>();
  for (const p of prompts) {
    const k = `${p.kind}\u0000${p.to}`;
    const e = byTo.get(k) ?? { kind: p.kind, n: 0, chars: 0 };
    e.n++;
    e.chars += p.chars;
    byTo.set(k, e);
  }
  if (byTo.size === 0) out.push('none recorded', '');
  else {
    out.push(
      ...table(
        ['kind', 'to', 'prompts', 'chars'],
        [...byTo.entries()]
          .map(([k, e]) => [e.kind, k.slice(k.indexOf('\u0000') + 1), e.n, e.chars] as const)
          .sort((a, b) => codeUnit(a[0], b[0]) || codeUnit(a[1], b[1]))
          .map((r) => [...r]),
      ),
      '',
    );
    const prefixes = new Map<string, { to: Set<string>; n: number }>();
    for (const p of prompts) {
      if (p.kind !== 'agent-task' && p.kind !== 'agent-message') continue;
      if (p.text.length < PREFIX) continue;
      const h = sha12(p.text.slice(0, PREFIX));
      const e = prefixes.get(h) ?? { to: new Set<string>(), n: 0 };
      e.to.add(p.to);
      e.n++;
      prefixes.set(h, e);
    }
    const shared = [...prefixes.entries()].filter(([, e]) => e.to.size >= 2);
    out.push(`Shared ${PREFIX}-char prompt prefixes (sent to 2+ agents): ${shared.length}`);
    for (const [h, e] of shared.sort((a, b) => codeUnit(a[0], b[0])))
      out.push(`- prefix ${h}: ${e.n} prompts to ${e.to.size} agents`);
    out.push('');
  }

  if (bench) out.push(...benchSections(bench));

  out.push(
    '## Recommendations',
    '',
    'recommendations: fill in by hand (a skill line, a tool description, a step to drop).',
    '',
  );
  return out.join('\n');
}

const cell = (v: string | number | null): string =>
  v === null ? 'n/a' : String(v).replace(/[|\r\n]/g, ' ');
const rate = (v: number): string => `${Math.round(v * 100)}%`;

function benchSections(b: Benchmark): string[] {
  const out: string[] = ['## Performance', ''];
  if (b.byTool.length === 0) out.push('no calls', '');
  else
    out.push(
      ...table(
        [
          'tool',
          'calls',
          'fail rate',
          'p50 ms',
          'p95 ms',
          'max ms',
          'server p50',
          'server p95',
          'overhead',
          'bytes p50',
          'tokens/call',
        ],
        b.byTool.map((r) => [
          cell(r.tool),
          r.calls,
          rate(r.failRate),
          r.p50Ms,
          r.p95Ms,
          r.maxMs,
          cell(r.serverP50Ms),
          cell(r.serverP95Ms),
          r.overheadShare === null ? 'n/a' : rate(r.overheadShare),
          r.p50Bytes,
          r.tokensPerCall,
        ]),
      ),
      '',
    );
  out.push('## Task classes', '');
  if (b.byClass.length === 0) out.push('no tasks', '');
  else
    out.push(
      ...table(
        [
          'class',
          'size',
          'tasks',
          'delivered',
          'retried',
          'abandoned',
          'no diagram',
          'success rate',
          'p50 s',
          'p95 s',
          'tokens/task',
          'calls/task',
        ],
        b.byClass.map((r) => [
          cell(r.taskClass),
          r.size,
          r.tasks,
          r.delivered,
          r.retried,
          r.abandoned,
          r.noDiagram,
          rate(r.successRate),
          Math.round(r.p50TaskMs / 1000),
          Math.round(r.p95TaskMs / 1000),
          r.tokensPerTask,
          r.callsPerTask,
        ]),
      ),
      '',
    );
  return out;
}
