// Symbol extraction (M7b): declarations, members, import bindings and call sites from tree-sitter trees
// (TypeScript/TSX/JavaScript, Python, Java). Runs inside parse workers: no recursion over syntax depth (explicit
// stack), no enums or parameter properties (workers run under Node type stripping in tests), no value imports
// of errors.ts or sandbox.ts. Only names and cleaned type references leave this module: never literals,
// comments, initializer values or default values (see docs/knowledge/spec/analyze_calls.md).
import type { Node } from '@vscode/tree-sitter-wasm';
import type { Grammar } from './langs.ts';
import {
  MAX_SYM_BINDINGS,
  MAX_SYM_CALLS,
  MAX_SYM_FNS,
  MAX_SYM_MEMBERS,
  MAX_SYM_PARAMS,
  MAX_SYM_TYPES,
  PER_FILE_SYMBOLS_MS,
  type CallForm,
  type FileSymbols,
  type SymFn,
  type SymMember,
  type SymParam,
  type SymType,
  type TypeKind,
  type Visibility,
} from './types.ts';

const MAX_STEPS = 3_000_000;
const NAME_MAX = 200;
/** Per type: bases, implemented interfaces and marks kept (a hostile class can name hundreds of thousands). */
const MAX_BASES = 64;
const MAX_MARKS = 32;
const MAX_NESTED = 5_000;
const TYPE_MAX = 120;
const CHAIN_MAX = 5;
/** Sentinel for "inside a declaration that was dropped by a cap": nothing in it is recorded. */
const DROPPED = -3;
/** `fn <= PENDING`: the constructor of type `PENDING - fn`, resolved when the file is finished (real ctors may follow). */
const PENDING = -10;

interface Ctx {
  fn: number;
  ty: number;
  /** The receiver name that means `this` inside the current method (`self`, `cls`, ...). */
  self?: string;
  /** Inside an anonymous class body: member declarations are not declarations of the enclosing type. */
  anon?: boolean;
}

const BASE: Ctx = { fn: -1, ty: -1 };

const span = (n: Node): number => n.endIndex - n.startIndex;
const line = (n: Node): number => n.startPosition.row + 1;
const nameOf = (n: Node | null | undefined): string | undefined =>
  n && span(n) <= NAME_MAX ? n.text : undefined;
const IDENT_TYPES = new Set([
  'identifier',
  'type_identifier',
  'property_identifier',
  'shorthand_property_identifier',
]);
const DOTTED_TYPES = new Set([
  'member_expression',
  'attribute',
  'scoped_type_identifier',
  'nested_type_identifier',
  'scoped_identifier',
  'nested_identifier',
  'dotted_name',
]);
const NOISE_TYPES = new Set(['comment', 'optional_chain']);

/**
 * A name rebuilt from identifier tokens only (`a.b.C`): comments, whitespace and any other syntax inside the node
 * are never copied, so file text cannot reach an id or label through a name. Anything else is undefined.
 */
export function dotted(n: Node | null | undefined, depth = 0): string | undefined {
  if (!n) return undefined;
  if (IDENT_TYPES.has(n.type)) return span(n) <= NAME_MAX ? n.text : undefined;
  if (!DOTTED_TYPES.has(n.type) || depth > 8) return undefined;
  const parts: string[] = [];
  for (const c of n.namedChildren) {
    if (!c || NOISE_TYPES.has(c.type)) continue;
    const d = dotted(c, depth + 1);
    if (d === undefined) return undefined;
    parts.push(d);
  }
  const out = parts.join('.');
  return parts.length > 0 && out.length <= NAME_MAX ? out : undefined;
}

const tokens = (n: Node): Set<string> => {
  const s = new Set<string>();
  for (const c of n.children) if (c && !c.isNamed) s.add(c.type);
  return s;
};

// ---- types -------------------------------------------------------------------------------------------

const TYPE_OK = /^[A-Za-z_$][\w$]*[\w$.<>,[\]|&? ]*$/;

/** A type reference worth showing: identifiers, dots, generics, arrays, unions. Anything else is `(complex)`. */
export function cleanType(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const t = raw.replace(/\s+/g, ' ').trim();
  if (t === '') return undefined;
  if (t.length > TYPE_MAX || !TYPE_OK.test(t) || !spacingOk(t)) return '(complex)';
  return t;
}

const TYPE_KEYWORDS = new Set([
  'keyof',
  'typeof',
  'extends',
  'readonly',
  'infer',
  'new',
  'unique',
  'is',
  'asserts',
  'in',
  'out',
  'const',
  'abstract',
]);

/** Free text is not a type: two words may be separated by a space only when one of them is a type keyword. */
function spacingOk(t: string): boolean {
  const parts = t.split(' ');
  for (let i = 0; i + 1 < parts.length; i++) {
    const a = parts[i]!;
    const b = parts[i + 1]!;
    if (/[\w$]$/.test(a) && /^[\w$]/.test(b) && !TYPE_KEYWORDS.has(a) && !TYPE_KEYWORDS.has(b))
      return false;
  }
  return true;
}

