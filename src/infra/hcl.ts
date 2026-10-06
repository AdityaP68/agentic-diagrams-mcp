// HCL (Terraform) subset parser, own implementation: blocks with labels, attributes, comments, quoted
// templates with ${} / %{} interpolation, heredocs, nested expressions. Expression VALUES are never kept as
// text: only the tokens are retained so references can be extracted. Pure and worker-safe.

export type HTokType = 'id' | 'str' | 'num' | 'p' | 'nl' | 'eof';
export interface HTok {
  t: HTokType;
  v: string;
  line: number;
  /** For strings and heredocs: token lists of the `${}` / `%{}` interpolations inside. */
  interp?: HTok[][];
}

export interface HAttr {
  name: string;
  tokens: HTok[];
  line: number;
}
export interface HBlock {
  type: string;
  labels: string[];
  line: number;
  attrs: HAttr[];
  blocks: HBlock[];
}

export class HclError extends Error {
  readonly code: string;
  readonly line: number;
  constructor(code: string, line: number) {
    super(code);
    this.code = code;
    this.line = line;
  }
}

const MAX_NEST = 32;

const isIdStart = (c: number) =>
  (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c >= 0x80;
const isIdPart = (c: number) => isIdStart(c) || (c >= 48 && c <= 57) || c === 45;
const isDigit = (c: number) => c >= 48 && c <= 57;

const TWO = new Set(['==', '!=', '<=', '>=', '&&', '||', '=>']);

class Lexer {
  i = 0;
  line = 1;
  constructor(
    readonly text: string,
    readonly nest: number,
  ) {}

  /** Tokenize until EOF, or (stopAtBrace) until the unmatched `}` that closes an interpolation. */
  run(stopAtBrace: boolean): HTok[] {
    const { text } = this;
    const n = text.length;
    const out: HTok[] = [];
    let depth = 0;
    while (this.i < n) {
      const c = text.charCodeAt(this.i);
      if (c === 10) {
        out.push({ t: 'nl', v: '\n', line: this.line });
        this.line++;
        this.i++;
        continue;
      }
      if (c === 32 || c === 9 || c === 13) {
        this.i++;
        continue;
      }
      if (c === 35 || (c === 47 && text.charCodeAt(this.i + 1) === 47)) {
        const e = text.indexOf('\n', this.i);
        this.i = e < 0 ? n : e;
        continue;
      }
      if (c === 47 && text.charCodeAt(this.i + 1) === 42) {
        const e = text.indexOf('*/', this.i + 2);
        if (e < 0) throw new HclError('HCL_UNTERMINATED_COMMENT', this.line);
        for (let k = this.i; k < e; k++) if (text.charCodeAt(k) === 10) this.line++;
        this.i = e + 2;
        continue;
      }
      if (c === 34) {
        out.push(this.string());
        continue;
      }
      if (c === 60 && text.charCodeAt(this.i + 1) === 60) {
        const h = this.heredoc();
        if (h) {
          out.push(h);
          continue;
        }
      }
      if (isDigit(c)) {
        let j = this.i + 1;
        while (
          j < n &&
          (isDigit(text.charCodeAt(j)) || text.charCodeAt(j) === 46 || isIdPart(text.charCodeAt(j)))
        ) {
          // stop before ".name" attribute access on a number-like index (x.0.y): keep simple numbers
          if (text.charCodeAt(j) === 46 && !isDigit(text.charCodeAt(j + 1))) break;
          j++;
        }
        out.push({ t: 'num', v: text.slice(this.i, j), line: this.line });
        this.i = j;
        continue;
      }
      if (isIdStart(c)) {
        let j = this.i + 1;
        while (j < n && isIdPart(text.charCodeAt(j))) j++;
        out.push({ t: 'id', v: text.slice(this.i, j), line: this.line });
        this.i = j;
        continue;
      }
      const two = text.slice(this.i, this.i + 2);
      if (two === '..' && text.charCodeAt(this.i + 2) === 46) {
        out.push({ t: 'p', v: '...', line: this.line });
        this.i += 3;
        continue;
      }
      if (TWO.has(two)) {
        out.push({ t: 'p', v: two, line: this.line });
        this.i += 2;
        continue;
      }
      const ch = text[this.i]!;
      if (ch === '{') depth++;
      if (ch === '}') {
        if (stopAtBrace && depth === 0) {
          this.i++;
          return out;
        }
        depth--;
      }
      out.push({ t: 'p', v: ch, line: this.line });
      this.i++;
    }
    if (stopAtBrace) throw new HclError('HCL_UNTERMINATED_INTERPOLATION', this.line);
    return out;
  }

  private sub(start: number): { toks: HTok[]; end: number } {
    if (this.nest >= MAX_NEST) throw new HclError('HCL_TOO_DEEP', this.line);
    const lx = new Lexer(this.text, this.nest + 1);
    lx.i = start;
    lx.line = this.line;
    const toks = lx.run(true);
    this.line = lx.line;
    return { toks, end: lx.i };
  }

  private string(): HTok {
    const { text } = this;
    const n = text.length;
    const line = this.line;
    const interp: HTok[][] = [];
    let v = '';
    this.i++;
    for (;;) {
      if (this.i >= n) throw new HclError('HCL_UNTERMINATED_STRING', line);
      const c = text.charCodeAt(this.i);
      if (c === 34) {
        this.i++;
        break;
      }
      if (c === 10) throw new HclError('HCL_UNTERMINATED_STRING', line);
      if (c === 92) {
        v += text[this.i + 1] ?? '';
        this.i += 2;
        continue;
      }
      if (
        (c === 36 || c === 37) &&
        text.charCodeAt(this.i + 1) === c &&
        text.charCodeAt(this.i + 2) === 123
      ) {
        // $${ and %%{ are literal escapes
        v += text.slice(this.i + 1, this.i + 3);
        this.i += 3;
        continue;
      }
      if ((c === 36 || c === 37) && text.charCodeAt(this.i + 1) === 123) {
        const s = this.sub(this.i + 2);
        interp.push(s.toks);
        this.i = s.end;
        v += '\u0000';
        continue;
      }
      v += text[this.i];
      this.i++;
    }
    return { t: 'str', v, line, ...(interp.length ? { interp } : {}) };
  }

  private heredoc(): HTok | undefined {
    const { text } = this;
    const m = /^<<(-?)([A-Za-z_][A-Za-z0-9_]*)[ \t]*\r?\n/.exec(text.slice(this.i, this.i + 140));
    if (!m) return undefined;
    const marker = m[2]!;
    const line = this.line;
    let p = this.i + m[0].length;
    this.line++;
    const interp: HTok[][] = [];
    for (;;) {
      if (p > text.length) throw new HclError('HCL_UNTERMINATED_HEREDOC', line);
      let e = text.indexOf('\n', p);
      if (e < 0) e = text.length;
      const row = text.slice(p, e);
      if (row.trim() === marker) {
        this.i = e;
        return { t: 'str', v: '', line, ...(interp.length ? { interp } : {}) };
      }
      // interpolations on this row (rows are lexed one at a time so line numbers stay right)
      let k = 0;
      while (k < row.length) {
        const c = row.charCodeAt(k);
        if (
          (c === 36 || c === 37) &&
          row.charCodeAt(k + 1) === c &&
          row.charCodeAt(k + 2) === 123
        ) {
          k += 3;
          continue;
        }
        if ((c === 36 || c === 37) && row.charCodeAt(k + 1) === 123) {
          // find the matching brace on the same row (multi-row interpolations in heredocs are ignored)
          let depth = 0;
          let q = k + 2;
          let quote = 0;
          for (; q < row.length; q++) {
            const d = row.charCodeAt(q);
            if (quote) {
              if (d === 92) q++;
              else if (d === quote) quote = 0;
            } else if (d === 34) quote = d;
            else if (d === 123) depth++;
            else if (d === 125) {
              if (depth === 0) break;
              depth--;
            }
          }
          if (q < row.length) {
            if (this.nest >= MAX_NEST) throw new HclError('HCL_TOO_DEEP', this.line);
            const lx = new Lexer(row.slice(k + 2, q), this.nest + 1);
            lx.line = this.line;
            try {
              interp.push(lx.run(false));
            } catch {
              /* an interpolation we cannot lex is skipped (the heredoc body is data) */
            }
            k = q + 1;
            continue;
          }
        }
        k++;
      }
      this.line++;
      if (e >= text.length) throw new HclError('HCL_UNTERMINATED_HEREDOC', line);
      p = e + 1;
    }
  }
}

export function lexHcl(text: string): HTok[] {
  const toks = new Lexer(text, 0).run(false);
  toks.push({ t: 'eof', v: '', line: 0 });
  return toks;
}

/** Parse a whole file into top-level blocks (attributes at the top level are ignored). */
export function parseHcl(text: string): HBlock[] {
  const toks = lexHcl(text);
  let p = 0;
  const at = (k = 0) => toks[Math.min(p + k, toks.length - 1)]!;
  const skipNl = () => {
    while (at().t === 'nl') p++;
  };

  const expr = (): HTok[] => {
    const out: HTok[] = [];
    let depth = 0;
    for (;;) {
      const t = at();
      if (t.t === 'eof') break;
      if (t.t === 'nl' && depth <= 0) break;
      if (t.t === 'p') {
        if (t.v === '(' || t.v === '[' || t.v === '{') depth++;
        else if (t.v === ')' || t.v === ']' || t.v === '}') {
          if (depth === 0) break; // closes the enclosing one-line block
          depth--;
        }
      }
      if (t.t !== 'nl') out.push(t);
      p++;
    }
    return out;
  };

  const body = (level: number, inBlock: boolean): { attrs: HAttr[]; blocks: HBlock[] } => {
    if (level > MAX_NEST) throw new HclError('HCL_TOO_DEEP', at().line);
    const attrs: HAttr[] = [];
    const blocks: HBlock[] = [];
    for (;;) {
      skipNl();
      const t = at();
      if (t.t === 'eof') {
        if (inBlock)
          throw new HclError('HCL_UNBALANCED_BRACES', t.line || toks[toks.length - 2]?.line || 1);
        break;
      }
      if (t.t === 'p' && t.v === '}') {
        if (!inBlock) throw new HclError('HCL_UNBALANCED_BRACES', t.line);
        p++;
        break;
      }
      if (t.t !== 'id' && t.t !== 'str') throw new HclError('HCL_UNEXPECTED_TOKEN', t.line);
      const nameTok = t;
      p++;
      const nx = at();
      if (nx.t === 'p' && nx.v === '=') {
        p++;
        attrs.push({ name: nameTok.v, tokens: expr(), line: nameTok.line });
        continue;
      }
      // block: labels then "{"
      const labels: string[] = [];
      while (at().t === 'str' || at().t === 'id') labels.push(toks[p++]!.v);
      if (!(at().t === 'p' && at().v === '{'))
        throw new HclError('HCL_EXPECTED_BLOCK_BODY', at().line || nameTok.line);
      p++;
      const inner = body(level + 1, true);
      blocks.push({
        type: nameTok.v,
        labels,
        line: nameTok.line,
        attrs: inner.attrs,
        blocks: inner.blocks,
      });
    }
    return { attrs, blocks };
  };

  const top = body(0, false);
  return top.blocks;
}

const KEYWORDS = new Set(['true', 'false', 'null', 'for', 'in', 'if']);

/**
 * Reference chains (`aws_x.y.attr`, `var.v`, `module.m.out`) in an expression token list. Iterator variables of
 * `for` expressions and names in `extraScope` (dynamic block iterators) are excluded. Function names are skipped.
 */
export function referenceChains(tokens: HTok[], extraScope: Set<string> = new Set()): string[][] {
  const out: string[][] = [];
  const walk = (toks: HTok[], scope: Set<string>) => {
    // for-expression scopes: [for k, v in ...] / {for ...}: iterator names live until the group closes
    const scopes: { names: Set<string>; end: number }[] = [];
    let closes: Int32Array | undefined;
    const closeOf = (open: number): number => {
      if (!closes) {
        // matching brackets in one pass (a per-`for` scan would be quadratic on hostile input)
        closes = new Int32Array(toks.length).fill(toks.length);
        const stack: number[] = [];
        for (let k = 0; k < toks.length; k++) {
          const t = toks[k]!;
          if (t.t !== 'p') continue;
          if (t.v === '[' || t.v === '{' || t.v === '(') stack.push(k);
          else if (t.v === ']' || t.v === '}' || t.v === ')') {
            const o = stack.pop();
            if (o !== undefined) closes[o] = k;
          }
        }
      }
      return closes[open] ?? toks.length;
    };
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i]!;
      while (scopes.length && scopes[scopes.length - 1]!.end < i) scopes.pop();
      if (t.t === 'str') {
        for (const inner of t.interp ?? [])
          walk(inner, new Set([...scope, ...scopes.flatMap((s) => [...s.names])]));
        continue;
      }
      if (
        t.t === 'p' &&
        (t.v === '[' || t.v === '{') &&
        toks[i + 1]?.t === 'id' &&
        toks[i + 1]!.v === 'for'
      ) {
        const names = new Set<string>();
        let k = i + 2;
        while (k < toks.length && k < i + 24 && !(toks[k]!.t === 'id' && toks[k]!.v === 'in')) {
          if (toks[k]!.t === 'id') names.add(toks[k]!.v);
          k++;
        }
        if (scopes.length < 64) scopes.push({ names, end: closeOf(i) });
        continue;
      }
      if (t.t !== 'id' || KEYWORDS.has(t.v)) continue;
      const prev = toks[i - 1];
      if (prev && prev.t === 'p' && (prev.v === '.' || prev.v === '...')) continue;
      const segs = [t.v];
      let j = i + 1;
      while (
        toks[j]?.t === 'p' &&
        toks[j]!.v === '.' &&
        (toks[j + 1]?.t === 'id' || toks[j + 1]?.t === 'num')
      ) {
        segs.push(toks[j + 1]!.v);
        j += 2;
      }
      const next = toks[j];
      if (next && next.t === 'p' && next.v === '(') continue; // function call
      if (scope.has(t.v) || scopes.some((s) => s.names.has(t.v))) continue;
      out.push(segs);
      i = j - 1;
    }
  };
  walk(tokens, extraScope);
  return out;
}
