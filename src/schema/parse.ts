// DDL statement parser (own implementation). Extracts tables, columns, keys, foreign keys, indexes and
// ALTER TABLE additions from tokenized statements. Anything else is counted by kind, never dropped silently.
// Defaults, CHECK expressions, comments and string literals are never captured (no file contents in the IR).
// Pure and worker-safe.
import type { Report } from '../m7a/ir.ts';
import { lex, type Tok } from './lex.ts';

export interface Ref {
  schema: string;
  name: string;
}
export interface ColumnDef {
  name: string;
  type: string;
  pk: boolean;
  nn: boolean;
  uq: boolean;
  fk: boolean;
}
export interface FkDef {
  name?: string;
  cols: string[];
  ref: Ref;
  refCols: string[];
  onDelete?: string;
  onUpdate?: string;
  inline: boolean;
  line: number;
}
export interface IndexDef {
  name?: string;
  cols: string[];
  unique: boolean;
}
export interface TableDef {
  schema: string;
  name: string;
  line: number;
  file: string;
  cols: ColumnDef[];
  pk: string[];
  uniques: string[][];
  indexes: IndexDef[];
  fks: FkDef[];
  inherits: { ref: Ref; kind: 'inherits' | 'partition-of' }[];
  ctas: boolean;
  like: boolean;
  /** Column or constraint definitions read but not understood (reported as an unresolved item). */
  unparsed: number;
}
export type AlterOp =
  | { op: 'fk'; table: Ref; fk: FkDef; file: string }
  | { op: 'pk'; table: Ref; cols: string[]; file: string }
  | { op: 'unique'; table: Ref; cols: string[]; file: string }
  | { op: 'column'; table: Ref; col: ColumnDef; fk?: FkDef; file: string }
  | { op: 'index'; table: Ref; index: IndexDef; file: string };
export interface IndexStmt {
  table: Ref;
  index: IndexDef;
  file: string;
}
export interface Parsed {
  tables: TableDef[];
  alters: AlterOp[];
  indexes: IndexStmt[];
  statements: number;
}

const COLS = new WeakMap<TableDef, Set<string>>();

interface S {
  toks: Tok[];
  p: number;
}

const w = (t: Tok | undefined, ...words: string[]): boolean =>
  t !== undefined && t.t === 'w' && words.includes(t.lc);
const isIdent = (t: Tok | undefined): boolean => t !== undefined && (t.t === 'w' || t.t === 'q');
const isP = (t: Tok | undefined, c: string): boolean => t !== undefined && t.t === 'p' && t.v === c;

/** Qualified name `a.b.c`: returns the parts (original spelling, unquoted). */
function qname(s: S): string[] {
  const parts: string[] = [];
  if (!isIdent(s.toks[s.p])) return parts;
  parts.push(s.toks[s.p++]!.v);
  while (isP(s.toks[s.p], '.') && isIdent(s.toks[s.p + 1])) {
    parts.push(s.toks[s.p + 1]!.v);
    s.p += 2;
  }
  return parts;
}

function toRef(parts: string[]): Ref {
  const name = parts[parts.length - 1] ?? '';
  const schema = parts.length >= 2 ? parts[parts.length - 2]! : '';
  return { schema, name };
}

/** Matching paren group starting at s.p (which must be "("). Returns the inner range, or undefined if unbalanced. */
function group(s: S): [number, number] | undefined {
  if (!isP(s.toks[s.p], '(')) return undefined;
  let depth = 0;
  const a = s.p + 1;
  for (let i = s.p; i < s.toks.length; i++) {
    const t = s.toks[i]!;
    if (t.t !== 'p') continue;
    if (t.v === '(') depth++;
    else if (t.v === ')' && --depth === 0) {
      s.p = i + 1;
      return [a, i];
    }
  }
  s.p = s.toks.length;
  return undefined;
}

function splitComma(toks: Tok[], a: number, b: number): [number, number][] {
  const out: [number, number][] = [];
  let depth = 0;
  let start = a;
  for (let i = a; i < b; i++) {
    const t = toks[i]!;
    if (t.t !== 'p') continue;
    if (t.v === '(') depth++;
    else if (t.v === ')') depth--;
    else if (t.v === ',' && depth === 0) {
      out.push([start, i]);
      start = i + 1;
    }
  }
  if (start < b || out.length) out.push([start, b]);
  return out;
}

