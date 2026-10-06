// Import extraction from tree-sitter syntax trees (TS/JS, Python, Java). Runs inside parse workers.
// No recursion over syntax depth (descendantsOfType plus bounded parent climbs), no enums or parameter
// properties (workers run under Node type stripping in tests). Specifiers are returned as written; the
// analyzer sanitizes them before they reach any id or label.
import type { Node, Parser } from '@vscode/tree-sitter-wasm';
import type { Grammar } from './langs.ts';
import {
  MAX_IMPORTS_PER_FILE,
  MAX_SPEC_CHARS,
  MAX_USED_NAMES,
  PER_FILE_PARSE_MS,
  type FileParse,
  type RawImport,
  type SymbolMode,
} from './types.ts';
import { extractSymbols } from './symbols.ts';

const SNIFF = 8192;
const MAX_NAMES = 500;
const MAX_NAME_CHARS = 200;
const CLIMB = 16;

function countLines(bytes: Uint8Array): number {
  if (bytes.length === 0) return 0;
  let n = 0;
  for (let i = 0; i < bytes.length; i++) if (bytes[i] === 10) n++;
  return bytes[bytes.length - 1] === 10 ? n : n + 1;
}

class Collector {
  readonly list: RawImport[] = [];
  truncated = false;
  add(i: RawImport): void {
    if (this.list.length >= MAX_IMPORTS_PER_FILE) this.truncated = true;
    else this.list.push(i);
  }
}

const line = (n: Node): number => n.startPosition.row + 1;
const compact = (s: string): string => s.replace(/\s+/g, '');
const hasToken = (n: Node, type: string): boolean => n.children.some((c) => c?.type === type);

function span(n: Node): number {
  return n.endIndex - n.startIndex;
}

interface Literal {
  spec: string | null;
  tooLong: boolean;
}
const NOT_LITERAL: Literal = { spec: null, tooLong: false };

/** A JS/TS string or substitution-free template literal. */
function jsLiteral(n: Node | null): Literal {
  if (!n || (n.type !== 'string' && n.type !== 'template_string')) return NOT_LITERAL;
  if (span(n) > MAX_SPEC_CHARS + 2) return { spec: null, tooLong: true };
  if (
    n.type === 'template_string' &&
    n.namedChildren.some((c) => c?.type === 'template_substitution')
  )
    return NOT_LITERAL;
  return { spec: n.text.slice(1, -1), tooLong: false };
}

