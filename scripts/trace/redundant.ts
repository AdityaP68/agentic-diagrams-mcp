// M12: duplicate work. Tokens of a call here are output + cache write (what the turn made and stored).
import { baseName } from './label.ts';
import { codeUnit } from './read.ts';
import type { RedundantPattern, TraceCall } from './types.ts';

type Pattern = RedundantPattern['pattern'];
/** A failed call counts as retried when the same tool follows within this many calls (same agent). */
const RETRY_WINDOW = 5;

const tok = (c: TraceCall): number => c.tokens.output + c.tokens.cacheWrite;
const isRender = (c: TraceCall): boolean => baseName(c.tool).startsWith('render_');
/** Tools whose same-hash repeat is waste (a repeated Read is the reread pattern; Bash/Edit/Write legitimately repeat). */
const hashChecked = (c: TraceCall): boolean =>
  !isRender(c) && (c.tool.startsWith('mcp__') || c.tool === 'Grep' || c.tool === 'Glob');

export function findRedundancy(calls: TraceCall[]): RedundantPattern[] {
  const acc = new Map<string, RedundantPattern>();
  const add = (pattern: Pattern, subject: string, count: number, tokens: number): void => {
    const k = `${pattern}\u0000${subject}`;
    const e = acc.get(k);
    if (e) {
      e.count += count;
      e.tokens += tokens;
    } else acc.set(k, { pattern, subject, count, tokens });
  };

  // reread-same-agent: a Read of a path already read by this agent, with no Edit/Write of it in between.
  const segs = new Map<string, { path: string; n: number; t: number }>();
  // same-hash and rerender-no-change: groups by tool + argument hash, across agents.
  const groups = new Map<string, TraceCall[]>();
  // cross-agent-read: reads of one path by two or more roles.
  const reads = new Map<string, { roles: Set<string>; n: number; t: number }>();

  for (const c of calls) {
    if (c.tool === 'Read' && c.target !== null) {
      const k = `${c.role}\u0000${c.target}`;
      const s = segs.get(k) ?? { path: c.target, n: 0, t: 0 };
      s.n++;
      s.t += tok(c);
      segs.set(k, s);
      const r = reads.get(c.target) ?? { roles: new Set<string>(), n: 0, t: 0 };
      r.roles.add(c.role);
      r.n++;
      r.t += tok(c);
      reads.set(c.target, r);
    } else if ((c.tool === 'Edit' || c.tool === 'Write') && c.target !== null) {
      const k = `${c.role}\u0000${c.target}`;
      const s = segs.get(k);
      if (s) {
        if (s.n >= 2) add('reread-same-agent', s.path, s.n, s.t);
        segs.delete(k);
      }
    }
    if (hashChecked(c) || isRender(c)) {
      const k = `${c.tool}\u0000${c.argHash}`;
      const g = groups.get(k);
      if (g) g.push(c);
      else groups.set(k, [c]);
    }
  }
  for (const s of segs.values()) if (s.n >= 2) add('reread-same-agent', s.path, s.n, s.t);
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const t = g.reduce((a, c) => a + tok(c), 0);
    add(isRender(g[0]!) ? 'rerender-no-change' : 'same-hash', g[0]!.tool, g.length, t);
  }
  for (const [path, r] of reads) if (r.roles.size >= 2) add('cross-agent-read', path, r.n, r.t);

  // failed-retry: an error, then the same tool again soon after.
  for (let i = 0; i < calls.length; i++) {
    const c = calls[i]!;
    if (c.error === null) continue;
    for (let j = i + 1; j < calls.length && j <= i + RETRY_WINDOW; j++) {
      const r = calls[j]!;
      if (r.role === c.role && r.tool === c.tool) {
        add('failed-retry', c.tool, 2, tok(c) + tok(r));
        break;
      }
    }
  }

  return [...acc.values()].sort(
    (a, b) =>
      b.tokens - a.tokens || codeUnit(a.subject, b.subject) || codeUnit(a.pattern, b.pattern),
  );
}