/** Column names in a key/index column list; expression items become "(expression)". */
function identList(toks: Tok[], a: number, b: number): string[] {
  const out: string[] = [];
  for (const [x, y] of splitComma(toks, a, b)) {
    if (x >= y) continue;
    const t = toks[x]!;
    const nx = toks[x + 1];
    if (isIdent(t) && (nx === undefined || x + 1 >= y || !isP(nx, '('))) {
      // qualified (a.b) takes the last part
      let k = x;
      while (isP(toks[k + 1], '.') && isIdent(toks[k + 2]) && k + 2 < y) k += 2;
      out.push(toks[k]!.v);
    } else out.push('(expression)');
  }
  return out;
}

const NUMERIC = new Set([
  'int',
  'integer',
  'bigint',
  'smallint',
  'tinyint',
  'mediumint',
  'decimal',
  'numeric',
  'float',
  'double',
  'real',
  'dec',
]);
const INTERVAL_WORDS = new Set(['year', 'month', 'day', 'hour', 'minute', 'second', 'to']);
/** Words that follow a column type, never an index column list. */
const KEY_COLUMN_MODIFIERS = [
  'not',
  'null',
  'default',
  'primary',
  'references',
  'unique',
  'check',
  'collate',
  'generated',
];
const COLUMN_STOP = new Set([
  'constraint',
  'not',
  'null',
  'default',
  'primary',
  'references',
  'unique',
  'check',
  'collate',
  'generated',
  'auto_increment',
  'autoincrement',
  'identity',
  'comment',
  'on',
  'as',
  'key',
  'charset',
  'character',
  'virtual',
  'stored',
  'encode',
  'sparse',
  'rowguidcol',
  'filestream',
  'masked',
  'with',
  'inline',
]);

interface TypeRead {
  type: string;
  end: number;
}

/** Normalized type text: lowercase words, parenthesized lists without spaces, string literals elided. */
function readType(toks: Tok[], p: number, end: number): TypeRead {
  const first = toks[p];
  if (!first || p >= end) return { type: '', end: p };
  let q = p;
  const words: string[] = [];
  const addWord = (t: Tok) => {
    words.push(t.t === 'w' ? t.lc : t.v.toLowerCase());
    q++;
  };
  if (first.t !== 'w' && first.t !== 'q') return { type: '', end: p };
  addWord(first);
  // schema-qualified user types
  while (isP(toks[q], '.') && isIdent(toks[q + 1]) && q + 1 < end) {
    words[words.length - 1] += `.${toks[q + 1]!.t === 'w' ? toks[q + 1]!.lc : toks[q + 1]!.v.toLowerCase()}`;
    q += 2;
  }
  const base = words[0]!;
  let out = base;
  for (;;) {
    const t = toks[q];
    if (q >= end || !t) break;
    if (isP(t, '(')) {
      const g = group({ toks, p: q });
      if (!g) break;
      const [a, b] = g;
      const inner: string[] = [];
      let str = false;
      for (let i = a; i < b && i < end; i++) {
        const x = toks[i]!;
        if (x.t === 's') str = true;
        else inner.push(x.t === 'w' ? x.lc : x.v);
      }
      out += str ? '(…)' : `(${inner.join('')})`;
      q = b + 1;
      continue;
    }
    if (isP(t, '[')) {
      // array suffix: [] or [n]
      let k = q + 1;
      while (k < end && toks[k]!.t === 'n') k++;
      if (isP(toks[k], ']')) {
        out += '[]';
        q = k + 1;
        continue;
      }
      break;
    }
    if (t.t !== 'w') break;
    const lc = t.lc;
    if (NUMERIC.has(base) && (lc === 'unsigned' || lc === 'signed' || lc === 'zerofill')) {
      out += ` ${lc}`;
      q++;
    } else if (base === 'double' && lc === 'precision') {
      out += ' precision';
      q++;
    } else if (
      ['character', 'char', 'nchar', 'varchar', 'nvarchar', 'bit', 'binary', 'national'].includes(base) &&
      lc === 'varying'
    ) {
      out += ' varying';
      q++;
    } else if (base === 'national' && (lc === 'character' || lc === 'char')) {
      out += ` ${lc}`;
      q++;
    } else if (
      (base === 'timestamp' || base === 'time') &&
      (lc === 'with' || lc === 'without') &&
      w(toks[q + 1], 'time') &&
      w(toks[q + 2], 'zone')
    ) {
      out += ` ${lc} time zone`;
      q += 3;
    } else if (base === 'interval' && INTERVAL_WORDS.has(lc)) {
      out += ` ${lc}`;
      q++;
    } else break;
  }
  return { type: out, end: q };
}

