// The symbol index shared by analyze_calls and analyze_types: parsed declarations of every analyzed file,
// qualified names and stable ids, import-binding resolution (reusing the M4 resolvers) and type-reference
// resolution. Pure given its inputs (no filesystem access beyond the FsView, no clock except the deadline):
// everything is sorted by code unit, so output is deterministic.
import type { FsView } from '../imports/discover.ts';
import { cmp, dirOf } from '../imports/paths.ts';
import type { Resolution } from '../imports/reasons.ts';
import { JsResolver } from '../imports/resolve-js.ts';
import { PyResolver } from '../imports/resolve-py.ts';
import { familyOf, type Family, type Grammar } from '../parse/langs.ts';
import { receiverType } from '../parse/symbols.ts';
import type {
  FileSymbols,
  RawImport,
  SymBinding,
  SymFn,
  SymMember,
  SymType,
} from '../parse/types.ts';
import { text } from './ids.ts';
import type { SymbolSource } from './load.ts';

export interface FileInfo {
  idx: number;
  rel: string;
  grammar: Grammar;
  family: Family;
  syms: FileSymbols;
  /** The parse had syntax errors (the recovered tree was still analyzed). */
  syntaxError: boolean;
  typeQ: string[];
  fnQ: string[];
  typeId: string[];
  fnId: string[];
  topFn: Map<string, number[]>;
  topType: Map<string, number[]>;
  bindingByLocal: Map<string, SymBinding>;
  wildcards: SymBinding[];
}

export type Ent =
  | { k: 'type'; f: number; t: number }
  | { k: 'fn'; f: number; i: number }
  | { k: 'module'; f: number }
  | { k: 'ext'; name: string }
  | { k: 'amb'; n: number };

const MAX_DEPTH = 8;
const MAX_HIERARCHY = 200;
/** Star imports considered per file when looking a name up (each is a module resolution). */
const MAX_WILDCARDS = 64;

/** Unique ids within a file: duplicates (overloads, redefinitions) get the parameter count, then `#n`. */
function uniqueIds(base: string[], disambiguator: (i: number) => string): string[] {
  const groups = new Map<string, number[]>();
  base.forEach((q, i) => {
    const g = groups.get(q);
    if (g) g.push(i);
    else groups.set(q, [i]);
  });
  const out = new Array<string>(base.length);
  const used = new Set<string>();
  for (const [q, idxs] of groups) {
    if (idxs.length === 1) {
      out[idxs[0]!] = q;
      used.add(q);
    }
  }
  // `#n` suffixes resume where the last duplicate of the same id stopped (thousands of duplicates stay linear)
  const next = new Map<string, number>();
  for (const [q, idxs] of groups) {
    if (idxs.length === 1) continue;
    for (const i of idxs) {
      const base0 = `${q}${disambiguator(i)}`;
      let id = base0;
      if (used.has(id)) {
        let n = next.get(base0) ?? 2;
        id = `${base0}#${n}`;
        while (used.has(id)) id = `${base0}#${++n}`;
        next.set(base0, n + 1);
      }
      used.add(id);
      out[i] = id;
    }
  }
  return out;
}

export class SymbolIndex {
  readonly files: FileInfo[] = [];
  readonly byRel = new Map<string, number>();
  private readonly js: JsResolver;
  private readonly py: PyResolver;
  private readonly javaFq = new Map<string, { f: number; t: number }>();
  private readonly javaByPkg = new Map<string, Map<string, { f: number; t: number }[]>>();
  private readonly bindingCache = new Map<string, Ent | undefined>();
  private readonly nameCache = new Map<string, Ent | undefined>();
  private readonly hierarchyCache = new Map<
    string,
    { types: { f: number; t: number }[]; externals: string[] }
  >();
  private readonly moduleCache = new Map<string, Ent | undefined>();
  private readonly jsCache = new Map<string, Resolution>();
  /** Bindings that resolve to nothing the analyzer can see, keyed by file: used for external reporting. */
  deadlineAt: number;
  /** Resolution work stopped at the deadline. */
  timedOut = false;

