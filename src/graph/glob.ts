// A small glob matcher for node ids (paths): `*` and `?` stay inside one path segment, `**` crosses segments,
// `**/` also matches zero directories, `[abc]` / `[a-z]` / `[!x]` classes, `{a,b}` alternatives (not nested),
// a trailing `/` means "everything below". Matching is a linear DP over (pattern tokens x string): no regex, so
// hostile patterns cannot cause catastrophic backtracking. Pure.

export const MAX_GLOB_LENGTH = 256;
const MAX_ALTERNATIVES = 64;

type Token =
  | { t: 'lit'; c: string }
  | { t: 'any1' }
  | { t: 'star' }
  | { t: 'globstar' }
  | { t: 'gsdir' }
  | { t: 'class'; neg: boolean; ranges: [number, number][] };

function expandBraces(p: string): string[] {
  const open = p.indexOf('{');
  if (open < 0) return [p];
  const close = p.indexOf('}', open);
  if (close < 0) throw new Error('unbalanced brace "{"');
  const head = p.slice(0, open);
  const tail = p.slice(close + 1);
  const out: string[] = [];
  for (const alt of p.slice(open + 1, close).split(',')) {
    for (const rest of expandBraces(head + alt + tail)) {
      out.push(rest);
      if (out.length > MAX_ALTERNATIVES) throw new Error('too many brace alternatives');
    }
  }
  return out;
}

function tokenize(p: string): Token[] {
  const out: Token[] = [];
  const cps = [...p];
  for (let i = 0; i < cps.length; i++) {
    const c = cps[i]!;
    if (c === '\\' && i + 1 < cps.length) out.push({ t: 'lit', c: cps[++i]! });
    else if (c === '?') out.push({ t: 'any1' });
    else if (c === '*') {
      let j = i;
      while (cps[j + 1] === '*') j++;
      const multi = j > i;
      i = j;
      if (multi) {
        const atSegStart = out.length === 0 || (out[out.length - 1] as { c?: string }).c === '/';
        if (cps[i + 1] === '/' && atSegStart) {
          out.push({ t: 'gsdir' });
          i++; // the slash belongs to the token
        } else out.push({ t: 'globstar' });
      } else out.push({ t: 'star' });
    } else if (c === '[') {
      const close = cps.indexOf(']', i + 2);
      if (close < 0) throw new Error('unterminated character class "["');
      else {
        let k = i + 1;
        const neg = cps[k] === '!' || cps[k] === '^';
        if (neg) k++;
        const ranges: [number, number][] = [];
        while (k < close) {
          const a = cps[k]!.codePointAt(0)!;
          if (cps[k + 1] === '-' && k + 2 < close) {
            ranges.push([a, cps[k + 2]!.codePointAt(0)!]);
            k += 3;
          } else {
            ranges.push([a, a]);
            k++;
          }
        }
        out.push({ t: 'class', neg, ranges });
        i = close;
      }
    } else out.push({ t: 'lit', c });
  }
  return out;
}

function matchTokens(tokens: Token[], s: readonly string[]): boolean {
  const n = s.length;
  let prev = new Uint8Array(n + 1);
  prev[0] = 1;
  for (const tok of tokens) {
    const next = new Uint8Array(n + 1);
    switch (tok.t) {
      case 'lit':
        for (let p = 0; p < n; p++) if (prev[p] && s[p] === tok.c) next[p + 1] = 1;
        break;
      case 'any1':
        for (let p = 0; p < n; p++) if (prev[p] && s[p] !== '/') next[p + 1] = 1;
        break;
      case 'class':
        for (let p = 0; p < n; p++) {
          if (!prev[p] || s[p] === '/') continue;
          const cp = s[p]!.codePointAt(0)!;
          const inside = tok.ranges.some(([lo, hi]) => cp >= lo && cp <= hi);
          if (inside !== tok.neg) next[p + 1] = 1;
        }
        break;
      case 'star':
        for (let q = 0; q <= n; q++)
          next[q] = prev[q]! | (q > 0 && next[q - 1] && s[q - 1] !== '/' ? 1 : 0);
        break;
      case 'globstar':
        for (let q = 0; q <= n; q++) next[q] = prev[q]! | (q > 0 && next[q - 1] ? 1 : 0);
        break;
      case 'gsdir': {
        let any = 0; // some prev[p] with p <= q - 1
        for (let q = 0; q <= n; q++) {
          if (q > 0) any |= prev[q - 1]!;
          next[q] = prev[q]! | (q > 0 && s[q - 1] === '/' && any ? 1 : 0);
        }
        break;
      }
    }
    prev = next;
  }
  return prev[n] === 1;
}

/** Tokens summed over all brace alternatives of one pattern. */
export const MAX_GLOB_WORK = 1_024;
/** Tokens summed over all patterns of one operation. */
export const MAX_GLOBS_WORK = 4_096;

export interface Glob {
  readonly source: string;
  readonly work: number;
  test(s: string): boolean;
}

export function compileGlob(pattern: string): Glob {
  if (pattern.length === 0) throw new Error('empty glob');
  if (pattern.length > MAX_GLOB_LENGTH)
    throw new Error(`glob longer than ${MAX_GLOB_LENGTH} characters`);
  const normalized = pattern.endsWith('/') ? `${pattern}**` : pattern;
  const alts = expandBraces(normalized).map(tokenize);
  // matching costs tokens x id length per alternative: bound the work one pattern can ask for
  const work = alts.reduce((a, t) => a + t.length, 0);
  if (work > MAX_GLOB_WORK) throw new Error('glob too complex (too many tokens and alternatives)');
  return {
    source: pattern,
    work,
    test(s: string): boolean {
      const cps = [...s];
      return alts.some((t) => matchTokens(t, cps));
    },
  };
}

/** Compile a list of patterns; a node matches when any pattern does. */
export function compileGlobs(patterns: readonly string[]): { test(s: string): boolean } {
  const globs = patterns.map(compileGlob);
  if (globs.reduce((a, g) => a + g.work, 0) > MAX_GLOBS_WORK)
    throw new Error('glob patterns too complex in total');
  return { test: (s) => globs.some((g) => g.test(s)) };
}