function parseRefTail(toks: Tok[], p: number, end: number, line: number): {
  ref: Ref;
  refCols: string[];
  onDelete?: string;
  onUpdate?: string;
  p: number;
} {
  const s: S = { toks, p };
  const parts = qname(s);
  let refCols: string[] = [];
  if (isP(toks[s.p], '(')) {
    const g = group(s);
    if (g) refCols = identList(toks, g[0], g[1]);
  }
  let onDelete: string | undefined;
  let onUpdate: string | undefined;
  while (s.p < end) {
    const t = toks[s.p]!;
    if (w(t, 'on') && w(toks[s.p + 1], 'delete', 'update')) {
      const which = toks[s.p + 1]!.lc;
      let k = s.p + 2;
      const a = toks[k];
      let action = '';
      if (w(a, 'cascade', 'restrict')) {
        action = a!.lc;
        k++;
      } else if (w(a, 'no') && w(toks[k + 1], 'action')) {
        action = 'no action';
        k += 2;
      } else if (w(a, 'set') && w(toks[k + 1], 'null', 'default')) {
        action = `set ${toks[k + 1]!.lc}`;
        k += 2;
        // SET NULL (cols) — Postgres 15
        if (isP(toks[k], '(')) k = skipGroup(toks, k);
      }
      if (action === '') break; // MySQL "ON UPDATE CURRENT_TIMESTAMP" etc. is not ours
      if (which === 'delete') onDelete = action.toUpperCase();
      else onUpdate = action.toUpperCase();
      s.p = k;
    } else if (w(t, 'match') && isIdent(toks[s.p + 1])) s.p += 2;
    else if (w(t, 'deferrable', 'enforced')) s.p++;
    else if (w(t, 'not') && w(toks[s.p + 1], 'deferrable', 'enforced')) s.p += 2;
    else if (w(t, 'initially') && w(toks[s.p + 1], 'deferred', 'immediate')) s.p += 2;
    else if (w(t, 'enable', 'disable', 'novalidate', 'validate', 'rely', 'norely')) s.p++;
    else break;
  }
  void line;
  return { ref: toRef(parts), refCols, onDelete, onUpdate, p: s.p };
}

function skipGroup(toks: Tok[], p: number): number {
  const s: S = { toks, p };
  group(s);
  return s.p;
}

function emptyTable(parts: string[], line: number, file: string): TableDef {
  const r = toRef(parts);
  return {
    schema: r.schema,
    name: r.name,
    line,
    file,
    cols: [],
    pk: [],
    uniques: [],
    indexes: [],
    fks: [],
    inherits: [],
    ctas: false,
    like: false,
    unparsed: 0,
  };
}

/** One column definition (range [a,b)); returns the column and an optional inline foreign key. */
function parseColumn(toks: Tok[], a: number, b: number): { col: ColumnDef; fk?: FkDef } | undefined {
  const nameTok = toks[a];
  if (!isIdent(nameTok) || a >= b) return undefined;
  const col: ColumnDef = { name: nameTok!.v, type: '', pk: false, nn: false, uq: false, fk: false };
  let p = a + 1;
  // T-SQL / SQLite allow a missing type; a stop word means "no type"
  if (p < b && !(toks[p]!.t === 'w' && COLUMN_STOP.has(toks[p]!.lc) && toks[p]!.lc !== 'character' && toks[p]!.lc !== 'with')) {
    const ty = readType(toks, p, b);
    col.type = ty.type;
    p = ty.end;
  }
  let fk: FkDef | undefined;
  while (p < b) {
    const t = toks[p]!;
    if (t.t === 'p' && t.v === '(') {
      p = skipGroup(toks, p);
      continue;
    }
    if (t.t !== 'w') {
      p++;
      continue;
    }
    switch (t.lc) {
      case 'constraint':
        p += 2; // CONSTRAINT <name>
        break;
      case 'not':
        if (w(toks[p + 1], 'null')) {
          col.nn = true;
          p += 2;
        } else p++;
        break;
      case 'primary':
        if (w(toks[p + 1], 'key')) {
          col.pk = true;
          col.nn = true;
          p += 2;
        } else p++;
        break;
      case 'unique':
        col.uq = true;
        p++;
        break;
      case 'references': {
        const r = parseRefTail(toks, p + 1, b, t.line);
        fk = {
          cols: [col.name],
          ref: r.ref,
          refCols: r.refCols,
          onDelete: r.onDelete,
          onUpdate: r.onUpdate,
          inline: true,
          line: t.line,
        };
        col.fk = true;
        p = r.p;
        break;
      }
      case 'default': {
        // the first token is the value (it may be NULL); skip until the next constraint keyword at depth 0
        p++;
        if (p < b) p = toks[p]!.t === 'p' && toks[p]!.v === '(' ? skipGroup(toks, p) : p + 1;
        while (p < b) {
          const x = toks[p]!;
          if (x.t === 'p' && x.v === '(') p = skipGroup(toks, p);
          else if (x.t === 'w' && ['not', 'null', 'primary', 'references', 'unique', 'check', 'constraint', 'collate', 'generated', 'auto_increment', 'comment', 'on'].includes(x.lc)) break;
          else p++;
        }
        break;
      }
      default:
        p++;
    }
  }
  return { col, fk };
}