  constructor(
    sources: SymbolSource[],
    fs: FsView,
    allFiles: string[],
    opts: { deadlineAt: number; pyPrefix?: readonly string[] },
  ) {
    this.deadlineAt = opts.deadlineAt;
    const usable = sources.filter((s) => s.parse?.symbols).sort((a, b) => cmp(a.rel, b.rel));
    for (const s of usable) {
      const syms = s.parse!.symbols!;
      const idx = this.files.length;
      // qualified names become ids: escape hostile characters once, here (escaping keeps names distinct)
      const typeQ = syms.types.map((_, i) => text(qualifiedType(syms.types, i), 400));
      const fnQ = syms.fns.map((f) =>
        text(
          f.owner !== undefined ? `${qualifiedType(syms.types, f.owner)}.${f.name}` : f.name,
          400,
        ),
      );
      const info: FileInfo = {
        idx,
        rel: s.rel,
        grammar: s.grammar,
        family: familyOf(s.grammar),
        syms,
        syntaxError: s.parse!.status === 'syntax-error',
        typeQ,
        fnQ,
        typeId: uniqueIds(typeQ, () => ''),
        fnId: uniqueIds(fnQ, (i) => `(${syms.fns[i]!.params.length})`),
        topFn: new Map(),
        topType: new Map(),
        bindingByLocal: new Map(),
        wildcards: [],
      };
      syms.fns.forEach((f, i) => {
        if (f.owner === undefined) push(info.topFn, f.name, i);
      });
      syms.types.forEach((t, i) => {
        if (t.outer === undefined) push(info.topType, t.name, i);
      });
      for (const b of syms.bindings) {
        if (b.wildcard) info.wildcards.push(b);
        else if (!info.bindingByLocal.has(b.local)) info.bindingByLocal.set(b.local, b);
      }
      this.files.push(info);
      this.byRel.set(s.rel, idx);
      if (info.family === 'java') this.indexJava(info);
    }
    this.js = new JsResolver(fs, allFiles);
    this.py = new PyResolver(
      fs,
      this.files.filter((f) => f.family === 'python').map((f) => f.rel),
      opts.pyPrefix ?? [],
    );
  }

  private indexJava(f: FileInfo): void {
    const pkg = f.syms.pkg ?? '';
    f.syms.types.forEach((_, t) => {
      const q = f.typeQ[t]!;
      const fq = pkg ? `${pkg}.${q}` : q;
      if (!this.javaFq.has(fq)) this.javaFq.set(fq, { f: f.idx, t });
      const simple = f.syms.types[t]!.name;
      let m = this.javaByPkg.get(pkg);
      if (!m) this.javaByPkg.set(pkg, (m = new Map()));
      const list = m.get(simple);
      const ent = { f: f.idx, t };
      if (list) list.push(ent);
      else m.set(simple, [ent]);
    });
  }

  expired(): boolean {
    if (!this.timedOut && Date.now() > this.deadlineAt) this.timedOut = true;
    return this.timedOut;
  }

  // ---- declarations -------------------------------------------------------------------------------------

  fnOf(f: number, i: number): SymFn {
    return this.files[f]!.syms.fns[i]!;
  }
  typeOf(f: number, t: number): SymType {
    return this.files[f]!.syms.types[t]!;
  }

  private methodIdx = new Map<
    number,
    { byName: Map<string, number[]>; ctors: Map<number, number[]> }
  >();
  private methodsOfFile(f: number): {
    byName: Map<string, number[]>;
    ctors: Map<number, number[]>;
  } {
    let m = this.methodIdx.get(f);
    if (m) return m;
    m = { byName: new Map(), ctors: new Map() };
    this.files[f]!.syms.fns.forEach((fn, i) => {
      if (fn.owner === undefined) return;
      if (fn.kind === 'ctor') push(m!.ctors, fn.owner, i);
      else push(m!.byName, `${fn.owner}\u0000${fn.name}`, i);
    });
    this.methodIdx.set(f, m);
    return m;
  }

  /** Methods (not constructors) of a type, by name. */
  ownMethods(f: number, t: number, name: string): number[] {
    return this.methodsOfFile(f).byName.get(`${t}\u0000${name}`) ?? [];
  }
  ctors(f: number, t: number): number[] {
    return this.methodsOfFile(f).ctors.get(t) ?? [];
  }

  // ---- bindings --------------------------------------------------------------------------------------------