/** Python string literal (no interpolation, no concatenation). */
function pyLiteral(n: Node | null): Literal {
  if (!n || n.type !== 'string') return NOT_LITERAL;
  if (span(n) > MAX_SPEC_CHARS + 8) return { spec: null, tooLong: true };
  if (n.namedChildren.some((c) => c?.type === 'interpolation')) return NOT_LITERAL;
  const m = /^[rRuUbB]*('''|"""|'|")([\s\S]*)\1$/.exec(n.text);
  return m ? { spec: m[2]!, tooLong: false } : NOT_LITERAL;
}

const TYPE_POSITION = new Set([
  'type_annotation',
  'type_query',
  'type_alias_declaration',
  'interface_declaration',
  'type_arguments',
  'type_parameters',
  'extends_type_clause',
]);
const SCOPE_BREAK = new Set([
  'statement_block',
  'program',
  'arrow_function',
  'function_expression',
  'function_declaration',
  'method_definition',
  'class_body',
]);

/** `typeof import('x')` and `x: import('x').T` are type-only references. */
function inTypePosition(n: Node): boolean {
  let cur = n.parent;
  for (let i = 0; i < CLIMB && cur; i++, cur = cur.parent) {
    if (TYPE_POSITION.has(cur.type)) return true;
    if (SCOPE_BREAK.has(cur.type)) return false;
  }
  return false;
}

function jsImports(root: Node, isTs: boolean, out: Collector): void {
  const nodes = root.descendantsOfType(['import_statement', 'export_statement', 'call_expression']);
  for (const n of nodes) {
    if (!n) continue;
    if (n.type === 'call_expression') {
      const fn = n.childForFieldName('function');
      if (!fn) continue;
      let kind: 'dynamic' | 'require';
      if (fn.type === 'import') kind = 'dynamic';
      else if (fn.type === 'identifier' && span(fn) === 7 && fn.text === 'require')
        kind = 'require';
      else continue;
      const first = n.childForFieldName('arguments')?.namedChild(0) ?? null;
      const lit = jsLiteral(first);
      out.add({
        spec: lit.spec,
        kind,
        typeOnly: isTs && kind === 'dynamic' && inTypePosition(n),
        line: line(n),
        ...(lit.tooLong ? { tooLong: true } : {}),
      });
      continue;
    }
    if (n.type === 'export_statement') {
      const src = n.childForFieldName('source');
      if (!src) continue;
      const lit = jsLiteral(src);
      out.add({
        spec: lit.spec,
        kind: 'reexport',
        typeOnly: hasToken(n, 'type'),
        line: line(n),
        ...(lit.tooLong ? { tooLong: true } : {}),
      });
      continue;
    }
    // import_statement
    let src = n.childForFieldName('source');
    if (!src) {
      const rc = n.namedChildren.find((c) => c?.type === 'import_require_clause');
      src = rc?.childForFieldName('source') ?? null;
    }
    if (!src) continue; // `import A = B.C` aliases carry no module specifier
    const lit = jsLiteral(src);
    let typeOnly = false;
    for (const c of n.children) {
      if (!c) continue;
      if (c.type === 'type') {
        typeOnly = true;
        break;
      }
      if (c.type === 'import_clause') break;
    }
    if (!typeOnly) {
      const clause = n.namedChildren.find((c) => c?.type === 'import_clause');
      const parts = clause?.namedChildren ?? [];
      const named = parts.length === 1 && parts[0]!.type === 'named_imports' ? parts[0]! : null;
      const specs = named ? named.namedChildren.filter((c): c is Node => !!c) : [];
      if (specs.length > 0 && specs.every((s) => hasToken(s, 'type'))) typeOnly = true;
    }
    out.add({
      spec: lit.spec,
      kind: src.parent?.type === 'import_require_clause' ? 'require' : 'static',
      typeOnly,
      line: line(n),
      ...(lit.tooLong ? { tooLong: true } : {}),
    });
  }
}

function isTypeChecking(n: Node): boolean {
  if (span(n) > 40) return false;
  const t = n.text;
  return t === 'TYPE_CHECKING' || t === 'typing.TYPE_CHECKING' || t === 't.TYPE_CHECKING';
}

/** Inside the body of `if TYPE_CHECKING:` (not its else branch). */
function underTypeChecking(n: Node): boolean {
  let prev: Node = n;
  let cur = n.parent;
  for (let i = 0; i < CLIMB * 2 && cur; i++, prev = cur, cur = cur.parent) {
    if (cur.type !== 'if_statement') continue;
    const cond = cur.childForFieldName('condition');
    const body = cur.childForFieldName('consequence');
    if (
      cond &&
      body &&
      isTypeChecking(cond) &&
      prev.startIndex === body.startIndex &&
      prev.endIndex === body.endIndex
    )
      return true;
  }
  return false;
}

function dotted(n: Node | null | undefined): string | null {
  if (!n) return null;
  if (n.type === 'aliased_import') return dotted(n.childForFieldName('name'));
  if (n.type !== 'dotted_name' && n.type !== 'identifier') return null;
  if (span(n) > MAX_SPEC_CHARS) return null;
  return compact(n.text);
}

function pyImports(root: Node, out: Collector): void {
  const nodes = root.descendantsOfType(['import_statement', 'import_from_statement', 'call']);
  for (const n of nodes) {
    if (!n) continue;
    if (n.type === 'call') {
      const fn = n.childForFieldName('function');
      if (!fn || span(fn) > 40) continue;
      const t = fn.text;
      if (t !== 'importlib.import_module' && t !== 'import_module' && t !== '__import__') continue;
      const lit = pyLiteral(n.childForFieldName('arguments')?.namedChild(0) ?? null);
      out.add({
        spec: lit.spec,
        kind: 'dynamic',
        typeOnly: false,
        line: line(n),
        ...(lit.tooLong ? { tooLong: true } : {}),
      });
      continue;
    }
    const typeOnly = underTypeChecking(n);
    if (n.type === 'import_statement') {
      for (const c of n.childrenForFieldName('name')) {
        const spec = dotted(c);
        if (spec === null) {
          out.add({ spec: null, kind: 'static', typeOnly, line: line(n), tooLong: true });
        } else out.add({ spec, kind: 'static', typeOnly, line: line(n) });
      }
      continue;
    }
    const mod = n.childForFieldName('module_name');
    if (!mod || span(mod) > MAX_SPEC_CHARS) {
      out.add({ spec: null, kind: 'static', typeOnly, line: line(n), tooLong: true });
      continue;
    }
    const names: string[] = [];
    for (const c of n.childrenForFieldName('name')) {
      const d = dotted(c);
      if (d !== null && d.length <= MAX_NAME_CHARS && names.length < MAX_NAMES) names.push(d);
    }
    const wildcard = n.namedChildren.some((c) => c?.type === 'wildcard_import');
    out.add({
      spec: compact(mod.text),
      kind: 'static',
      typeOnly,
      line: line(n),
      names,
      ...(wildcard ? { wildcard: true } : {}),
    });
  }
}

const JAVA_TYPE_DECLS = new Set([
  'class_declaration',
  'interface_declaration',
  'enum_declaration',
  'record_declaration',
  'annotation_type_declaration',
]);

function javaInfo(root: Node, out: Collector): Pick<FileParse, 'pkg' | 'types' | 'used'> {
  let pkg: string | undefined;
  const types: string[] = [];
  let anyWildcard = false;
  for (const n of root.namedChildren) {
    if (!n) continue;
    if (n.type === 'package_declaration') {
      const id = n.namedChildren.find(
        (c) => c?.type === 'scoped_identifier' || c?.type === 'identifier',
      );
      if (id && span(id) <= MAX_SPEC_CHARS) pkg = compact(id.text);
    } else if (n.type === 'import_declaration') {
      const id = n.namedChildren.find(
        (c) => c?.type === 'scoped_identifier' || c?.type === 'identifier',
      );
      if (!id) continue;
      if (span(id) > MAX_SPEC_CHARS) {
        out.add({ spec: null, kind: 'static', typeOnly: false, line: line(n), tooLong: true });
        continue;
      }
      const wildcard = n.namedChildren.some((c) => c?.type === 'asterisk');
      const isStatic = hasToken(n, 'static');
      if (wildcard && !isStatic) anyWildcard = true;
      out.add({
        spec: compact(id.text),
        kind: 'static',
        typeOnly: false,
        line: line(n),
        ...(wildcard ? { wildcard: true } : {}),
        ...(isStatic ? { isStatic: true } : {}),
      });
    } else if (JAVA_TYPE_DECLS.has(n.type)) {
      const name = n.childForFieldName('name');
      if (name && span(name) <= MAX_NAME_CHARS && types.length < MAX_NAMES) types.push(name.text);
    }
  }
  let used: string[] | undefined;
  if (anyWildcard) {
    const set = new Set<string>();
    for (const n of root.descendantsOfType(['type_identifier', 'identifier'])) {
      if (!n || span(n) > MAX_NAME_CHARS) continue;
      const t = n.text;
      const c = t.charCodeAt(0);
      if (c >= 65 && c <= 90) set.add(t);
      if (set.size >= MAX_USED_NAMES) break;
    }
    used = [...set].sort();
  }
  return { ...(pkg !== undefined ? { pkg } : {}), types, ...(used ? { used } : {}) };
}

/** Parse one file and extract its imports. Never throws for bad input: failures become a status. */
export function parseFile(
  parser: Parser,
  grammar: Grammar,
  bytes: Uint8Array,
  mode: SymbolMode = 'imports',
): FileParse {
  const head = bytes.subarray(0, SNIFF);
  if (head.includes(0)) return { status: 'binary', imports: [], loc: 0 };
  const loc = countLines(bytes);
  const text = new TextDecoder('utf-8').decode(bytes);
  const start = Date.now();
  let tree;
  try {
    parser.reset();
    tree = parser.parse(text, null, {
      progressCallback: () => (Date.now() - start > PER_FILE_PARSE_MS) as unknown as void,
    });
  } catch {
    return { status: 'failed', imports: [], loc };
  }
  if (!tree) {
    parser.reset();
    return { status: 'timeout', imports: [], loc };
  }
  try {
    const root = tree.rootNode;
    const out = new Collector();
    let extra: Pick<FileParse, 'pkg' | 'types' | 'used'> = {};
    if (grammar === 'python') pyImports(root, out);
    else if (grammar === 'java') extra = javaInfo(root, out);
    else jsImports(root, grammar !== 'javascript', out);
    return {
      status: root.hasError ? 'syntax-error' : 'ok',
      imports: out.list,
      loc,
      ...(out.truncated ? { importsTruncated: true } : {}),
      ...extra,
      ...(mode === 'symbols' ? { symbols: extractSymbols(root, grammar) } : {}),
    };
  } catch {
    return { status: 'failed', imports: [], loc };
  } finally {
    tree.delete();
  }
}