/** Table-level item or column inside CREATE TABLE ( ... ). */
function parseItem(toks: Tok[], a: number, b: number, t: TableDef): boolean {
  if (a >= b) return true;
  let p = a;
  let cname: string | undefined;
  if (w(toks[p], 'constraint') && p + 1 < b) {
    cname = toks[p + 1]!.v;
    p += 2;
  }
  const f = toks[p];
  if (!f) return true;
  const findGroup = (from: number): [number, number] | undefined => {
    let q = from;
    while (q < b && !isP(toks[q], '(')) q++;
    if (q >= b) return undefined;
    const s: S = { toks, p: q };
    const g = group(s);
    return g && g[1] < b ? g : undefined;
  };
  if (w(f, 'primary') && w(toks[p + 1], 'key')) {
    const g = findGroup(p + 2);
    if (g) t.pk = identList(toks, g[0], g[1]);
    return true;
  }
  if (w(f, 'foreign') && w(toks[p + 1], 'key')) {
    const g = findGroup(p + 2);
    if (!g) return false;
    let q = g[1] + 1;
    while (q < b && !w(toks[q], 'references')) q++;
    if (q >= b) return false;
    const r = parseRefTail(toks, q + 1, b, f.line);
    // MySQL: FOREIGN KEY name (cols): name sits between KEY and "("
    let nm = cname;
    if (nm === undefined && isIdent(toks[p + 2]) && p + 2 < g[0] - 1) nm = toks[p + 2]!.v;
    t.fks.push({
      name: nm,
      cols: identList(toks, g[0], g[1]),
      ref: r.ref,
      refCols: r.refCols,
      onDelete: r.onDelete,
      onUpdate: r.onUpdate,
      inline: false,
      line: f.line,
    });
    return true;
  }
  if (w(f, 'unique')) {
    const g = findGroup(p + 1);
    if (g) t.uniques.push(identList(toks, g[0], g[1]));
    return true;
  }
  if (w(f, 'check', 'exclude', 'period')) return true;
  if (w(f, 'key', 'index', 'fulltext', 'spatial')) {
    // MySQL: {INDEX|KEY} [name] [USING type] (cols) [...], FULLTEXT|SPATIAL [INDEX|KEY] [name] (cols).
    // A column may also be called key, index, fulltext or spatial: the index shape must match completely
    // and must not look like a column (type precision, column modifiers), else it falls through to a column.
    let q = p + 1;
    if (w(f, 'fulltext', 'spatial') && w(toks[q], 'key', 'index')) q++;
    let nmTok: Tok | undefined;
    if (isIdent(toks[q]) && !w(toks[q], 'using')) nmTok = toks[q++];
    if (w(toks[q], 'using') && isIdent(toks[q + 1])) q += 2;
    if (isP(toks[q], '(')) {
      const s2: S = { toks, p: q };
      const g = group(s2);
      if (g && g[1] < b) {
        let numeric = true;
        for (let i = g[0]; i < g[1]; i++) if (toks[i]!.t !== 'n' && !isP(toks[i], ',')) numeric = false;
        // `key varchar(64) NOT NULL`, `fulltext numeric(10,2)`: a type with precision, not an index
        const modifier = w(toks[g[1] + 1], ...KEY_COLUMN_MODIFIERS);
        if (!(g[0] < g[1] && numeric) && !modifier) {
          t.indexes.push({
            name: nmTok ? nmTok.v : undefined,
            cols: identList(toks, g[0], g[1]),
            unique: false,
          });
          return true;
        }
      }
    }
  }
  if (w(f, 'like')) {
    t.like = true;
    return true;
  }
  const c = parseColumn(toks, p, b);
  if (!c) return false;
  let names = COLS.get(t);
  if (!names) COLS.set(t, (names = new Set()));
  const lc = c.col.name.toLowerCase();
  if (names.has(lc)) return true; // duplicate column: first wins
  names.add(lc);
  t.cols.push(c.col);
  if (c.fk) t.fks.push(c.fk);
  return true;
}

