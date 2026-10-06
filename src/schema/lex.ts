// SQL tokenizer for DDL (PostgreSQL, MySQL/MariaDB, SQLite, SQL Server). Own implementation, no SQL parser
// dependency. Comments are dropped, string contents are kept only as token values (never emitted by callers),
// statements are split at terminators (`;`, a MySQL DELIMITER, or a T-SQL `GO` line).
// Pure and worker-safe.

export type TokType = 'w' | 'q' | 's' | 'n' | 'p';
export interface Tok {
  t: TokType;
  /** Word: original text; quoted identifier: unquoted text; string: contents; punct: the character. */
  v: string;
  /** Lowercased word (words only; '' otherwise). */
  lc: string;
  line: number;
}

/** A statement terminator. */
export const TERM = ';';

function isWordStart(c: number): boolean {
  return (
    (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c >= 0x80 || c === 35 || c === 64
  );
}
function isWordPart(c: number): boolean {
  return isWordStart(c) || (c >= 48 && c <= 57) || c === 36;
}
const isDigit = (c: number) => c >= 48 && c <= 57;
const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12 || c === 11;

export interface LexResult {
  statements: Tok[][];
}

/** Heuristic for backslash escapes inside strings (MySQL) without knowing the dialect up front. */
function looksMysql(text: string): boolean {
  return text.includes('`') || /\bENGINE\s*=/i.test(text) || /\bAUTO_INCREMENT\b/i.test(text);
}

export function lex(text: string): LexResult {
  const mysql = looksMysql(text);
  const n = text.length;
  const statements: Tok[][] = [];
  let cur: Tok[] = [];
  let i = 0;
  let line = 1;
  let delim = ';';
  let atLineStart = true;

  const endStatement = () => {
    if (cur.length) statements.push(cur);
    cur = [];
  };
  const push = (t: TokType, v: string, lc = '') => {
    cur.push({ t, v, lc, line });
  };

  while (i < n) {
    const c = text.charCodeAt(i);
    if (c === 10) {
      line++;
      i++;
      atLineStart = true;
      continue;
    }
    if (isSpace(c)) {
      i++;
      continue;
    }
    // line-start commands: DELIMITER x (MySQL client) and GO (T-SQL batch separator)
    if (atLineStart && isWordStart(c)) {
      let j = i;
      while (j < n && isWordPart(text.charCodeAt(j))) j++;
      const w = text.slice(i, j).toLowerCase();
      if (w === 'delimiter') {
        let e = text.indexOf('\n', j);
        if (e < 0) e = n;
        const d = text.slice(j, e).trim();
        if (d.length > 0 && d.length <= 16 && !/\s/.test(d)) {
          endStatement();
          delim = d;
          i = e;
          continue;
        }
      } else if (w === 'go') {
        let e = j;
        while (e < n && text.charCodeAt(e) !== 10 && (isSpace(text.charCodeAt(e)) || isDigit(text.charCodeAt(e)))) e++;
        if (e >= n || text.charCodeAt(e) === 10 || text.startsWith('--', e)) {
          endStatement();
          i = e;
          continue;
        }
      }
    }
    atLineStart = false;

    // statement delimiter
    if (text.startsWith(delim, i)) {
      endStatement();
      i += delim.length;
      continue;
    }
    // comments
    if (c === 45 && text.charCodeAt(i + 1) === 45) {
      const e = text.indexOf('\n', i);
      i = e < 0 ? n : e;
      continue;
    }
    if (c === 35) {
      const nx = i + 1 < n ? text.charCodeAt(i + 1) : 10;
      if (isSpace(nx) || nx === 35 || nx === 33 || nx === 45 || nx === 61 || i + 1 >= n) {
        const e = text.indexOf('\n', i);
        i = e < 0 ? n : e;
        continue;
      }
    }
    if (c === 47 && text.charCodeAt(i + 1) === 42) {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        const d = text.charCodeAt(i);
        if (d === 10) line++;
        if (d === 47 && text.charCodeAt(i + 1) === 42) {
          depth++;
          i += 2;
        } else if (d === 42 && text.charCodeAt(i + 1) === 47) {
          depth--;
          i += 2;
        } else i++;
      }
      continue;
    }
    // quoted identifiers
    if (c === 34 || c === 96) {
      const q = c;
      let j = i + 1;
      let v = '';
      const startLine = line;
      for (;;) {
        if (j >= n) break;
        const d = text.charCodeAt(j);
        if (d === q) {
          if (text.charCodeAt(j + 1) === q) {
            v += String.fromCharCode(q);
            j += 2;
            continue;
          }
          j++;
          break;
        }
        if (d === 10) line++;
        v += text[j];
        j++;
      }
      cur.push({ t: 'q', v, lc: '', line: startLine });
      i = j;
      continue;
    }
    if (c === 91) {
      // [ident] (T-SQL) unless it is an array suffix such as integer[] or int[3]
      const m = /^\[(\d*)\]/.exec(text.slice(i, i + 12));
      if (m) {
        push('p', '[');
        i++;
        continue;
      }
      let j = i + 1;
      let v = '';
      for (;;) {
        if (j >= n || text.charCodeAt(j) === 10) break;
        const d = text.charCodeAt(j);
        if (d === 93) {
          if (text.charCodeAt(j + 1) === 93) {
            v += ']';
            j += 2;
            continue;
          }
          break;
        }
        v += text[j];
        j++;
      }
      if (j < n && text.charCodeAt(j) === 93) {
        cur.push({ t: 'q', v, lc: '', line });
        i = j + 1;
      } else {
        push('p', '[');
        i++;
      }
      continue;
    }
    // strings (with N/E/X/B prefix handled in the word branch)
    if (c === 39) {
      i = readString(i, false);
      continue;
    }
    // dollar quoting $tag$ ... $tag$
    if (c === 36) {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i, i + 80));
      if (m) {
        const tag = m[0];
        const bodyStart = i + tag.length;
        const e = text.indexOf(tag, bodyStart);
        const stop = e < 0 ? n : e;
        let nl = 0;
        for (let k = bodyStart; k < stop; k++) if (text.charCodeAt(k) === 10) nl++;
        push('s', '');
        line += nl;
        i = e < 0 ? n : e + tag.length;
        continue;
      }
    }
    if (isDigit(c) || (c === 46 && isDigit(text.charCodeAt(i + 1)))) {
      let j = i + 1;
      while (j < n) {
        const d = text.charCodeAt(j);
        if (isDigit(d) || d === 46 || ((d === 101 || d === 69) && (isDigit(text.charCodeAt(j + 1)) || text.charCodeAt(j + 1) === 45 || text.charCodeAt(j + 1) === 43))) {
          j += d === 101 || d === 69 ? 2 : 1;
        } else if (isWordPart(d)) j++;
        else break;
      }
      push('n', text.slice(i, j));
      i = j;
      continue;
    }
    if (isWordStart(c)) {
      let j = i + 1;
      while (j < n && isWordPart(text.charCodeAt(j))) j++;
      const w = text.slice(i, j);
      if (j < n && text.charCodeAt(j) === 39 && w.length === 1 && 'nNeExXbB'.includes(w)) {
        i = readString(j, w === 'e' || w === 'E');
        continue;
      }
      push('w', w, w.toLowerCase());
      i = j;
      continue;
    }
    push('p', text[i]!);
    i++;
  }
  endStatement();
  return { statements };

  function readString(start: number, backslash: boolean): number {
    const esc = backslash || mysql;
    let j = start + 1;
    const startLine = line;
    let v = '';
    for (;;) {
      if (j >= n) break;
      const d = text.charCodeAt(j);
      if (d === 39) {
        if (text.charCodeAt(j + 1) === 39) {
          v += "'";
          j += 2;
          continue;
        }
        j++;
        break;
      }
      if (esc && d === 92 && j + 1 < n) {
        if (text.charCodeAt(j + 1) === 10) line++;
        v += text[j + 1];
        j += 2;
        continue;
      }
      if (d === 10) line++;
      v += text[j];
      j++;
    }
    cur.push({ t: 's', v, lc: '', line: startLine });
    return j;
  }
}