  private resolveJs(from: FileInfo, spec: string): Resolution {
    const ts = from.grammar !== 'javascript';
    const key = `${dirOf(from.rel)}\u0000${ts ? 1 : 0}\u0000${spec}`;
    let r = this.jsCache.get(key);
    if (!r) {
      r = this.js.resolve(from.rel, spec, ts);
      if (this.jsCache.size < 100_000) this.jsCache.set(key, r);
    }
    return r;
  }

  /** The file a module specifier names (JS or Python), or an external package. */
  private moduleOf(from: FileInfo, spec: string, imp?: RawImport): Ent | undefined {
    if (imp) return this.moduleOfUncached(from, spec, imp);
    const key = `${from.idx}\u0000${spec}`;
    if (this.moduleCache.has(key)) return this.moduleCache.get(key);
    const e = this.moduleOfUncached(from, spec);
    if (this.moduleCache.size < 200_000) this.moduleCache.set(key, e);
    return e;
  }

  private moduleOfUncached(from: FileInfo, spec: string, imp?: RawImport): Ent | undefined {
    if (from.family === 'js') {
      const r = this.resolveJs(from, spec);
      if (r.kind === 'file') {
        const f = this.byRel.get(r.rel);
        return f === undefined ? undefined : { k: 'module', f };
      }
      if (r.kind === 'external') return { k: 'ext', name: r.name };
      return undefined;
    }
    if (from.family === 'python') {
      const raw: RawImport = imp ?? { spec, kind: 'static', typeOnly: false, line: 1 };
      for (const r of this.py.resolve(from.rel, raw)) {
        if (r.kind === 'file') {
          const f = this.byRel.get(r.rel);
          if (f !== undefined) return { k: 'module', f };
        } else if (r.kind === 'external') return { k: 'ext', name: r.name };
      }
      return undefined;
    }
    return undefined;
  }

  /** What an import binding refers to: a module, a declaration in a module, or an external package. */
  resolveBinding(from: FileInfo, b: SymBinding): Ent | undefined {
    if (from.family === 'java') return undefined;
    const key = `${from.idx}\u0000${b.local}\u0000${b.spec}\u0000${b.name}`;
    if (this.bindingCache.has(key)) return this.bindingCache.get(key);
    this.bindingCache.set(key, undefined);
    let ent: Ent | undefined;
    if (from.family === 'python' && b.name !== '*') {
      const imp: RawImport = {
        spec: b.spec,
        kind: 'static',
        typeOnly: false,
        line: b.line,
        names: [b.name],
      };
      const mod = this.moduleOf(from, b.spec, imp);
      if (mod?.k === 'module') {
        const found = this.lookupExport(mod.f, b.name, 0, new Set());
        if (found) ent = found;
        else if (this.isSubmoduleOf(mod.f, b.name)) ent = mod;
        else ent = undefined;
      } else ent = mod;
    } else {
      const mod = this.moduleOf(from, b.spec);
      if (mod?.k !== 'module') ent = mod;
      else if (b.name === '*') ent = mod;
      else if (b.name === 'default') ent = this.lookupDefault(mod.f);
      else ent = this.lookupExport(mod.f, b.name, 0, new Set());
    }
    this.bindingCache.set(key, ent);
    return ent;
  }

  private isSubmoduleOf(file: number, name: string): boolean {
    const rel = this.files[file]!.rel;
    const base = rel.slice(rel.lastIndexOf('/') + 1).replace(/\.py$/, '');
    if (base === name) return true;
    return base === '__init__' && dirOf(rel).endsWith(`/${name}`) ? true : dirOf(rel) === name;
  }

  private lookupDefault(file: number): Ent | undefined {
    const f = this.files[file]!;
    const name = f.syms.defaultName;
    if (name === undefined) return undefined;
    return this.lookupExport(file, name, 0, new Set());
  }