const SKIP_MODS = new Set([
  'or',
  'replace',
  'global',
  'local',
  'temp',
  'temporary',
  'unlogged',
  'volatile',
  'external',
  'materialized',
  'unique',
  'clustered',
  'nonclustered',
  'fulltext',
  'spatial',
  'columnstore',
  'virtual',
  'alter',
  'recursive',
]);

export function parseSql(text: string, file: string, report: Report): Parsed {
  const out: Parsed = { tables: [], alters: [], indexes: [], statements: 0 };
  const { statements } = lex(text);
  for (const toks of statements) {
    out.statements++;
    const first = toks[0]!;
    if (first.t !== 'w') {
      report.unsupported('(unrecognized)');
      continue;
    }
    switch (first.lc) {
      case 'create':
        createStmt(toks, file, out, report);
        break;
      case 'alter':
        alterStmt(toks, file, out, report);
        break;
      case 'drop':
      case 'comment':
      case 'grant':
      case 'revoke':
      case 'insert':
      case 'update':
      case 'delete':
      case 'truncate':
      case 'rename':
      case 'set':
      case 'use':
      case 'select':
      case 'begin':
      case 'commit':
      case 'rollback':
      case 'declare':
      case 'exec':
      case 'execute':
      case 'call':
      case 'lock':
      case 'unlock':
      case 'copy':
      case 'analyze':
      case 'vacuum':
      case 'reindex':
      case 'pragma':
      case 'attach':
      case 'detach':
      case 'start':
      case 'savepoint':
      case 'prepare':
      case 'show':
      case 'explain':
      case 'with':
      case 'merge':
      case 'replace':
      case 'load':
      case 'if':
      case 'end':
      case 'refresh':
      case 'cluster':
      case 'do': {
        const second = toks[1];
        report.unsupported(
          first.lc === 'drop' && second && second.t === 'w' ? `DROP ${second.lc.toUpperCase()}` : first.lc.toUpperCase(),
        );
        break;
      }
      default:
        report.unsupported('(unrecognized)');
    }
  }
  return out;
}

function createStmt(toks: Tok[], file: string, out: Parsed, report: Report): void {
  let p = 1;
  const mods: string[] = [];
  while (p < toks.length && toks[p]!.t === 'w' && SKIP_MODS.has(toks[p]!.lc)) mods.push(toks[p++]!.lc);
  // MySQL: CREATE ALGORITHM=... DEFINER=... VIEW
  while (p < toks.length && isIdent(toks[p]) && isP(toks[p + 1], '=') && p < 12) p += 3;
  const obj = toks[p];
  if (!obj || obj.t !== 'w') {
    report.unsupported('CREATE (unrecognized)');
    return;
  }
  const o = obj.lc;
  const s: S = { toks, p: p + 1 };
  if (o === 'table') {
    const temp = mods.some((m) => ['temp', 'temporary', 'global', 'local', 'volatile'].includes(m));
    const kind = temp
      ? 'CREATE TEMPORARY TABLE'
      : mods.includes('external')
        ? 'CREATE EXTERNAL TABLE'
        : mods.includes('virtual')
          ? 'CREATE VIRTUAL TABLE'
          : '';
    if (kind) {
      report.unsupported(kind);
      return;
    }
    createTable(s, file, out, report);
  } else if (o === 'index') indexStmt(s, mods, file, out, report);
  else if (o === 'foreign' && w(toks[p + 1], 'table')) report.unsupported('CREATE FOREIGN TABLE');
  else if (mods.includes('unique') || mods.includes('clustered') || mods.includes('nonclustered') || mods.includes('fulltext') || mods.includes('spatial') || mods.includes('columnstore')) {
    // CREATE UNIQUE CLUSTERED INDEX etc. where the INDEX word follows other modifiers
    if (o === 'index') indexStmt(s, mods, file, out, report);
    else report.unsupported(`CREATE ${o.toUpperCase()}`);
  } else report.unsupported(`CREATE ${mods.includes('materialized') ? 'MATERIALIZED ' : ''}${o.toUpperCase()}`);
}