/** The class a receiver of this declared type belongs to: strips generics, `| null`, `Optional[...]`; arrays have none. */
export function receiverType(type: string | undefined): string | undefined {
  if (!type || type === '(complex)') return undefined;
  let t = type.trim();
  const opt = /^(?:typing\.)?Optional\[(.+)\]$/.exec(t);
  if (opt) t = opt[1]!;
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of t) {
    if (ch === '<' || ch === '[') depth++;
    else if (ch === '>' || ch === ']') depth--;
    if (ch === '|' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  const real = parts
    .map((p) => p.trim())
    .filter((p) => p !== '' && !['null', 'undefined', 'None', 'void'].includes(p));
  if (real.length !== 1) return undefined;
  let r = real[0]!;
  if (OPAQUE.has(r)) return undefined;
  if (r.endsWith('[]') || r.endsWith(']') || /[&?]/.test(r)) {
    if (!r.includes('<') && !r.includes('[')) return undefined;
  }
  const g = r.search(/[<[]/);
  if (g >= 0) {
    if (r.endsWith('[]') && !r.endsWith('>[]')) return undefined;
    r = r.slice(0, g);
  }
  if (r.endsWith('[]')) return undefined;
  return /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(r) ? r : undefined;
}

const OPAQUE = new Set([
  'any',
  'unknown',
  'object',
  'never',
  'Object',
  'string',
  'number',
  'boolean',
  'bigint',
  'symbol',
  'int',
  'long',
  'double',
  'float',
  'char',
  'byte',
  'short',
  'str',
  'bool',
  'bytes',
  'dict',
  'list',
  'set',
  'tuple',
  'String',
]);

// ---- state ---------------------------------------------------------------------------------------------

class State {
  readonly types: SymType[] = [];
  readonly fns: SymFn[] = [];
  calls: FileSymbols['calls'] = [];
  readonly bindings: FileSymbols['bindings'] = [];
  readonly reexports: FileSymbols['reexports'] = [];
  readonly jsx: FileSymbols['jsx'] = [];
  readonly dropped = { types: 0, fns: 0, calls: 0, bindings: 0, jsx: 0, names: 0 };
  readonly localMap = new Map<number, Map<string, string | null>>();
  readonly syntheticCtor = new Map<number, number>();
  readonly marks = new Map<number, string[]>();
  pkg: string | undefined;
  defaultName: string | undefined;
  incomplete = false;
  readonly deadline: number;
  constructor() {
    this.deadline = Date.now() + PER_FILE_SYMBOLS_MS;
  }

  addType(t: Omit<SymType, 'members' | 'membersDropped' | 'bases' | 'impls' | 'marks'>): number {
    if (this.types.length >= MAX_SYM_TYPES) {
      this.dropped.types++;
      return DROPPED;
    }
    this.types.push({ ...t, bases: [], impls: [], marks: [], members: [], membersDropped: 0 });
    return this.types.length - 1;
  }

  addMember(ty: number, m: SymMember): void {
    const t = ty >= 0 ? this.types[ty] : undefined;
    if (!t) return;
    if (t.members.some((x) => x.name === m.name && x.kind === m.kind)) return;
    if (t.members.length >= MAX_SYM_MEMBERS) t.membersDropped++;
    else t.members.push(m);
  }

  addFn(f: Omit<SymFn, 'params' | 'locals' | 'nested'> & { params?: SymParam[] }): number {
    if (this.fns.length >= MAX_SYM_FNS) {
      this.dropped.fns++;
      return DROPPED;
    }
    this.fns.push({ ...f, params: f.params ?? [], locals: [], nested: [] });
    return this.fns.length - 1;
  }

  /** The context that field initializers and static blocks of `ty` run in (resolved to a constructor in `finish`). */
  ctorOf(ty: number): number {
    if (ty < 0) return ty === DROPPED ? DROPPED : -1;
    return PENDING - ty;
  }

  private realCtorOf(ty: number): number {
    const known = this.syntheticCtor.get(ty);
    if (known !== undefined) return known;
    const existing = this.fns.findIndex((f) => f.owner === ty && f.kind === 'ctor');
    if (existing >= 0) {
      this.syntheticCtor.set(ty, existing);
      return existing;
    }
    const t = this.types[ty]!;
    const idx = this.addFn({
      name: t.name,
      owner: ty,
      kind: 'ctor',
      line: t.line,
      synthetic: true,
    });
    this.syntheticCtor.set(ty, idx);
    return idx;
  }

  /**
   * Record a name declared in a function (or module): typed or not. Untyped declarations still shadow outer
   * names; two different types, or a later type over an untyped declaration of the same name, keep the first
   * typed one unless they conflict (then the name is unusable).
   */
  setLocal(fn: number, name: string, type: string | undefined): void {
    if (fn === DROPPED || name === '' || name.length > NAME_MAX) return;
    const t = type ?? '';
    let m = this.localMap.get(fn);
    if (!m) this.localMap.set(fn, (m = new Map()));
    const prev = m.get(name);
    if (prev === undefined) m.set(name, t);
    else if (t === '')
      return; // an untyped re-assignment does not erase a declared type
    else if (prev === '') m.set(name, t);
    else if (prev !== t) m.set(name, null); // conflicting declarations: unusable
  }

  /** A declaration name; names over the cap are cut (and counted) instead of dropping the declaration. */
  declName(n: Node | null | undefined): string | undefined {
    if (!n) return undefined;
    if (span(n) <= NAME_MAX) return n.text;
    this.dropped.names++;
    return `${Array.from(n.text.slice(0, NAME_MAX))
      .slice(0, NAME_MAX - 1)
      .join('')}…`;
  }

  addCall(c: {
    fn: number;
    line: number;
    form: CallForm;
    name: string;
    recv?: string[];
    recvType?: string;
    argc: number;
  }): void {
    if (c.fn === DROPPED) return;
    if (this.calls.length >= MAX_SYM_CALLS) this.dropped.calls++;
    else this.calls.push(c);
  }

  addBinding(b: FileSymbols['bindings'][number]): void {
    if (this.bindings.length >= MAX_SYM_BINDINGS) this.dropped.bindings++;
    else this.bindings.push(b);
  }

  finish(): FileSymbols {
    const resolve = (fn: number): number => (fn <= PENDING ? this.realCtorOf(PENDING - fn) : fn);
    for (const c of this.calls) c.fn = resolve(c.fn);
    for (const j of this.jsx) j.fn = resolve(j.fn);
    // calls owned by a constructor that the function cap dropped are dropped too (never moved to the module)
    const kept = this.calls.filter((c) => c.fn !== DROPPED);
    this.dropped.calls += this.calls.length - kept.length;
    this.calls = kept;
    const asParam = (name: string, type: string | null): SymParam =>
      type ? { name, type } : { name };
    for (const [fn, m] of this.localMap) {
      if (fn < 0) continue;
      const f = this.fns[fn];
      if (!f) continue;
      for (const [name, type] of m) f.locals.push(asParam(name, type));
    }
    const mod = this.localMap.get(-1);
    const locals: SymParam[] = [];
    if (mod) for (const [name, type] of mod) locals.push(asParam(name, type));
    for (const t of this.types) {
      if (t.bases.length > MAX_BASES) t.bases.length = MAX_BASES;
      if (t.impls.length > MAX_BASES) t.impls.length = MAX_BASES;
      t.marks = [...new Set(t.marks)].slice(0, MAX_MARKS);
    }
    for (const f of this.fns) if (f.nested.length > MAX_NESTED) f.nested.length = MAX_NESTED;
    if (this.reexports.length > MAX_SYM_BINDINGS) this.reexports.length = MAX_SYM_BINDINGS;
    return {
      ...(this.pkg !== undefined ? { pkg: this.pkg } : {}),
      types: this.types,
      fns: this.fns,
      calls: this.calls,
      bindings: this.bindings,
      reexports: this.reexports,
      jsx: this.jsx,
      locals,
      ...(this.defaultName !== undefined ? { defaultName: this.defaultName } : {}),
      dropped: this.dropped,
      ...(this.incomplete ? { incomplete: true } : {}),
    };
  }
}

type Push = (n: Node | null | undefined, ctx: Ctx) => void;

function descend(n: Node, ctx: Ctx, push: Push, skip?: ReadonlySet<string>): void {
  const kids = n.namedChildren;
  for (let i = kids.length - 1; i >= 0; i--) {
    const c = kids[i];
    if (c && c.childCount > 0 && !(skip && skip.has(c.type))) push(c, ctx);
  }
}

/** A receiver chain of plain names (`this.repo.db` gives `['this','repo','db']`) or undefined. */
function chainOf(
  n: Node | null | undefined,
  selfName: string | undefined,
  accept: ReadonlySet<string>,
): string[] | undefined {
  const out: string[] = [];
  let cur = n;
  for (let i = 0; i < CHAIN_MAX + 1 && cur; i++) {
    const t = cur.type;
    if (t === 'parenthesized_expression' || t === 'non_null_expression') {
      cur = cur.namedChild(0);
      continue;
    }
    if (t === 'this' || t === 'super' || t === 'identifier') {
      let name = cur.text;
      if (t === 'identifier' && selfName !== undefined && name === selfName) name = 'this';
      if (name.length > NAME_MAX) return undefined;
      out.push(name);
      out.reverse();
      return out.length <= CHAIN_MAX ? out : undefined;
    }
    if (accept.has(t)) {
      const prop = cur.childForFieldName('property') ?? cur.childForFieldName('attribute');
      const field = cur.childForFieldName('field');
      const last = prop ?? field;
      if (!last || last.type === 'this' || span(last) > NAME_MAX) return undefined;
      out.push(last.text);
      cur = cur.childForFieldName('object');
      continue;
    }
    return undefined;
  }
  return undefined;
}

const JS_MEMBER = new Set(['member_expression']);
const PY_MEMBER = new Set(['attribute']);
const JAVA_MEMBER = new Set(['field_access']);

function argCount(args: Node | null | undefined): number {
  return args ? args.namedChildCount : 0;
}

function nodeKey(n: Node): number {
  return n.id;
}

// ==== TypeScript / JavaScript ===========================================================================

const JS_SKIP = new Set([
  'type_annotation',
  'type_arguments',
  'type_parameters',
  'string',
  'regex',
  'comment',
  'predefined_type',
]);

function jsPropName(n: Node | null): string | undefined {
  if (!n) return undefined;
  switch (n.type) {
    case 'property_identifier':
    case 'private_property_identifier':
    case 'identifier':
      return nameOf(n);
    case 'string':
    case 'number':
      return undefined;
    default:
      return undefined;
  }
}

function jsTypeAnn(n: Node | null | undefined): string | undefined {
  if (!n) return undefined;
  const inner = n.type === 'type_annotation' ? n.namedChild(0) : n;
  if (!inner || span(inner) > 400) return '(complex)';
  return cleanType(inner.text);
}

function jsVis(n: Node, name: string): Visibility {
  if (name.startsWith('#')) return 'private';
  for (const c of n.children) {
    if (c?.type === 'accessibility_modifier') {
      const t = c.text;
      if (t === 'private' || t === 'protected' || t === 'public') return t;
    }
  }
  return 'public';
}

/** Reads formal parameters; typed parameters become locals of `fn`; constructor parameter properties become fields. */
function jsParams(
  params: Node | null,
  st: State,
  fn: number,
  ty: number,
  isCtor: boolean,
): { list: SymParam[]; dropped: number } {
  const list: SymParam[] = [];
  let dropped = 0;
  if (!params) return { list, dropped };
  for (const p of params.namedChildren) {
    if (!p) continue;
    let name: string | undefined;
    let type: string | undefined;
    if (p.type === 'required_parameter' || p.type === 'optional_parameter') {
      const pat = p.childForFieldName('pattern');
      name = pat?.type === 'identifier' ? nameOf(pat) : '(pattern)';
      type = jsTypeAnn(p.childForFieldName('type'));
      if (isCtor && pat?.type === 'identifier' && name) {
        const mods = p.children.filter((c) => c && c.type === 'accessibility_modifier');
        if (mods.length > 0 || tokens(p).has('readonly')) {
          const vis = jsVis(p, name);
          st.addMember(ty, {
            name,
            kind: 'field',
            vis,
            ...(type ? { type } : {}),
            line: line(p),
          });
        }
      }
    } else if (p.type === 'identifier') name = nameOf(p);
    else if (p.type === 'assignment_pattern') name = nameOf(p.childForFieldName('left'));
    else if (p.type === 'rest_pattern') name = nameOf(p.namedChild(0)) ?? '(rest)';
    else continue;
    if (!name || name === 'this') continue;
    if (list.length >= MAX_SYM_PARAMS) {
      dropped++;
      continue;
    }
    list.push({ name, ...(type ? { type } : {}) });
    if (name !== '(pattern)' && name !== '(rest)') st.setLocal(fn, name, type);
  }
  return { list, dropped };
}

function jsCallee(
  n: Node,
  ctx: Ctx,
): { form: CallForm; name: string; recv?: string[]; recvType?: string } {
  const f = n.childForFieldName('function');
  if (!f) return { form: 'dynamic', name: '' };
  if (f.type === 'identifier') return { form: 'bare', name: nameOf(f) ?? '' };
  if (f.type === 'super') return { form: 'super', name: '' };
  if (f.type === 'member_expression') {
    const prop = f.childForFieldName('property');
    const name = jsPropName(prop);
    if (!name) return { form: 'dynamic', name: '' };
    const obj = f.childForFieldName('object');
    if (obj?.type === 'super') return { form: 'member', name, recv: ['super'] };
    const recv = chainOf(obj, ctx.self, JS_MEMBER);
    if (recv) return { form: 'member', name, recv };
    // (x as Foo).m() and <Foo>x
    let o = obj;
    while (o && (o.type === 'parenthesized_expression' || o.type === 'non_null_expression'))
      o = o.namedChild(0);
    if (o && (o.type === 'as_expression' || o.type === 'type_assertion')) {
      const t = o.type === 'as_expression' ? o.namedChild(1) : o.namedChild(0);
      const rt = receiverType(cleanType(t && span(t) < 200 ? t.text : undefined));
      if (rt) return { form: 'member', name, recvType: rt };
    }
    if (o && o.type === 'new_expression') {
      const c = o.childForFieldName('constructor');
      if (c && (c.type === 'identifier' || c.type === 'member_expression') && span(c) <= NAME_MAX)
        return { form: 'member', name, recvType: dotted(c) };
    }
    return { form: 'member', name };
  }
  return { form: 'dynamic', name: '' };
}

function jsRequire(
  decl: Node,
  st: State,
): boolean /* true when the declarator is `... = require('lit')` */ {
  const value = decl.childForFieldName('value');
  if (value?.type !== 'call_expression') return false;
  const fn = value.childForFieldName('function');
  if (fn?.type !== 'identifier' || fn.text !== 'require') return false;
  const arg = value.childForFieldName('arguments')?.namedChild(0);
  if (arg?.type !== 'string' || span(arg) > 1002) return true;
  const spec = arg.text.slice(1, -1);
  const pat = decl.childForFieldName('name');
  const ln = line(decl);
  if (pat?.type === 'identifier') {
    const local = nameOf(pat);
    if (local) st.addBinding({ local, spec, name: '*', line: ln });
  } else if (pat?.type === 'object_pattern') {
    for (const c of pat.namedChildren) {
      if (!c) continue;
      if (c.type === 'shorthand_property_identifier_pattern') {
        const nm = nameOf(c);
        if (nm) st.addBinding({ local: nm, spec, name: nm, line: ln });
      } else if (c.type === 'pair_pattern') {
        const key = nameOf(c.childForFieldName('key'));
        const val = c.childForFieldName('value');
        const local = val?.type === 'identifier' ? nameOf(val) : undefined;
        if (key && local) st.addBinding({ local, spec, name: key, line: ln });
      }
    }
  }
  return true;
}

function jsImportBindings(n: Node, st: State): void {
  const src = n.childForFieldName('source');
  if (!src || src.type !== 'string' || span(src) > 1002) return;
  const spec = src.text.slice(1, -1);
  const ln = line(n);
  for (const clause of n.namedChildren) {
    if (clause?.type !== 'import_clause') continue;
    for (const c of clause.namedChildren) {
      if (!c) continue;
      if (c.type === 'identifier') {
        const local = nameOf(c);
        if (local) st.addBinding({ local, spec, name: 'default', line: ln });
      } else if (c.type === 'namespace_import') {
        const local = nameOf(c.namedChild(0));
        if (local) st.addBinding({ local, spec, name: '*', line: ln });
      } else if (c.type === 'named_imports') {
        for (const s of c.namedChildren) {
          if (s?.type !== 'import_specifier') continue;
          const nm = nameOf(s.childForFieldName('name'));
          const alias = nameOf(s.childForFieldName('alias'));
          if (nm) st.addBinding({ local: alias ?? nm, spec, name: nm, line: ln });
        }
      }
    }
  }
}

function jsReexports(n: Node, st: State): void {
  const src = n.childForFieldName('source');
  if (!src || src.type !== 'string' || span(src) > 1002) return;
  const spec = src.text.slice(1, -1);
  const clause = n.namedChildren.find((c) => c?.type === 'export_clause');
  if (!clause) {
    const ns = n.namedChildren.find((c) => c?.type === 'namespace_export');
    if (ns) {
      const as = nameOf(ns.namedChild(0));
      if (as) st.reexports.push({ spec, names: [{ from: '*', to: as }] });
    } else st.reexports.push({ spec, names: '*' });
    return;
  }
  const names: { from: string; to: string }[] = [];
  for (const s of clause.namedChildren) {
    if (s?.type !== 'export_specifier') continue;
    const from = nameOf(s.childForFieldName('name'));
    const to = nameOf(s.childForFieldName('alias')) ?? from;
    if (from && to) names.push({ from, to });
  }
  if (names.length > 0) st.reexports.push({ spec, names });
}

function jsHeritage(n: Node, td: SymType): void {
  for (const h of n.namedChildren) {
    if (h?.type !== 'class_heritage') continue;
    for (const c of h.namedChildren) {
      if (!c) continue;
      if (c.type === 'extends_clause') {
        const t = dotted(c.childForFieldName('value'));
        if (t && td.bases.length < MAX_BASES) td.bases.push(t);
      } else if (c.type === 'implements_clause') {
        for (const i of c.namedChildren) {
          const base = i?.type === 'generic_type' ? i.childForFieldName('name') : i;
          const t = dotted(base);
          if (t && td.impls.length < MAX_BASES) td.impls.push(t);
        }
      } else if (c.type === 'identifier' || c.type === 'member_expression') {
        // plain JavaScript: class_heritage holds the expression
        const t = dotted(c);
        if (t && td.bases.length < MAX_BASES) td.bases.push(t);
      }
    }
  }
}

function jsTypeRefs(n: Node | null | undefined): string | undefined {
  if (!n) return undefined;
  const base = n.type === 'generic_type' ? n.childForFieldName('name') : n;
  return dotted(base);
}

function jsSignatureMembers(body: Node, ty: number, st: State, isInterface: boolean): void {
  for (const m of body.namedChildren) {
    if (!m) continue;
    if (m.type === 'property_signature') {
      const name = jsPropName(m.childForFieldName('name'));
      if (name)
        st.addMember(ty, {
          name,
          kind: 'field',
          vis: 'public',
          ...optType(jsTypeAnn(m.childForFieldName('type'))),
          line: line(m),
        });
    } else if (m.type === 'method_signature') {
      const name = jsPropName(m.childForFieldName('name'));
      if (!name) continue;
      const fn = st.addFn({
        name,
        owner: ty,
        kind: 'method',
        line: line(m),
        vis: 'public',
        abstract: isInterface,
        ...optRet(jsTypeAnn(m.childForFieldName('return_type'))),
      });
      applyParams(st, fn, jsParams(m.childForFieldName('parameters'), st, fn, ty, false));
    }
  }
}

const optType = (t: string | undefined): { type?: string } => (t ? { type: t } : {});
const optRet = (t: string | undefined): { ret?: string } => (t ? { ret: t } : {});

function applyParams(st: State, fn: number, p: { list: SymParam[]; dropped: number }): void {
  const f = fn >= 0 ? st.fns[fn] : undefined;
  if (!f) return;
  f.params = p.list;
  if (p.dropped) f.paramsDropped = p.dropped;
}

function jsClassMember(m: Node, ty: number, st: State, push: Push): void {
  const t = m.type;
  if (t === 'method_definition' || t === 'abstract_method_signature') {
    const nm = jsPropName(m.childForFieldName('name'));
    if (!nm) {
      // computed or literal names are not names: a method called `[computed]` owns the calls in the body
      const fn = st.addFn({ name: '[computed]', owner: ty, kind: 'method', line: line(m) });
      applyParams(st, fn, jsParams(m.childForFieldName('parameters'), st, fn, ty, false));
      push(m.childForFieldName('body'), { fn, ty });
      return;
    }
    const isCtor = nm === 'constructor';
    const toks = tokens(m);
    const fn = st.addFn({
      name: nm,
      owner: ty,
      kind: isCtor ? 'ctor' : 'method',
      line: line(m),
      vis: jsVis(m, nm),
      ...(toks.has('static') ? { static: true } : {}),
      ...(t === 'abstract_method_signature' ? { abstract: true } : {}),
      ...optRet(jsTypeAnn(m.childForFieldName('return_type'))),
    });
    applyParams(st, fn, jsParams(m.childForFieldName('parameters'), st, fn, ty, isCtor));
    const ctx: Ctx = { fn: fn === DROPPED ? DROPPED : fn, ty };
    push(m.childForFieldName('body'), ctx);
    return;
  }
  if (t === 'public_field_definition' || t === 'field_definition') {
    const nm = jsPropName(m.childForFieldName('name') ?? m.childForFieldName('property'));
    const value = m.childForFieldName('value');
    const toks = tokens(m);
    if (nm && value && (value.type === 'arrow_function' || value.type === 'function_expression')) {
      const fn = st.addFn({
        name: nm,
        owner: ty,
        kind: 'method',
        line: line(m),
        vis: jsVis(m, nm),
        ...(toks.has('static') ? { static: true } : {}),
      });
      applyParams(st, fn, jsParams(value.childForFieldName('parameters'), st, fn, ty, false));
      push(value.childForFieldName('body'), { fn, ty });
      return;
    }
    if (nm) {
      let type = jsTypeAnn(m.childForFieldName('type'));
      if (!type && value?.type === 'new_expression') {
        const c = value.childForFieldName('constructor');
        if (c && (c.type === 'identifier' || c.type === 'member_expression') && span(c) <= NAME_MAX)
          type = dotted(c);
      }
      st.addMember(ty, {
        name: nm,
        kind: 'field',
        vis: jsVis(m, nm),
        ...(toks.has('static') ? { static: true } : {}),
        ...optType(type),
        line: line(m),
      });
    }
    if (value) push(value, { fn: st.ctorOf(ty), ty });
    return;
  }
  if (t === 'class_static_block') {
    push(m.childForFieldName('body'), { fn: st.ctorOf(ty), ty });
  }
}

function jsVisit(n: Node, ctx: Ctx, st: State, push: Push, grammar: Grammar): void {
  switch (n.type) {
    case 'import_statement':
      jsImportBindings(n, st);
      return;
    case 'export_statement': {
      if (n.childForFieldName('source')) {
        jsReexports(n, st);
        return;
      }
      const isDefault = n.children.some((c) => c && !c.isNamed && c.type === 'default');
      const decl = n.childForFieldName('declaration');
      const value = n.childForFieldName('value');
      if (isDefault && value) {
        if (value.type === 'identifier') st.defaultName = nameOf(value);
        else if (value.type === 'arrow_function' || value.type === 'function_expression') {
          const fn = st.addFn({ name: 'default', kind: 'function', line: line(value) });
          applyParams(st, fn, jsParams(value.childForFieldName('parameters'), st, fn, -1, false));
          push(value.childForFieldName('body'), { fn, ty: -1 });
          st.defaultName = 'default';
        } else push(value, ctx);
      }
      if (decl) {
        // decorators of `@D() export class C` hang on the export statement
        const names = n.children.flatMap((c) => (c?.type === 'decorator' ? decoratorNames(c) : []));
        if (names.length > 0) st.marks.set(nodeKey(decl), names);
        push(decl, ctx);
      }
      return;
    }
    case 'class_declaration':
    case 'abstract_class_declaration':
    case 'class': {
      if ((n.type === 'class' && !(n.parent?.type === 'export_statement')) || ctx.fn !== -1) {
        // class expressions and classes declared inside functions are not nodes: their code belongs to the function
        descend(n, ctx, push, JS_SKIP);
        return;
      }
      const isDefault =
        n.parent?.type === 'export_statement' &&
        n.parent.children.some((c) => c && !c.isNamed && c.type === 'default');
      const name = st.declName(n.childForFieldName('name')) ?? (isDefault ? 'default' : undefined);
      if (!name) {
        descend(n, ctx, push, JS_SKIP);
        return;
      }
      const ty = st.addType({
        name,
        kind: 'class',
        line: line(n),
        ...(ctx.ty >= 0 ? { outer: ctx.ty } : {}),
        ...(n.type === 'abstract_class_declaration' ? { abstract: true } : {}),
      });
      if (isDefault) st.defaultName = name;
      if (ty === DROPPED) return;
      jsHeritage(n, st.types[ty]!);
      for (const dec of n.children)
        if (dec?.type === 'decorator') st.types[ty]!.marks.push(...decoratorNames(dec));
      st.types[ty]!.marks.push(...(st.marks.get(nodeKey(n)) ?? []));
      const body = n.childForFieldName('body');
      for (const m of body?.namedChildren ?? []) if (m) jsClassMember(m, ty, st, push);
      return;
    }
    case 'interface_declaration': {
      const name = st.declName(n.childForFieldName('name'));
      if (!name) return;
      const ty = st.addType({
        name,
        kind: 'interface',
        line: line(n),
        ...(ctx.ty >= 0 ? { outer: ctx.ty } : {}),
      });
      if (ty === DROPPED) return;
      const td = st.types[ty]!;
      for (const c of n.namedChildren) {
        if (c?.type !== 'extends_type_clause') continue;
        for (const t of c.namedChildren) {
          const nm = jsTypeRefs(t);
          if (nm) td.bases.push(nm);
        }
      }
      const body = n.childForFieldName('body');
      if (body) jsSignatureMembers(body, ty, st, true);
      return;
    }
    case 'enum_declaration': {
      const name = st.declName(n.childForFieldName('name'));
      if (!name) return;
      const ty = st.addType({ name, kind: 'enum', line: line(n) });
      if (ty === DROPPED) return;
      const body = n.childForFieldName('body');
      for (const c of body?.namedChildren ?? []) {
        if (!c) continue;
        const nm =
          c.type === 'enum_assignment' ? jsPropName(c.childForFieldName('name')) : jsPropName(c);
        if (nm) st.addMember(ty, { name: nm, kind: 'constant', line: line(c) });
      }
      return;
    }
    case 'type_alias_declaration': {
      const value = n.childForFieldName('value');
      const name = st.declName(n.childForFieldName('name'));
      // mapped types (`{ [K in U]: T }`) are not object shapes we can list
      const mapped = value?.namedChildren.some((c) =>
        c?.namedChildren.some((d) => d?.type === 'mapped_type_clause'),
      );
      if (name && value?.type === 'object_type' && !mapped) {
        const ty = st.addType({ name, kind: 'type', line: line(n) });
        if (ty !== DROPPED) jsSignatureMembers(value, ty, st, false);
      }
      return;
    }
    case 'function_declaration':
    case 'generator_function_declaration': {
      const name = st.declName(n.childForFieldName('name'));
      if (!name) return;
      if (ctx.fn !== -1 || ctx.ty >= 0) {
        // nested function: its calls belong to the enclosing function
        if (ctx.fn >= 0) st.fns[ctx.fn]!.nested.push(name);
        push(n.childForFieldName('body'), ctx);
        return;
      }
      const isDefault =
        n.parent?.type === 'export_statement' &&
        n.parent.children.some((c) => c && !c.isNamed && c.type === 'default');
      const fn = st.addFn({
        name,
        kind: 'function',
        line: line(n),
        ...optRet(jsTypeAnn(n.childForFieldName('return_type'))),
      });
      if (isDefault) st.defaultName = name;
      applyParams(st, fn, jsParams(n.childForFieldName('parameters'), st, fn, -1, false));
      push(n.childForFieldName('body'), { fn, ty: -1 });
      return;
    }
    case 'lexical_declaration':
    case 'variable_declaration': {
      for (const d of n.namedChildren) {
        if (d?.type !== 'variable_declarator') continue;
        if (jsRequire(d, st)) continue;
        const nameNode = d.childForFieldName('name');
        const name = nameNode?.type === 'identifier' ? nameOf(nameNode) : undefined;
        const value = d.childForFieldName('value');
        const declared = jsTypeAnn(d.childForFieldName('type'));
        if (
          name &&
          value &&
          (value.type === 'arrow_function' || value.type === 'function_expression') &&
          ctx.fn === -1 &&
          ctx.ty < 0
        ) {
          const fn = st.addFn({
            name,
            kind: 'arrow',
            line: line(d),
            ...optRet(jsTypeAnn(value.childForFieldName('return_type'))),
          });
          applyParams(st, fn, jsParams(value.childForFieldName('parameters'), st, fn, -1, false));
          push(value.childForFieldName('body'), { fn, ty: -1 });
          // components: `const App: FC = () => ...` is a function named App
          continue;
        }
        if (
          name &&
          value &&
          (value.type === 'arrow_function' || value.type === 'function_expression') &&
          ctx.fn >= 0
        )
          st.fns[ctx.fn]!.nested.push(name);
        if (name) {
          let type = declared;
          if (!type && value?.type === 'new_expression') {
            const c = value.childForFieldName('constructor');
            if (
              c &&
              (c.type === 'identifier' || c.type === 'member_expression') &&
              span(c) <= NAME_MAX
            )
              type = dotted(c);
          }
          st.setLocal(ctx.fn, name, type);
        }
        push(value, ctx);
      }
      return;
    }
    case 'call_expression': {
      const callee = jsCallee(n, ctx);
      const args = n.childForFieldName('arguments');
      const isRequire = callee.form === 'bare' && callee.name === 'require';
      if (!isRequire)
        st.addCall({
          fn: ctx.fn,
          line: line(n),
          ...callee,
          argc: argCount(args),
        });
      // the callee's own chain (a().b()) and the arguments contain further calls
      const f = n.childForFieldName('function');
      if (f && f.type !== 'identifier') push(f, ctx);
      push(args, ctx);
      return;
    }
    case 'new_expression': {
      const c = n.childForFieldName('constructor');
      const nm =
        c && (c.type === 'identifier' || c.type === 'member_expression') ? dotted(c) : undefined;
      st.addCall({
        fn: ctx.fn,
        line: line(n),
        form: nm ? 'new' : 'dynamic',
        name: nm ?? '',
        argc: argCount(n.childForFieldName('arguments')),
      });
      if (c && c.type !== 'identifier') push(c, ctx);
      push(n.childForFieldName('arguments'), ctx);
      return;
    }
    case 'assignment_expression': {
      const left = n.childForFieldName('left');
      const right = n.childForFieldName('right');
      if (left?.type === 'member_expression' && right) {
        const obj = left.childForFieldName('object');
        const prop = jsPropName(left.childForFieldName('property'));
        if (obj?.type === 'this' && prop && ctx.ty >= 0 && ctx.fn >= 0) {
          let type: string | undefined;
          if (right.type === 'new_expression') {
            const c = right.childForFieldName('constructor');
            if (
              c &&
              (c.type === 'identifier' || c.type === 'member_expression') &&
              span(c) <= NAME_MAX
            )
              type = dotted(c);
          } else if (right.type === 'identifier') {
            type = st.localMap.get(ctx.fn)?.get(right.text) ?? undefined;
          }
          st.addMember(ctx.ty, {
            name: prop,
            kind: 'field',
            vis: jsVis(left, prop),
            ...optType(type),
            inferred: true,
            line: line(n),
          });
        } else if (
          obj?.type === 'identifier' &&
          (obj.text === 'exports' || (obj.text === 'module' && prop === 'exports')) &&
          prop &&
          obj.text === 'exports' &&
          ctx.fn === -1 &&
          (right.type === 'arrow_function' || right.type === 'function_expression')
        ) {
          const fn = st.addFn({ name: prop, kind: 'function', line: line(n) });
          applyParams(st, fn, jsParams(right.childForFieldName('parameters'), st, fn, -1, false));
          push(right.childForFieldName('body'), { fn, ty: -1 });
          return;
        }
      }
      if (left?.type === 'identifier' && right?.type === 'new_expression') {
        const c = right.childForFieldName('constructor');
        if (c && c.type === 'identifier' && span(c) <= NAME_MAX)
          st.setLocal(ctx.fn, left.text, c.text);
      }
      push(right, ctx);
      if (left && left.type !== 'identifier') push(left, ctx);
      return;
    }
    case 'for_in_statement': {
      // `for (const x of xs)`: x is a local (untyped) that shadows outer names
      const left = n.childForFieldName('left');
      if (left?.type === 'identifier') {
        const nm = nameOf(left);
        if (nm) st.setLocal(ctx.fn, nm, undefined);
      }
      break;
    }
    case 'catch_clause': {
      const param = n.childForFieldName('parameter');
      const nm = param?.type === 'identifier' ? nameOf(param) : undefined;
      if (nm) st.setLocal(ctx.fn, nm, undefined);
      break;
    }
    case 'jsx_self_closing_element':
    case 'jsx_opening_element': {
      if (grammar === 'typescript') break;
      const nm = n.childForFieldName('name');
      const text =
        nm && (nm.type === 'identifier' || nm.type === 'member_expression')
          ? nameOf(nm)
          : undefined;
      if (text && ctx.fn !== DROPPED) {
        if (st.jsx.length >= MAX_SYM_CALLS) st.dropped.jsx++;
        else st.jsx.push({ fn: ctx.fn, name: text, line: line(n) });
      }
      break;
    }
    default:
      break;
  }
  descend(n, ctx, push, JS_SKIP);
}

function decoratorNames(dec: Node): string[] {
  const e = dec.namedChild(0);
  if (!e) return [];
  const target = e.type === 'call_expression' ? e.childForFieldName('function') : e;
  const t = dotted(target);
  return t ? [t] : [];
}

// ==== Python ==============================================================================================

const PY_SKIP = new Set(['comment', 'decorator']);

const PY_FORWARD_REF = /^[A-Za-z_][\w.]*(?:\[[\w.,[\] ]*\])?$/;

/** `Annotated[T, x, y]` gives `T` (top-level occurrence only; nested ones make the whole type complex). */
function annotatedFirst(text: string): string {
  const m = /^(?:typing(?:_extensions)?\.)?Annotated\s*\[/.exec(text);
  if (!m) return text;
  let depth = 0;
  for (let i = m[0].length; i < text.length; i++) {
    const ch = text[i];
    if (ch === '[') depth++;
    else if (ch === ']') {
      if (depth === 0) return text.slice(m[0].length, i);
      depth--;
    } else if (ch === ',' && depth === 0) return text.slice(m[0].length, i);
  }
  return '(complex)';
}

function pyType(n: Node | null | undefined): string | undefined {
  if (!n) return undefined;
  const inner = n.type === 'type' ? n.namedChild(0) : n;
  if (!inner) return undefined;
  if (inner.type === 'string') {
    const content = inner.namedChildren.find((c) => c?.type === 'string_content');
    // a string annotation is a forward reference: one (dotted, optionally subscripted) name, never free text
    const ref = content && span(content) <= 200 ? content.text : '';
    return PY_FORWARD_REF.test(ref) ? (cleanType(ref) ?? '(complex)') : '(complex)';
  }
  if (span(inner) > 400) return '(complex)';
  // forward references inside subscripts (`Optional["Owner"]`) are plain names
  // (string literal types are values, not names: `Literal[...]` is never shown)
  if (/\bLiteral\b/.test(inner.text)) return '(complex)';
  // Annotated[T, metadata...] is T: the metadata is arbitrary values
  const text = annotatedFirst(inner.text);
  if (/Annotated\s*\[/.test(text)) return '(complex)';
  return cleanType(text.replace(/["']([A-Za-z_][\w.]*)["']/g, '$1'));
}

function pyDecoratorNames(d: Node): string[] {
  const out: string[] = [];
  for (const c of d.namedChildren) {
    if (c?.type !== 'decorator') continue;
    const e = c.namedChild(0);
    if (!e) continue;
    const target = e.type === 'call' ? e.childForFieldName('function') : e;
    const t = dotted(target);
    if (t && out.length < MAX_MARKS) out.push(t);
  }
  return out;
}

function pyParams(
  params: Node | null,
  st: State,
  fn: number,
  skipFirst: boolean,
): { list: SymParam[]; dropped: number; first?: string } {
  const list: SymParam[] = [];
  let dropped = 0;
  let first: string | undefined;
  if (!params) return { list, dropped };
  let index = 0;
  for (const p of params.namedChildren) {
    if (!p) continue;
    let name: string | undefined;
    let type: string | undefined;
    switch (p.type) {
      case 'identifier':
        name = nameOf(p);
        break;
      case 'typed_parameter': {
        const id = p.namedChildren.find((c) => c?.type === 'identifier');
        name = id ? nameOf(id) : undefined;
        type = pyType(p.childForFieldName('type'));
        break;
      }
      case 'default_parameter':
        name = nameOf(p.childForFieldName('name'));
        break;
      case 'typed_default_parameter':
        name = nameOf(p.childForFieldName('name'));
        type = pyType(p.childForFieldName('type'));
        break;
      case 'list_splat_pattern':
      case 'dictionary_splat_pattern':
        name = nameOf(p.namedChild(0));
        break;
      default:
        continue;
    }
    if (index++ === 0) first = name;
    if (index === 1 && skipFirst) continue;
    if (!name) continue;
    if (list.length >= MAX_SYM_PARAMS) {
      dropped++;
      continue;
    }
    list.push({ name, ...(type ? { type } : {}) });
    st.setLocal(fn, name, type);
  }
  return first !== undefined ? { list, dropped, first } : { list, dropped };
}

function pyVis(name: string): Visibility {
  if (name.startsWith('__') && !name.endsWith('__')) return 'private';
  if (name.startsWith('_') && !name.startsWith('__')) return 'protected';
  return 'public';
}

function pyRefName(n: Node | null | undefined): string | undefined {
  if (!n) return undefined;
  if (n.type === 'identifier' || n.type === 'attribute') return dotted(n);
  if (n.type === 'subscript') return pyRefName(n.childForFieldName('value'));
  return undefined;
}

/** `from <module> import` names: leading dots (relative) plus a dotted name, rebuilt from tokens. */
function pyModuleName(n: Node | null): string | undefined {
  if (!n) return undefined;
  if (n.type === 'dotted_name') return dotted(n);
  if (n.type !== 'relative_import') return undefined;
  let prefix = '';
  let rest = '';
  for (const c of n.namedChildren) {
    if (!c) continue;
    if (c.type === 'import_prefix') prefix = c.text.replace(/[^.]/g, '');
    else if (c.type === 'dotted_name') rest = dotted(c) ?? '';
  }
  return prefix === '' ? undefined : `${prefix}${rest}`;
}

function pyImportBindings(n: Node, st: State): void {
  const ln = line(n);
  if (n.type === 'import_statement') {
    for (const c of n.namedChildren) {
      if (!c) continue;
      if (c.type === 'dotted_name') {
        const spec = dotted(c);
        if (spec) st.addBinding({ local: spec, spec, name: '*', line: ln });
      } else if (c.type === 'aliased_import') {
        const spec = dotted(c.childForFieldName('name'));
        const alias = nameOf(c.childForFieldName('alias'));
        if (spec && alias) st.addBinding({ local: alias, spec, name: '*', line: ln });
      }
    }
    return;
  }
  const modNode = n.childForFieldName('module_name');
  const spec = pyModuleName(modNode);
  if (!spec) return;
  for (const c of n.namedChildren) {
    if (!c || (modNode && c.id === modNode.id)) continue;
    if (c.type === 'wildcard_import')
      st.addBinding({ local: '*', spec, name: '*', wildcard: true, line: ln });
    else if (c.type === 'dotted_name') {
      const nm = dotted(c);
      if (nm) st.addBinding({ local: nm, spec, name: nm, line: ln });
    } else if (c.type === 'aliased_import') {
      const nm = dotted(c.childForFieldName('name'));
      const alias = nameOf(c.childForFieldName('alias'));
      if (nm && alias) st.addBinding({ local: alias, spec, name: nm, line: ln });
    }
  }
}

function pyKind(bases: string[]): TypeKind {
  for (const b of bases) {
    const last = b.slice(b.lastIndexOf('.') + 1);
    if (last === 'Protocol') return 'protocol';
    if (
      last === 'Enum' ||
      last === 'IntEnum' ||
      last === 'StrEnum' ||
      last === 'Flag' ||
      last === 'IntFlag'
    )
      return 'enum';
  }
  return 'class';
}

/** Names bound by a loop or comprehension target (`x`, `a, b`, `(a, b)`). */
function pyTargets(n: Node | null | undefined): string[] {
  if (!n) return [];
  if (n.type === 'identifier') {
    const nm = nameOf(n);
    return nm ? [nm] : [];
  }
  if (n.type !== 'pattern_list' && n.type !== 'tuple_pattern' && n.type !== 'list_pattern')
    return [];
  const out: string[] = [];
  for (const c of n.namedChildren) {
    const nm = c?.type === 'identifier' ? nameOf(c) : undefined;
    if (nm) out.push(nm);
  }
  return out;
}

function pyVisit(n: Node, ctx: Ctx, st: State, push: Push): void {
  switch (n.type) {
    case 'import_statement':
    case 'import_from_statement':
      pyImportBindings(n, st);
      return;
    case 'decorated_definition': {
      const def = n.childForFieldName('definition');
      if (def) {
        st.marks.set(nodeKey(def), pyDecoratorNames(n));
        push(def, ctx);
      }
      return;
    }
    case 'class_definition': {
      const name = st.declName(n.childForFieldName('name'));
      if (!name || ctx.fn !== -1) {
        // a class declared inside a function: its body runs as part of that function
        push(n.childForFieldName('body'), ctx);
        return;
      }
      const ty = st.addType({
        name,
        kind: 'class',
        line: line(n),
        ...(ctx.ty >= 0 ? { outer: ctx.ty } : {}),
      });
      if (ty === DROPPED) return;
      const td = st.types[ty]!;
      const sup = n.childForFieldName('superclasses');
      for (const c of sup?.namedChildren ?? []) {
        if (!c || c.type === 'keyword_argument') continue;
        const r = pyRefName(c);
        if (r) td.bases.push(r);
      }
      td.marks.push(...(st.marks.get(nodeKey(n)) ?? []));
      td.kind = pyKind(td.bases);
      const stmts = n.childForFieldName('body')?.namedChildren ?? [];
      for (let i = stmts.length - 1; i >= 0; i--) {
        const s = stmts[i];
        if (s) push(s, { fn: -1, ty });
      }
      return;
    }
    case 'function_definition': {
      const name = st.declName(n.childForFieldName('name'));
      if (!name) return;
      if (ctx.fn !== -1) {
        if (ctx.fn >= 0) st.fns[ctx.fn]!.nested.push(name);
        push(n.childForFieldName('body'), ctx);
        return;
      }
      const marks = st.marks.get(nodeKey(n)) ?? [];
      const inClass = ctx.ty >= 0;
      const isStatic = marks.includes('staticmethod');
      const isClassMethod = marks.includes('classmethod');
      const isMethod = inClass;
      const fn = st.addFn({
        name,
        ...(isMethod ? { owner: ctx.ty } : {}),
        kind: !isMethod ? 'function' : name === '__init__' ? 'ctor' : 'method',
        line: line(n),
        ...(isMethod ? { vis: pyVis(name) } : {}),
        ...(isStatic || isClassMethod ? { static: true } : {}),
        ...(marks.includes('abstractmethod') ? { abstract: true } : {}),
        ...optRet(pyType(n.childForFieldName('return_type'))),
      });
      const p = pyParams(n.childForFieldName('parameters'), st, fn, isMethod && !isStatic);
      applyParams(st, fn, p);
      const self = isMethod && !isStatic ? p.first : undefined;
      push(n.childForFieldName('body'), { fn, ty: ctx.ty, ...(self ? { self } : {}) });
      return;
    }
    case 'call': {
      const f = n.childForFieldName('function');
      const args = n.childForFieldName('arguments');
      let form: CallForm = 'dynamic';
      let name = '';
      let recv: string[] | undefined;
      if (f?.type === 'identifier') {
        form = 'bare';
        name = nameOf(f) ?? '';
        if (name === 'super') {
          form = 'super';
          name = '';
        }
      } else if (f?.type === 'attribute') {
        const attr = nameOf(f.childForFieldName('attribute'));
        if (attr) {
          name = attr;
          form = 'member';
          const obj = f.childForFieldName('object');
          if (obj?.type === 'call' && obj.childForFieldName('function')?.text === 'super')
            recv = ['super'];
          else recv = chainOf(obj, ctx.self, PY_MEMBER);
        }
      }
      if (form === 'bare' && name === '') form = 'dynamic';
      // `super()` only supplies the receiver of `super().m()` (a member call): it is not a construction
      if (form !== 'super')
        st.addCall({
          fn: ctx.fn,
          line: line(n),
          form,
          name,
          ...(recv ? { recv } : {}),
          argc: argCount(args),
        });
      if (f && f.type !== 'identifier') push(f, ctx);
      push(args, ctx);
      return;
    }
    case 'for_statement':
    case 'for_in_clause': {
      for (const nm of pyTargets(n.childForFieldName('left'))) st.setLocal(ctx.fn, nm, undefined);
      break;
    }
    case 'assignment': {
      const left = n.childForFieldName('left');
      const right = n.childForFieldName('right');
      const declared = pyType(n.childForFieldName('type'));
      let type = declared;
      if (!type && right?.type === 'call') {
        const f = right.childForFieldName('function');
        if (f && (f.type === 'identifier' || f.type === 'attribute') && span(f) <= NAME_MAX)
          type = dotted(f);
      } else if (!type && right?.type === 'identifier' && ctx.fn >= 0) {
        type = st.localMap.get(ctx.fn)?.get(right.text) ?? undefined;
      }
      if (left?.type === 'identifier') {
        const nm = nameOf(left);
        if (nm && right?.type === 'lambda' && ctx.fn >= 0) st.fns[ctx.fn]!.nested.push(nm);
        if (nm && ctx.fn === -1 && ctx.ty >= 0) {
          st.addMember(ctx.ty, {
            name: nm,
            kind: st.types[ctx.ty]?.kind === 'enum' ? 'constant' : 'field',
            vis: pyVis(nm),
            ...optType(declared ?? (right?.type === 'call' ? type : undefined)),
            line: line(n),
          });
        } else if (nm) st.setLocal(ctx.fn, nm, type);
      } else if (left?.type === 'attribute' && ctx.ty >= 0 && ctx.fn >= 0 && ctx.self) {
        const obj = left.childForFieldName('object');
        const attr = nameOf(left.childForFieldName('attribute'));
        if (obj?.type === 'identifier' && obj.text === ctx.self && attr) {
          st.addMember(ctx.ty, {
            name: attr,
            kind: 'field',
            vis: pyVis(attr),
            ...optType(type),
            inferred: declared === undefined,
            line: line(n),
          });
        }
      }
      push(right, ctx);
      return;
    }
    default:
      break;
  }
  descend(n, ctx, push, PY_SKIP);
}

// ==== Java ==============================================================================================

const JAVA_SKIP = new Set(['comment', 'marker_annotation', 'annotation', 'type_arguments']);

function javaType(n: Node | null | undefined): string | undefined {
  if (!n) return undefined;
  if (span(n) > 400) return '(complex)';
  return cleanType(n.text);
}

function javaMods(n: Node): { toks: Set<string>; vis: Visibility } {
  const m = n.namedChildren.find((c) => c?.type === 'modifiers');
  const toks = m ? tokens(m) : new Set<string>();
  const vis: Visibility = toks.has('public')
    ? 'public'
    : toks.has('private')
      ? 'private'
      : toks.has('protected')
        ? 'protected'
        : 'package';
  return { toks, vis };
}

function javaParams(
  params: Node | null,
  st: State,
  fn: number,
): { list: SymParam[]; dropped: number } {
  const list: SymParam[] = [];
  let dropped = 0;
  if (!params) return { list, dropped };
  for (const p of params.namedChildren) {
    if (!p) continue;
    if (p.type !== 'formal_parameter' && p.type !== 'spread_parameter') continue;
    const name = nameOf(
      p.childForFieldName('name') ??
        p.namedChildren.find((c) => c?.type === 'variable_declarator')?.childForFieldName('name'),
    );
    const type = javaType(p.childForFieldName('type') ?? p.namedChild(0));
    if (!name) continue;
    if (list.length >= MAX_SYM_PARAMS) {
      dropped++;
      continue;
    }
    list.push({ name, ...(type ? { type } : {}) });
    if (p.type === 'formal_parameter') st.setLocal(fn, name, type);
    else st.setLocal(fn, name, undefined);
  }
  return { list, dropped };
}

function javaTypeName(n: Node | null | undefined): string | undefined {
  if (!n) return undefined;
  const base = n.type === 'generic_type' ? (n.namedChild(0) ?? n) : n;
  return dotted(base);
}

/**
 * The body of an anonymous or local class: its methods are not declarations of anything we analyze, so their names
 * are recorded as nested functions of the enclosing function (calls to them are internal) and their code belongs
 * to the enclosing function.
 */
function anonBody(body: Node | null, ctx: Ctx, st: State, push: Push): void {
  const items = body?.namedChildren ?? [];
  if (ctx.fn >= 0) {
    const nested = st.fns[ctx.fn]!.nested;
    for (const m of items) {
      const nm = m?.type === 'method_declaration' ? nameOf(m.childForFieldName('name')) : undefined;
      if (nm && nested.length < MAX_NESTED) nested.push(nm);
    }
  }
  for (let j = items.length - 1; j >= 0; j--) {
    const m = items[j];
    if (m) push(m, { fn: ctx.fn, ty: ctx.ty, anon: true });
  }
}

function javaTypeDecl(n: Node, ctx: Ctx, st: State, push: Push): void {
  if (ctx.fn !== -1 || ctx.anon) {
    // local classes (and types inside anonymous classes) are not nodes
    anonBody(n.childForFieldName('body'), ctx, st, push);
    return;
  }
  const name = st.declName(n.childForFieldName('name'));
  if (!name) return;
  const kind: TypeKind =
    n.type === 'interface_declaration' || n.type === 'annotation_type_declaration'
      ? 'interface'
      : n.type === 'enum_declaration'
        ? 'enum'
        : n.type === 'record_declaration'
          ? 'record'
          : 'class';
  const { toks, vis } = javaMods(n);
  const ty = st.addType({
    name,
    kind,
    line: line(n),
    ...(ctx.ty >= 0 && !ctx.anon ? { outer: ctx.ty } : {}),
    ...(toks.has('abstract') ? { abstract: true } : {}),
  });
  if (ty === DROPPED) return;
  const td = st.types[ty]!;
  void vis;
  const sc = n.childForFieldName('superclass');
  const sName = javaTypeName(sc?.namedChild(0));
  if (sName) td.bases.push(sName);
  for (const c of n.namedChildren) {
    if (!c) continue;
    if (c.type === 'super_interfaces') {
      for (const t of c.namedChild(0)?.namedChildren ?? []) {
        const nm = javaTypeName(t);
        if (nm) td.impls.push(nm);
      }
    } else if (c.type === 'extends_interfaces') {
      for (const t of c.namedChild(0)?.namedChildren ?? []) {
        const nm = javaTypeName(t);
        if (nm) td.bases.push(nm);
      }
    } else if (c.type === 'modifiers') {
      for (const a of c.namedChildren) {
        if (a?.type === 'marker_annotation' || a?.type === 'annotation') {
          const nm = dotted(a.childForFieldName('name'));
          if (nm && td.marks.length < MAX_MARKS) td.marks.push(nm);
        }
      }
    }
  }
  if (kind === 'record') {
    for (const p of n.childForFieldName('parameters')?.namedChildren ?? []) {
      if (p?.type !== 'formal_parameter') continue;
      const nm = nameOf(p.childForFieldName('name'));
      if (nm)
        st.addMember(ty, {
          name: nm,
          kind: 'field',
          vis: 'private',
          ...optType(javaType(p.childForFieldName('type'))),
          line: line(p),
        });
    }
  }
  const body = n.childForFieldName('body');
  const items = body?.namedChildren ?? [];
  for (let i = items.length - 1; i >= 0; i--) {
    const m = items[i];
    if (m) push(m, { fn: -1, ty, ...(ctx.anon ? {} : {}) });
  }
}

function javaMember(n: Node, ctx: Ctx, st: State, push: Push): boolean {
  const ty = ctx.ty;
  const inInterface = ty >= 0 && st.types[ty]?.kind === 'interface';
  switch (n.type) {
    case 'constant_declaration': // interface constants
    case 'field_declaration': {
      if (ctx.anon) {
        // fields of an anonymous class are not members of the enclosing type; initializers run in the enclosing code
        for (const d of n.namedChildren)
          if (d?.type === 'variable_declarator')
            push(d.childForFieldName('value'), { fn: ctx.fn, ty: ctx.ty, anon: true });
        return true;
      }
      const { toks, vis } = javaMods(n);
      const type = javaType(n.childForFieldName('type'));
      for (const d of n.namedChildren) {
        if (d?.type !== 'variable_declarator') continue;
        const nm = nameOf(d.childForFieldName('name'));
        const value = d.childForFieldName('value');
        let t = type;
        if (nm && type === 'var' && value?.type === 'object_creation_expression')
          t = javaTypeName(value.childForFieldName('type'));
        if (nm && ty >= 0)
          st.addMember(ty, {
            name: nm,
            kind: 'field',
            vis: inInterface ? 'public' : vis,
            ...(toks.has('static') || inInterface ? { static: true } : {}),
            ...optType(t),
            line: line(d),
          });
        if (value) push(value, { fn: st.ctorOf(ty), ty });
      }
      return true;
    }
    case 'method_declaration':
    case 'constructor_declaration':
    case 'compact_constructor_declaration': {
      if (ctx.anon) {
        push(n.childForFieldName('body'), { fn: ctx.fn, ty: ctx.ty, anon: true });
        return true;
      }
      const name = st.declName(n.childForFieldName('name'));
      if (!name) return true;
      const { toks, vis } = javaMods(n);
      const body = n.childForFieldName('body');
      const isCtor = n.type !== 'method_declaration';
      const fn = st.addFn({
        name,
        ...(ty >= 0 ? { owner: ty } : {}),
        kind: isCtor ? 'ctor' : ty >= 0 ? 'method' : 'function',
        line: line(n),
        vis: inInterface ? 'public' : vis,
        ...(toks.has('static') ? { static: true } : {}),
        ...(toks.has('abstract') || (!body && !isCtor) ? { abstract: true } : {}),
        ...optRet(isCtor ? undefined : javaType(n.childForFieldName('type'))),
      });
      applyParams(st, fn, javaParams(n.childForFieldName('parameters'), st, fn));
      push(body, { fn, ty });
      return true;
    }
    case 'static_initializer':
    case 'block':
      if (ty >= 0 && ctx.fn === -1) {
        push(n, { fn: st.ctorOf(ty), ty });
        return true;
      }
      return false;
    case 'enum_constant': {
      const nm = nameOf(n.childForFieldName('name'));
      if (nm && ty >= 0) st.addMember(ty, { name: nm, kind: 'constant', line: line(n) });
      for (const c of n.namedChildren)
        if (c?.type === 'argument_list') push(c, { fn: st.ctorOf(ty), ty });
      return true;
    }
    default:
      return false;
  }
}

function javaCallee(
  n: Node,
  anon: boolean,
): { form: CallForm; name: string; recv?: string[]; recvType?: string } {
  const name = nameOf(n.childForFieldName('name'));
  if (!name) return { form: 'dynamic', name: '' };
  const obj = n.childForFieldName('object');
  if (!obj) return { form: 'bare', name };
  if (obj.type === 'super') return { form: 'member', name, recv: ['super'] };
  const recv = chainOf(obj, undefined, JAVA_MEMBER);
  // inside an anonymous class `this` is that class, which is not analyzed
  if (recv && anon && recv[0] === 'this') return { form: 'member', name };
  if (recv) {
    if (recv.includes('this') && recv[0] !== 'this') return { form: 'member', name };
    return { form: 'member', name, recv };
  }
  let o: Node | null = obj;
  while (o && o.type === 'parenthesized_expression') o = o.namedChild(0);
  if (o?.type === 'cast_expression') {
    const rt = receiverType(javaType(o.childForFieldName('type')));
    if (rt) return { form: 'member', name, recvType: rt };
  }
  if (o?.type === 'object_creation_expression') {
    const t = javaTypeName(o.childForFieldName('type'));
    if (t) return { form: 'member', name, recvType: t };
  }
  return { form: 'member', name };
}

function javaVisit(n: Node, ctx: Ctx, st: State, push: Push): void {
  switch (n.type) {
    case 'package_declaration': {
      const nm = nameOf(n.namedChild(0));
      if (nm) st.pkg = nm;
      return;
    }
    case 'import_declaration': {
      const ln = line(n);
      const isStatic = n.children.some((c) => c && !c.isNamed && c.type === 'static');
      const wildcard = n.namedChildren.some((c) => c?.type === 'asterisk');
      const id = n.namedChildren.find(
        (c) => c?.type === 'scoped_identifier' || c?.type === 'identifier',
      );
      const spec = dotted(id);
      if (!spec) return;
      if (wildcard)
        st.addBinding({
          local: '*',
          spec,
          name: '*',
          wildcard: true,
          ...(isStatic ? { isStatic } : {}),
          line: ln,
        });
      else if (isStatic) {
        const dot = spec.lastIndexOf('.');
        if (dot > 0)
          st.addBinding({
            local: spec.slice(dot + 1),
            spec: spec.slice(0, dot),
            name: spec.slice(dot + 1),
            isStatic: true,
            line: ln,
          });
      } else {
        const dot = spec.lastIndexOf('.');
        st.addBinding({ local: spec.slice(dot + 1), spec, name: '*', line: ln });
      }
      return;
    }
    case 'class_declaration':
    case 'interface_declaration':
    case 'enum_declaration':
    case 'record_declaration':
    case 'annotation_type_declaration':
      javaTypeDecl(n, ctx, st, push);
      return;
    case 'object_creation_expression': {
      const tn = javaTypeName(n.childForFieldName('type'));
      st.addCall({
        fn: ctx.fn,
        line: line(n),
        form: tn ? 'new' : 'dynamic',
        name: tn ?? '',
        argc: argCount(n.childForFieldName('arguments')),
      });
      const kids = n.namedChildren;
      for (let i = kids.length - 1; i >= 0; i--) {
        const c = kids[i];
        if (!c || c === n.childForFieldName('type')) continue;
        if (c.type === 'class_body') anonBody(c, ctx, st, push);
        else push(c, ctx);
      }
      return;
    }
    case 'method_invocation': {
      const callee = javaCallee(n, ctx.anon === true);
      st.addCall({
        fn: ctx.fn,
        line: line(n),
        ...callee,
        argc: argCount(n.childForFieldName('arguments')),
      });
      const obj = n.childForFieldName('object');
      if (obj && obj.type !== 'identifier' && obj.type !== 'this') push(obj, ctx);
      push(n.childForFieldName('arguments'), ctx);
      return;
    }
    case 'explicit_constructor_invocation': {
      const c = n.childForFieldName('constructor');
      if (c?.type === 'super')
        st.addCall({
          fn: ctx.fn,
          line: line(n),
          form: 'super',
          name: '',
          argc: argCount(n.childForFieldName('arguments')),
        });
      push(n.childForFieldName('arguments'), ctx);
      return;
    }
    case 'local_variable_declaration': {
      const declared = javaType(n.childForFieldName('type'));
      for (const d of n.namedChildren) {
        if (d?.type !== 'variable_declarator') continue;
        const nm = nameOf(d.childForFieldName('name'));
        const value = d.childForFieldName('value');
        let t = declared;
        if (declared === 'var')
          t =
            value?.type === 'object_creation_expression'
              ? javaTypeName(value.childForFieldName('type'))
              : undefined;
        if (nm) st.setLocal(ctx.fn, nm, t);
        push(value, ctx);
      }
      return;
    }
    case 'lambda_expression': {
      const params = n.childForFieldName('parameters');
      const names =
        params?.type === 'identifier'
          ? [params]
          : (params?.namedChildren ?? []).map((c) =>
              c?.type === 'formal_parameter' ? c.childForFieldName('name') : c,
            );
      for (const c of names) {
        const nm = c?.type === 'identifier' ? nameOf(c) : undefined;
        if (nm) st.setLocal(ctx.fn, nm, undefined);
      }
      break;
    }
    case 'catch_clause': {
      const p = n.namedChildren.find((c) => c?.type === 'catch_formal_parameter');
      const nm = nameOf(p?.childForFieldName('name'));
      if (nm) st.setLocal(ctx.fn, nm, undefined);
      break;
    }
    case 'enhanced_for_statement': {
      const nm = nameOf(n.childForFieldName('name'));
      const t = javaType(n.childForFieldName('type'));
      if (nm) st.setLocal(ctx.fn, nm, t && t !== 'var' ? t : undefined);
      push(n.childForFieldName('body'), ctx);
      push(n.childForFieldName('value'), ctx);
      return;
    }
    default:
      break;
  }
  if (ctx.ty >= 0 && javaMember(n, ctx, st, push)) return;
  descend(n, ctx, push, JAVA_SKIP);
}

// ==== entry =============================================================================================

/** Extract declarations, members, bindings and call sites. Never throws for odd trees (bounded, deadline-checked). */
export function extractSymbols(root: Node, grammar: Grammar): FileSymbols {
  const st = new State();
  const stack: { n: Node; ctx: Ctx }[] = [];
  const push: Push = (n, ctx) => {
    if (n) stack.push({ n, ctx });
  };
  const visit =
    grammar === 'python'
      ? (n: Node, ctx: Ctx) => pyVisit(n, ctx, st, push)
      : grammar === 'java'
        ? (n: Node, ctx: Ctx) => javaVisit(n, ctx, st, push)
        : (n: Node, ctx: Ctx) => jsVisit(n, ctx, st, push, grammar);
  // children are pushed in reverse so they pop in document order; the handlers push their own children
  stack.push({ n: root, ctx: BASE });
  let steps = 0;
  while (stack.length > 0) {
    const f = stack.pop()!;
    if ((++steps & 1023) === 0 && Date.now() > st.deadline) {
      st.incomplete = true;
      break;
    }
    if (steps > MAX_STEPS) {
      st.incomplete = true;
      break;
    }
    visit(f.n, f.ctx);
  }
  return st.finish();
}