  /** A top-level declaration, following `export ... from` chains and Python re-imports. */
  lookupExport(file: number, name: string, depth: number, seen: Set<string>): Ent | undefined {
    const key = `${file}\u0000${name}`;
    if (depth > MAX_DEPTH || seen.has(key) || this.expired()) return undefined;
    seen.add(key);
    const f = this.files[file]!;
    const types = f.topType.get(name);
    const fns = f.topFn.get(name);
    if (types && types.length > 0)
      return types.length === 1
        ? { k: 'type', f: file, t: types[0]! }
        : { k: 'amb', n: types.length };
    if (fns && fns.length > 0)
      return fns.length === 1 ? { k: 'fn', f: file, i: fns[0]! } : { k: 'amb', n: fns.length };
    for (const r of f.syms.reexports) {
      const names = r.names;
      if (names === '*') continue;
      for (const n of names) {
        if (n.to !== name) continue;
        const mod = this.moduleOf(f, r.spec);
        if (mod?.k === 'module') {
          if (n.from === '*') return mod;
          const hit =
            n.from === 'default'
              ? this.lookupDefault(mod.f)
              : this.lookupExport(mod.f, n.from, depth + 1, seen);
          if (hit) return hit;
        } else if (mod) return mod;
      }
    }
    const local = f.bindingByLocal.get(name);
    if (local && f.family === 'python') {
      const hit = this.resolveBinding(f, local);
      if (hit) return hit;
    }
    for (const r of f.syms.reexports) {
      if (r.names !== '*') continue;
      const mod = this.moduleOf(f, r.spec);
      if (mod?.k !== 'module') continue;
      const hit = this.lookupExport(mod.f, name, depth + 1, seen);
      if (hit) return hit;
    }
    if (f.family === 'python') {
      for (const w of f.wildcards.slice(0, MAX_WILDCARDS)) {
        const mod = this.moduleOf(f, w.spec);
        if (mod?.k !== 'module') continue;
        const hit = this.lookupExport(mod.f, name, depth + 1, seen);
        if (hit) return hit;
      }
    }
    return undefined;
  }

  // ---- names -------------------------------------------------------------------------------------------------

  /**
   * Resolve a name as written (`Foo`, `ns.Foo`, `a.b.Foo`) from a file to a declaration: same-file top-level,
   * import binding, wildcard. Returns an `ext` entity when the head is bound to an external package.
   */
  resolveName(f: FileInfo, ref: string, want: 'type' | 'fn' | 'any'): Ent | undefined {
    const key = `${f.idx}\u0000${want}\u0000${ref}`;
    if (this.nameCache.has(key)) return this.nameCache.get(key);
    const e = this.resolveNameUncached(f, ref, want);
    if (this.nameCache.size < 500_000) this.nameCache.set(key, e);
    return e;
  }

  private resolveNameUncached(
    f: FileInfo,
    ref: string,
    want: 'type' | 'fn' | 'any',
  ): Ent | undefined {
    if (f.family === 'java') return this.resolveJavaName(f, ref);
    const segs = ref.split('.');
    // local declaration (single segment)
    if (segs.length === 1) {
      const local = this.localDecl(f, segs[0]!, want);
      if (local) return local;
    }
    // longest bound prefix (Python `import a.b.c` binds the dotted name)
    for (let k = segs.length; k >= 1; k--) {
      const head = segs.slice(0, k).join('.');
      const b = f.bindingByLocal.get(head);
      if (!b) continue;
      let ent = this.resolveBinding(f, b);
      for (let i = k; i < segs.length && ent; i++) {
        if (ent.k === 'module') ent = this.lookupExport(ent.f, segs[i]!, 0, new Set());
        else if (ent.k === 'type') {
          // `Outer.Inner` through a class
          const inner = this.files[ent.f]!.syms.types.findIndex(
            (t) => t.outer === (ent as { t: number }).t && t.name === segs[i],
          );
          ent = inner >= 0 ? { k: 'type', f: ent.f, t: inner } : undefined;
        } else break;
      }
      return ent;
    }
    if (segs.length === 1 && f.wildcards.length > 0) {
      for (const w of f.wildcards.slice(0, MAX_WILDCARDS)) {
        const mod = this.moduleOf(f, w.spec);
        if (mod?.k !== 'module') continue;
        const hit = this.lookupExport(mod.f, segs[0]!, 0, new Set());
        if (hit) return hit;
      }
    }
    return undefined;
  }