function createTable(s: S, file: string, out: Parsed, report: Report): void {
  const { toks } = s;
  const startLine = toks[0]!.line;
  if (w(toks[s.p], 'if') && w(toks[s.p + 1], 'not') && w(toks[s.p + 2], 'exists')) s.p += 3;
  const parts = qname(s);
  if (parts.length === 0) {
    report.parseError(file, 'SQL_NO_TABLE_NAME', startLine);
    return;
  }
  if (parts[parts.length - 1]!.startsWith('#')) {
    report.unsupported('CREATE TEMPORARY TABLE');
    return;
  }
  const t = emptyTable(parts, startLine, file);
  if (isP(toks[s.p], '(')) {
    const g = group(s);
    if (!g) {
      report.parseError(file, 'SQL_UNBALANCED_PARENS', startLine);
      return;
    }
    let depth = 0;
    for (let i = s.p; i < toks.length; i++) {
      const x = toks[i]!;
      if (x.t !== 'p') continue;
      if (x.v === '(') depth++;
      else if (x.v === ')' && --depth < 0) {
        report.parseError(file, 'SQL_UNBALANCED_PARENS', x.line);
        return;
      }
    }
    let bad = 0;
    for (const [a, b] of splitComma(toks, g[0], g[1])) if (!parseItem(toks, a, b, t)) bad++;
    t.unparsed = bad;
    if (bad) report.parseError(file, 'SQL_BAD_COLUMN_DEFINITION', startLine);
  } else if (w(toks[s.p], 'as')) t.ctas = true;
  else if (w(toks[s.p], 'like')) t.like = true;
  else if (w(toks[s.p], 'partition') && w(toks[s.p + 1], 'of')) {
    s.p += 2;
    const pr = qname(s);
    if (pr.length) t.inherits.push({ ref: toRef(pr), kind: 'partition-of' });
  } else if (w(toks[s.p], 'of')) {
    report.unsupported('CREATE TABLE OF type');
  } else if (s.p < toks.length) {
    report.parseError(file, 'SQL_UNEXPECTED_TOKEN', toks[s.p]!.line);
    return;
  }
  // INHERITS (a, b)
  for (let i = s.p; i < toks.length; i++) {
    if (w(toks[i], 'inherits') && isP(toks[i + 1], '(')) {
      const ss: S = { toks, p: i + 1 };
      const g = group(ss);
      if (g)
        for (const [a, b] of splitComma(toks, g[0], g[1])) {
          const q: S = { toks, p: a };
          const parts2 = qname(q);
          if (parts2.length && q.p <= b) t.inherits.push({ ref: toRef(parts2), kind: 'inherits' });
        }
      break;
    }
  }
  out.tables.push(t);
}

function indexStmt(s: S, mods: string[], file: string, out: Parsed, report: Report): void {
  const { toks } = s;
  const line = toks[0]!.line;
  let p = s.p;
  let idxName: string | undefined;
  // optional CONCURRENTLY / IF NOT EXISTS, then the name, then ON
  const limit = Math.min(toks.length, p + 12);
  let onAt = -1;
  for (let i = p; i < limit; i++)
    if (w(toks[i], 'on')) {
      onAt = i;
      break;
    }
  if (onAt < 0) {
    report.parseError(file, 'SQL_INDEX_WITHOUT_ON', line);
    return;
  }
  for (let i = p; i < onAt; i++) {
    const t = toks[i]!;
    if (w(t, 'concurrently', 'if', 'not', 'exists', 'using')) continue;
    if (isIdent(t) && (i === p || isP(toks[i - 1], '.') || w(toks[i - 1], 'concurrently', 'exists'))) idxName = t.v;
  }
  p = onAt + 1;
  if (w(toks[p], 'only')) p++;
  const ss: S = { toks, p };
  const parts = qname(ss);
  if (!parts.length) {
    report.parseError(file, 'SQL_INDEX_WITHOUT_TABLE', line);
    return;
  }
  while (ss.p < toks.length && !isP(toks[ss.p], '(')) ss.p++;
  const g = group(ss);
  if (!g) {
    report.parseError(file, 'SQL_UNBALANCED_PARENS', line);
    return;
  }
  out.indexes.push({
    table: toRef(parts),
    file,
    index: { name: idxName, cols: identList(toks, g[0], g[1]), unique: mods.includes('unique') },
  });
}