  private localDecl(f: FileInfo, name: string, want: 'type' | 'fn' | 'any'): Ent | undefined {
    const types = f.topType.get(name);
    const fns = f.topFn.get(name);
    const order: ('type' | 'fn')[] = want === 'fn' ? ['fn', 'type'] : ['type', 'fn'];
    for (const w of order) {
      if (want !== 'any' && w !== want && !(want === 'fn' && w === 'type')) continue;
      const list = w === 'type' ? types : fns;
      if (list && list.length > 0)
        return list.length === 1
          ? w === 'type'
            ? { k: 'type', f: f.idx, t: list[0]! }
            : { k: 'fn', f: f.idx, i: list[0]! }
          : { k: 'amb', n: list.length };
    }
    return undefined;
  }

  // ---- Java --------------------------------------------------------------------------------------------------

  private resolveJavaName(f: FileInfo, ref: string): Ent | undefined {
    const segs = ref.split('.');
    const head = segs[0]!;
    // types declared in this file (nested types by simple or qualified name)
    const qualified = f.typeQ.indexOf(ref);
    if (qualified >= 0) return { k: 'type', f: f.idx, t: qualified };
    const own = f.syms.types.flatMap((t, i) => (t.name === head ? [i] : []));
    if (own.length > 0) {
      const top = own.filter((i) => f.syms.types[i]!.outer === undefined);
      const pick = top.length > 0 ? top : own;
      if (pick.length === 1)
        return this.descendJava({ k: 'type', f: f.idx, t: pick[0]! }, segs.slice(1));
      return { k: 'amb', n: pick.length };
    }
    // single-type import
    const b = f.bindingByLocal.get(head);
    if (b && !b.isStatic) {
      const hit = this.javaFq.get(b.spec);
      if (hit) return this.descendJava({ k: 'type', f: hit.f, t: hit.t }, segs.slice(1));
      return { k: 'ext', name: javaExternal(b.spec) };
    }
    // fully qualified reference
    if (segs.length > 1) {
      for (let k = segs.length; k >= 1; k--) {
        const hit = this.javaFq.get(segs.slice(0, k).join('.'));
        if (hit) return this.descendJava({ k: 'type', f: hit.f, t: hit.t }, segs.slice(k));
      }
    }
    // same package, then wildcard imports
    const inPackage = this.javaTopLevel(f.syms.pkg ?? '', head);
    if (inPackage.length > 0) {
      if (inPackage.length === 1)
        return this.descendJava({ k: 'type', ...inPackage[0]! }, segs.slice(1));
      return { k: 'amb', n: inPackage.length };
    }
    // wildcard imports: the same simple name in two imported packages is ambiguous
    const wild: { f: number; t: number }[] = [];
    for (const w of f.wildcards.filter((x) => !x.isStatic).slice(0, MAX_WILDCARDS))
      wild.push(...this.javaTopLevel(w.spec, head));
    if (wild.length === 1) return this.descendJava({ k: 'type', ...wild[0]! }, segs.slice(1));
    if (wild.length > 1) return { k: 'amb', n: wild.length };
    return undefined;
  }

  /** Top-level types named `name` in a package (any type when only nested ones match). */
  private javaTopLevel(pkg: string, name: string): { f: number; t: number }[] {
    const list = this.javaByPkg.get(pkg)?.get(name) ?? [];
    const top = list.filter((e) => this.typeOf(e.f, e.t).outer === undefined);
    return top.length > 0 ? top : list;
  }

  private descendJava(ent: Ent, rest: string[]): Ent | undefined {
    let cur: Ent | undefined = ent;
    for (const s of rest) {
      if (cur?.k !== 'type') return undefined;
      const c: { f: number; t: number } = cur;
      const i = this.files[c.f]!.syms.types.findIndex((t) => t.outer === c.t && t.name === s);
      cur = i >= 0 ? { k: 'type', f: c.f, t: i } : undefined;
    }
    return cur;
  }

  /** A static import (`import static p.U.helper`): the method `helper` of class `p.U`, or wildcard members. */
  resolveStaticImport(f: FileInfo, name: string): Ent[] {
    const out: Ent[] = [];
    const tryClass = (spec: string, member: string | null): void => {
      const hit = this.javaFq.get(spec);
      if (!hit) return;
      for (const i of this.ownMethods(hit.f, hit.t, member ?? name))
        out.push({ k: 'fn', f: hit.f, i });
    };
    const b = f.bindingByLocal.get(name);
    if (b?.isStatic) tryClass(b.spec, b.name);
    if (out.length === 0) for (const w of f.wildcards) if (w.isStatic) tryClass(w.spec, null);
    return out;
  }

  // ---- hierarchy ---------------------------------------------------------------------------------------------

  /** Base types (`extends` then `implements`) of a type that resolve to analyzed types; externals are reported. */
  basesOf(
    f: number,
    t: number,
    withImpls = true,
  ): { types: { f: number; t: number }[]; externals: string[] } {
    const info = this.files[f]!;
    const ty = info.syms.types[t]!;
    const types: { f: number; t: number }[] = [];
    const externals: string[] = [];
    for (const refs of withImpls ? [ty.bases, ty.impls] : [ty.bases]) {
      for (const ref of refs) {
        const e = this.resolveName(info, ref, 'type');
        if (e?.k === 'type') types.push({ f: e.f, t: e.t });
        else if (e?.k === 'ext') externals.push(e.name);
        else externals.push(`?${ref}`);
      }
    }
    return { types, externals };
  }

  /** The type and its ancestors, nearest first (breadth first), bounded. */
  hierarchy(f: number, t: number): { types: { f: number; t: number }[]; externals: string[] } {
    const ck = `${f}:${t}`;
    const cached = this.hierarchyCache.get(ck);
    if (cached) return cached;
    const h = this.hierarchyUncached(f, t);
    if (this.hierarchyCache.size < 200_000) this.hierarchyCache.set(ck, h);
    return h;
  }

  private hierarchyUncached(
    f: number,
    t: number,
  ): { types: { f: number; t: number }[]; externals: string[] } {
    const out: { f: number; t: number }[] = [];
    const externals: string[] = [];
    const seen = new Set<string>();
    const queue = [{ f, t }];
    for (let head = 0; head < queue.length && out.length < MAX_HIERARCHY; head++) {
      const cur = queue[head]!;
      const key = `${cur.f}:${cur.t}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cur);
      const b = this.basesOf(cur.f, cur.t);
      for (const x of b.types) queue.push(x);
      for (const x of b.externals) externals.push(x);
    }
    return { types: out, externals };
  }

  /** Methods named `name` on a type or its nearest ancestor that declares it. */
  findMethods(
    f: number,
    t: number,
    name: string,
  ): { fns: { f: number; i: number }[]; externals: string[] } {
    const h = this.hierarchy(f, t);
    for (const ty of h.types) {
      const own = this.ownMethods(ty.f, ty.t, name);
      if (own.length > 0) return { fns: own.map((i) => ({ f: ty.f, i })), externals: h.externals };
    }
    return { fns: [], externals: h.externals };
  }

  /** The declared type of a field on a type or its ancestors, resolved to a type entity. */
  fieldType(f: number, t: number, name: string): Ent | undefined {
    const h = this.hierarchy(f, t);
    for (const ty of h.types) {
      const m = this.typeOf(ty.f, ty.t).members.find(
        (x: SymMember) => x.name === name && x.kind === 'field',
      );
      if (!m) continue;
      return this.entOfTypeText(this.files[ty.f]!, m.type);
    }
    return undefined;
  }

  /** A declared or constructed type text (`Repo`, `Repo | null`, `Optional[Repo]`) as an entity. */
  entOfTypeText(f: FileInfo, text: string | undefined): Ent | undefined {
    const r = receiverType(text);
    if (!r) return undefined;
    const e = this.resolveName(f, r, 'type');
    // only types (and external packages) can be the type of a value; a function or module cannot
    return e && (e.k === 'type' || e.k === 'ext' || e.k === 'amb') ? e : undefined;
  }
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V): void {
  const l = m.get(k);
  if (l) l.push(v);
  else m.set(k, [v]);
}

function qualifiedType(types: SymType[], i: number): string {
  const parts: string[] = [];
  let cur: number | undefined = i;
  for (let n = 0; n < 32 && cur !== undefined; n++) {
    const t: SymType | undefined = types[cur];
    if (!t) break;
    parts.push(t.name);
    cur = t.outer;
  }
  return parts.reverse().join('.');
}

/** A Java import that is not in the analyzed set: the package it comes from (first two segments). */
export function javaExternal(spec: string): string {
  const segs = spec.split('.');
  if (segs[0] === 'java' || segs[0] === 'javax') return 'jdk';
  return segs.slice(0, Math.min(2, segs.length)).join('.');
}