function alterStmt(toks: Tok[], file: string, out: Parsed, report: Report): void {
  if (!w(toks[1], 'table')) {
    report.unsupported(`ALTER ${toks[1] && toks[1].t === 'w' ? toks[1].lc.toUpperCase() : '(unrecognized)'}`);
    return;
  }
  const s: S = { toks, p: 2 };
  if (w(toks[s.p], 'if') && w(toks[s.p + 1], 'exists')) s.p += 2;
  if (w(toks[s.p], 'only')) s.p++;
  const parts = qname(s);
  if (!parts.length) {
    report.parseError(file, 'SQL_NO_TABLE_NAME', toks[0]!.line);
    return;
  }
  const table = toRef(parts);
  if (w(toks[s.p], 'with') && w(toks[s.p + 1], 'check', 'nocheck')) s.p += 2;
  for (const [a, b] of splitComma(toks, s.p, toks.length)) {
    if (a >= b) continue;
    const f = toks[a]!;
    if (!w(f, 'add')) {
      report.unsupported(`ALTER TABLE ${f.t === 'w' ? f.lc.toUpperCase() : '(unrecognized)'}`);
      continue;
    }
    let p = a + 1;
    let cname: string | undefined;
    if (w(toks[p], 'constraint') && p + 1 < b) {
      cname = toks[p + 1]!.v;
      p += 2;
    }
    const k = toks[p];
    if (!k) continue;
    const grp = (from: number): [number, number] | undefined => {
      let q = from;
      while (q < b && !isP(toks[q], '(')) q++;
      if (q >= b) return undefined;
      const g = group({ toks, p: q });
      return g && g[1] < b ? g : undefined;
    };
    if (w(k, 'foreign') && w(toks[p + 1], 'key')) {
      const g = grp(p + 2);
      let q = g ? g[1] + 1 : b;
      while (q < b && !w(toks[q], 'references')) q++;
      if (!g || q >= b) {
        report.parseError(file, 'SQL_BAD_FOREIGN_KEY', k.line);
        continue;
      }
      const r = parseRefTail(toks, q + 1, b, k.line);
      out.alters.push({
        op: 'fk',
        table,
        file,
        fk: {
          name: cname,
          cols: identList(toks, g[0], g[1]),
          ref: r.ref,
          refCols: r.refCols,
          onDelete: r.onDelete,
          onUpdate: r.onUpdate,
          inline: false,
          line: k.line,
        },
      });
    } else if (w(k, 'primary') && w(toks[p + 1], 'key')) {
      const g = grp(p + 2);
      if (g) out.alters.push({ op: 'pk', table, cols: identList(toks, g[0], g[1]), file });
    } else if (w(k, 'unique')) {
      const g = grp(p + 1);
      if (g) out.alters.push({ op: 'unique', table, cols: identList(toks, g[0], g[1]), file });
    } else if (w(k, 'check', 'exclude', 'period')) report.unsupported(`ALTER TABLE ADD ${k.lc.toUpperCase()}`);
    else if (w(k, 'key', 'index', 'fulltext', 'spatial')) {
      const g = grp(p + 1);
      if (g) {
        let nm = toks[p + 1];
        if (w(nm, 'key', 'index')) nm = toks[p + 2];
        out.alters.push({
          op: 'index',
          table,
          file,
          index: { name: isIdent(nm) ? nm!.v : undefined, cols: identList(toks, g[0], g[1]), unique: false },
        });
      }
    } else {
      let q = p;
      if (w(k, 'column')) q++;
      if (w(toks[q], 'if') && w(toks[q + 1], 'not') && w(toks[q + 2], 'exists')) q += 3;
      const c = parseColumn(toks, q, b);
      if (c) out.alters.push({ op: 'column', table, col: c.col, fk: c.fk, file });
      else report.parseError(file, 'SQL_BAD_ALTER', k.line);
    }
  }
}
