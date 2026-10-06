// Black-box tests for analyze_calls. Every expectation is derived by hand from docs/knowledge/spec/analyze_calls.md
// (never from running the tool). Places where the spec is silent are marked SPEC-GAP and use the most natural reading.
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import type { Graph } from '../../src/ir/schema.ts';
import { edgeKeys, makeRepo, runCalls, short, type Fixture } from '../helpers/m7b.ts';

type Over = Parameters<typeof runCalls>[1];

const fxs: Fixture[] = [];
afterEach(() => {
  while (fxs.length > 0) fxs.pop()!.cleanup();
});

/** Joins lines into a file body (keeps exact indentation). */
const L = (...lines: string[]): string => lines.join('\n') + '\n';
const S = (a: string[]): string[] => [...a].sort();

async function run(files: Record<string, string>, over: Over = {}) {
  const fx = makeRepo(files, 'bbc-');
  fxs.push(fx);
  return runCalls(fx, over);
}

const ek = (g: Graph): string[] => short(edgeKeys(g));
const node = (g: Graph, id: string) => g.nodes.find((n) => n.id === id);
const edge = (g: Graph, s: string, t: string) =>
  g.edges.find((e) => e.source === s && e.target === t);
const nodeIds = (g: Graph): string[] => g.nodes.map((n) => n.id.replace(/^fn:/, '')).sort();
/** Edge keys written with node labels instead of ids. */
const lab = (g: Graph): string[] => {
  const m = new Map(g.nodes.map((n) => [n.id, n.label]));
  return g.edges.map((e) => `${m.get(e.source)}>${m.get(e.target)}`).sort();
};
const fromSource = (keys: string[], prefix: string): string[] =>
  keys.filter((k) => k.startsWith(prefix));

// ============================================================================================================
// TypeScript
// ============================================================================================================
describe('TypeScript resolution', () => {
  it('resolves bare calls through named, default, namespace, relative and barrel (export *) imports', async () => {
    const { graph } = await run({
      'src/b.ts': L(
        'export function f() { return 1; }',
        'export function deeper() { return 2; }',
        'export default function () { return 3; }',
      ),
      'src/lib/impl.ts': L('export function deep() {}', 'export function deepest() {}'),
      'src/lib/index.ts': L("export * from './impl';"),
      'src/lib/named.ts': L("export { deepest } from './impl';"),
      'src/a.ts': L(
        "import { f } from './b';",
        "import dflt from './b';",
        "import { f as g } from './b';",
        "import * as ns from './b';",
        "import { deep } from './lib';",
        "import { deepest } from './lib/named';",
        'export function run() { f(); dflt(); ns.deeper(); deep(); deepest(); }',
        'export function viaAlias() { g(); }',
      ),
    });
    const keys = ek(graph);
    expect(keys.filter((k) => !k.startsWith('src/a.ts#viaAlias'))).toEqual(
      S([
        'src/a.ts#run>src/b.ts#f',
        'src/a.ts#run>src/b.ts#default',
        'src/a.ts#run>src/b.ts#deeper',
        'src/a.ts#run>src/lib/impl.ts#deep',
        'src/a.ts#run>src/lib/impl.ts#deepest',
      ]),
    );
    // SPEC-GAP: the spec does not say how an `import { f as g }` alias resolves; most natural reading: to f.
    expect.soft(keys).toContain('src/a.ts#viaAlias>src/b.ts#f');
  });

  it('resolves this/super calls, inherited methods across files and interface dispatch', async () => {
    const { graph } = await run({
      'base.ts': L(
        'export class Base {',
        '  m() {}',
        '  n() {}',
        '}',
        'export interface Store { put(a: number): void }',
      ),
      'child.ts': L(
        "import { Base, Store } from './base';",
        'export class Child extends Base implements Store {',
        '  own() {}',
        '  put(a: number) {}',
        '  go() { this.m(); super.n(); this.own(); }',
        '}',
        'export class Grand extends Child {',
        '  deep() { this.m(); this.put(1); }',
        '}',
        'export function use(s: Store, c: Child) { s.put(1); c.put(2); }',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'child.ts#Child.go>base.ts#Base.m',
        'child.ts#Child.go>base.ts#Base.n',
        'child.ts#Child.go>child.ts#Child.own',
        'child.ts#Grand.deep>base.ts#Base.m',
        'child.ts#Grand.deep>child.ts#Child.put',
        'child.ts#use>base.ts#Store.put',
        'child.ts#use>child.ts#Child.put',
      ]),
    );
    const put = node(graph, 'fn:base.ts#Store.put')!;
    expect(put.kind).toBe('method');
    expect(put.attrs.abstract).toBe(true);
  });

  it('follows typed parameters, constructor parameter properties, typed fields, unions and typed locals', async () => {
    const { graph, result } = await run({
      'repo.ts': L('export class Repo {', '  save() {}', '}'),
      's.ts': L(
        "import { Repo } from './repo';",
        'export class S {',
        '  private inner: Repo;',
        '  constructor(private repo: Repo, public readonly other: Repo) {',
        '    this.inner = repo;',
        '  }',
        '  a() { this.repo.save(); }',
        '  b() { this.other.save(); }',
        '  c() { this.inner.save(); }',
        '}',
        'export function p(r: Repo | null, q: Repo | undefined) { r.save(); q?.save(); }',
        'export function l() { const x: Repo = make(); x.save(); }',
        'function make(): Repo { return new Repo(); }',
        // arrays, any and primitives do not count as the type
        'export function bad(a: Repo[], b: any, c: number) { a.save(); b.save(); }',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        's.ts#S.a>repo.ts#Repo.save',
        's.ts#S.b>repo.ts#Repo.save',
        's.ts#S.c>repo.ts#Repo.save',
        's.ts#p>repo.ts#Repo.save',
        's.ts#l>repo.ts#Repo.save',
        's.ts#l>s.ts#make',
        's.ts#make>repo.ts#Repo',
        's.ts#bad>unresolved:dynamic-receiver:save',
      ]),
    );
    expect(edge(graph, 'fn:s.ts#p', 'fn:repo.ts#Repo.save')?.attrs.count).toBe(2);
    expect(edge(graph, 'fn:s.ts#bad', 'unresolved:dynamic-receiver:save')?.attrs.count).toBe(2);
    expect(result.summary.callSites.unresolved).toBe(2);
  });

  it('builds constructions with and without an explicit constructor, static calls and node attributes', async () => {
    const { graph } = await run({
      'k.ts': L(
        'export class WithCtor {', // 1
        '  constructor(x: number) {}', // 2
        '}', // 3
        'export class NoCtor {}', // 4
        'export class U {', // 5
        '  static h() {}', // 6
        '}', // 7
        'export function mk() { new WithCtor(1); new NoCtor(); U.h(); }', // 8
      ),
    });
    expect(ek(graph)).toEqual(
      S(['k.ts#mk>k.ts#WithCtor.constructor', 'k.ts#mk>k.ts#NoCtor', 'k.ts#mk>k.ts#U.h']),
    );
    expect(node(graph, 'fn:k.ts#WithCtor.constructor')).toMatchObject({
      kind: 'constructor',
      label: 'WithCtor.constructor',
      attrs: { line: 2, file: 'k.ts', language: 'TypeScript' },
    });
    expect(node(graph, 'ctor:k.ts#NoCtor')?.kind).toBe('class');
    expect(node(graph, 'fn:k.ts#U.h')).toMatchObject({
      kind: 'method',
      attrs: { static: true, line: 6, file: 'k.ts', language: 'TypeScript' },
    });
    const mk = node(graph, 'fn:k.ts#mk')!;
    expect(mk.kind).toBe('function');
    expect(mk.attrs.line).toBe(8);
    expect(mk.attrs.static).toBeUndefined();
  });

  it('skips nested-function calls and builtins (counted), but a declared name shadows a builtin', async () => {
    const { graph, result } = await run({
      'a.ts': L(
        'export function outer() {',
        '  function inner() { helper(); }',
        '  inner();',
        '  console.log(1);',
        '  Math.max(1, 2);',
        '  JSON.stringify({});',
        '}',
        'function helper() {}',
      ),
      'b.ts': L(
        'function parseInt(s: string) { return 1; }',
        "export function g() { parseInt('1'); }",
      ),
      // SPEC-GAP/disagreement candidate: a const-bound arrow inside a function is a "nested function" (arrow functions
      // inside a function are listed as nested); calling it by name should count as nested, not not-found
      'c.ts': L('export function w() {', '  const arrow = () => 1;', '  arrow();', '}'),
    });
    expect(fromSource(ek(graph), 'a.ts')).toEqual(['a.ts#outer>a.ts#helper']);
    expect(edge(graph, 'fn:a.ts#outer', 'fn:a.ts#helper')?.attrs.count).toBe(1);
    expect(ek(graph).filter((k) => k.startsWith('b.ts'))).toEqual(['b.ts#g>b.ts#parseInt']);
    expect(
      nodeIds(graph).filter((i) => !i.startsWith('c.ts') && !i.startsWith('unresolved')),
    ).toEqual(S(['a.ts#outer', 'a.ts#helper', 'b.ts#g', 'b.ts#parseInt']));
    expect(result.summary.callSites).toMatchObject({
      resolved: 2,
      skipped: { builtin: 3 },
    });
    expect(result.summary.callSites.skipped.nested).toBeGreaterThanOrEqual(1);
    expect.soft(ek(graph).filter((k) => k.startsWith('c.ts'))).toEqual([]);
    expect.soft(result.summary.callSites.skipped.nested).toBe(2);
  });

  it('puts module-level calls on a (module) node, created only when a call is drawn', async () => {
    const { graph } = await run({
      'a.ts': L('setup();', 'console.log(1);', 'function setup() {}'),
      'b.ts': L('console.log(2);', 'export function q() {}'),
    });
    expect(ek(graph)).toEqual(['a.ts#(module)>a.ts#setup']);
    const m = node(graph, 'fn:a.ts#(module)')!;
    expect(m.kind).toBe('module');
    expect(m.label).toBe('(module)');
    expect(m.attrs.line).toBeUndefined();
    expect(m.group).toBe('file:a.ts');
    expect(node(graph, 'fn:b.ts#(module)')).toBeUndefined();
  });

  it('owns field-initializer calls by the constructor (explicit or synthetic); arrow fields are methods; accessors', async () => {
    const { graph } = await run({
      'a.ts': L(
        'export class A {',
        '  x = make();',
        '  constructor() { this.y(); }',
        '  y() {}',
        '}',
        'export class B {',
        '  z = make();',
        '}',
        'export class C {',
        '  h = () => make();',
        '  run() { this.h(); }',
        '}',
        'export class D {',
        '  get v() { return make(); }',
        '  set v(x: number) { store(x); }',
        '}',
        'function make() { return 1; }',
        'function store(x: number) {}',
      ),
    });
    const keys = lab(graph);
    expect(keys.filter((k) => /^[AC]\./.test(k))).toEqual(
      S(['A.constructor>A.y', 'A.constructor>make', 'C.h>make', 'C.run>C.h']),
    );
    expect(node(graph, 'fn:a.ts#C.h')?.kind).toBe('method');
    expect(node(graph, 'fn:a.ts#C.h')?.group).toBe('class:a.ts#C');
    // the synthetic constructor of B owns the initializer call (SPEC-GAP: its id/label are not specified exactly)
    const bCtor = graph.nodes.find(
      (n) => n.kind === 'constructor' && (n.label ?? '').startsWith('B.'),
    );
    expect(bCtor).toBeDefined();
    expect(edge(graph, bCtor!.id, 'fn:a.ts#make')).toBeDefined();
    // SPEC-GAP: accessors are not mentioned; natural reading: two method nodes named D.v (ids disambiguated)
    expect.soft(keys.filter((k) => k.startsWith('D.v'))).toEqual(['D.v>make', 'D.v>store']);
  });

  it('handles async and generator functions; decorators are not call sites', async () => {
    const { graph, result } = await run({
      'a.ts': L(
        'function dec(): any { return () => {}; }',
        '@dec()',
        'class A {',
        '  @dec() m() { real(); }',
        '  async n() { await real(); }',
        '}',
        'export async function f() { await g(); }',
        'export function* gen() { yield h(); }',
        'async function g() {}',
        'function h() { return 1; }',
        'function real() {}',
      ),
    });
    expect(ek(graph)).toEqual(
      S(['a.ts#A.m>a.ts#real', 'a.ts#A.n>a.ts#real', 'a.ts#f>a.ts#g', 'a.ts#gen>a.ts#h']),
    );
    expect(result.summary.callSites.total).toBe(4);
  });

  it('uses the type of casts and constructions as receiver; optional chaining; computed callees', async () => {
    const { graph, result } = await run({
      'a.ts': L(
        'export class Foo { m() {} }',
        'function k() { return () => 1; }',
        'export function f(x: unknown, a: any, r: Foo | undefined) {',
        '  (x as Foo).m();',
        '  new Foo().m();',
        '  r?.m();',
        '  k()();',
        "  a['b']();",
        "  a['c']();",
        '}',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'a.ts#f>a.ts#Foo.m',
        'a.ts#f>a.ts#Foo',
        'a.ts#f>a.ts#k',
        'a.ts#f>unresolved:computed-callee:',
      ]),
    );
    expect(edge(graph, 'fn:a.ts#f', 'fn:a.ts#Foo.m')?.attrs.count).toBe(3);
    const sink = edge(graph, 'fn:a.ts#f', 'unresolved:computed-callee:')!;
    expect(sink.attrs.count).toBe(3);
    expect(sink.attrs.callee).toBeUndefined();
    expect(sink).toMatchObject({ unresolved: true, reason: 'computed-callee' });
    expect(node(graph, 'unresolved:computed-callee:')).toMatchObject({
      label: '(computed)',
      kind: 'unresolved',
      reason: 'computed-callee',
    });
    expect(result.summary.callSites).toMatchObject({ total: 8, resolved: 5, unresolved: 3 });
  });

  it('emits exactly one reason code per unresolved sink with its exact id, plus external packages', async () => {
    const { graph, result } = await run({
      'a.ts': L(
        "import { fp } from 'lodash/fp';",
        "import * as nodefs from 'node:fs';",
        "import { Base } from 'ext-lib';",
        'export function f(o: any) {',
        '  missing();',
        '  o.go();',
        '  fp.map();',
        "  nodefs.readFileSync('x');",
        '}',
        'export class A extends Base {',
        '  m() { this.foo(); }',
        '}',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'a.ts#f>unresolved:not-found:missing',
        'a.ts#f>unresolved:dynamic-receiver:go',
        'a.ts#f>ext:lodash',
        'a.ts#f>ext:node:fs',
        'a.ts#A.m>ext:ext-lib',
      ]),
    );
    for (const e of graph.edges) expect(e.unresolved, `${e.source}>${e.target}`).toBe(true);
    expect(edge(graph, 'fn:a.ts#f', 'ext:lodash')).toMatchObject({ reason: 'external-package' });
    expect(node(graph, 'ext:node:fs')).toMatchObject({
      kind: 'external',
      unresolved: true,
      reason: 'external-package',
    });
    expect(node(graph, 'unresolved:not-found:missing')).toMatchObject({
      kind: 'unresolved',
      label: '?missing',
      unresolved: true,
      reason: 'not-found',
    });
    expect(edge(graph, 'fn:a.ts#f', 'unresolved:not-found:missing')?.attrs.callee).toBe('missing');
    // SPEC-GAP: callee attr of a member call (`o.go()`): spec says "callee name"; natural reading `go` (same as the sink id)
    expect
      .soft(edge(graph, 'fn:a.ts#f', 'unresolved:dynamic-receiver:go')?.attrs.callee)
      .toBe('go');
    expect(result.summary.callSites).toMatchObject({ total: 5, external: 3, unresolved: 2 });
    expect(result.summary.externals).toBe(3);
    expect(result.summary.unresolved.byReason).toMatchObject({
      'not-found': 1,
      'dynamic-receiver': 1,
      'external-package': 3,
    });
  });

  it('shares one sink per (reason, callee name) across all callers', async () => {
    const { graph } = await run({
      'a.ts': L(
        'export function a() { missing(); }',
        'export function b() { missing(); missing(); }',
        'export function c(o: any) { o.missing(); }',
      ),
    });
    expect(nodeIds(graph)).toEqual(
      S([
        'a.ts#a',
        'a.ts#b',
        'a.ts#c',
        'unresolved:not-found:missing',
        'unresolved:dynamic-receiver:missing',
      ]),
    );
    expect(ek(graph)).toEqual(
      S([
        'a.ts#a>unresolved:not-found:missing',
        'a.ts#b>unresolved:not-found:missing',
        'a.ts#c>unresolved:dynamic-receiver:missing',
      ]),
    );
    expect(edge(graph, 'fn:a.ts#b', 'unresolved:not-found:missing')?.attrs.count).toBe(2);
  });

  it('merges call sites into one edge with count and the smallest line; recursion is a self edge', async () => {
    const { graph } = await run({
      'a.ts': L(
        'export function f() {', // 1
        '  g();', // 2
        '  missing();', // 3
        '  g();', // 4
        '}', // 5
        'function g() {}', // 6
        'function r() { r(); }', // 7
      ),
    });
    expect(edge(graph, 'fn:a.ts#f', 'fn:a.ts#g')?.attrs).toMatchObject({ count: 2, line: 2 });
    expect(edge(graph, 'fn:a.ts#f', 'unresolved:not-found:missing')?.attrs).toMatchObject({
      count: 1,
      line: 3,
    });
    expect(edge(graph, 'fn:a.ts#r', 'fn:a.ts#r')?.attrs).toMatchObject({ count: 1, line: 7 });
    expect(node(graph, 'fn:a.ts#g')?.attrs.line).toBe(6);
    expect(node(graph, 'fn:a.ts#f')?.attrs.line).toBe(1);
  });

  it('groups: file groups only for files holding nodes, class groups nested in the file group', async () => {
    const { graph } = await run({
      'a.ts': L(
        "import { ext } from 'pkg';",
        'export class K {',
        '  m() { ext(); }',
        '}',
        'export function top() { missing(); }',
      ),
      'types.ts': L('export type T = number;', 'export interface I { x: number }'),
    });
    expect(graph.groups.map((g) => g.id)).toEqual(['file:a.ts', 'class:a.ts#K']);
    expect(graph.groups.find((g) => g.id === 'file:a.ts')?.label).toBe('a.ts');
    expect(graph.groups.find((g) => g.id === 'class:a.ts#K')?.parent).toBe('file:a.ts');
    expect(node(graph, 'fn:a.ts#K.m')?.group).toBe('class:a.ts#K');
    expect(node(graph, 'fn:a.ts#top')?.group).toBe('file:a.ts');
    expect(node(graph, 'ext:pkg')?.group).toBeUndefined();
    expect(node(graph, 'unresolved:not-found:missing')?.group).toBeUndefined();
  });
});

// ============================================================================================================
// Python
// ============================================================================================================
describe('Python resolution', () => {
  it('resolves from-imports and dotted/aliased module imports', async () => {
    const { graph } = await run({
      'pkg/__init__.py': '',
      'pkg/a.py': L('def f():', '    pass'),
      'pkg/sub/__init__.py': '',
      'pkg/sub/b.py': L('def g():', '    pass'),
      'main.py': L(
        'from pkg.a import f',
        'import pkg.sub.b',
        'import pkg.a as alias',
        '',
        'def run():',
        '    f()',
        '    pkg.sub.b.g()',
        '    alias.f()',
      ),
    });
    expect(ek(graph)).toEqual(S(['main.py#run>pkg/a.py#f', 'main.py#run>pkg/sub/b.py#g']));
    // SPEC-GAP: `import x as y` aliasing is not spelled out; natural reading: y.f() is a module-qualified call
    expect.soft(edge(graph, 'fn:main.py#run', 'fn:pkg/a.py#f')?.attrs.count).toBe(2);
    expect(node(graph, 'fn:main.py#run')?.attrs.language).toBe('Python');
  });

  it('resolves relative imports, __init__ re-exports and star imports', async () => {
    const { graph } = await run({
      'pkg/__init__.py': L('from .a import f'),
      'pkg/a.py': L('def f():', '    pass'),
      'pkg/b.py': L('def h():', '    pass'),
      'pkg/c.py': L('from . import b', 'from .b import h', '', 'def x():', '    b.h()', '    h()'),
      'pkg/sub/__init__.py': '',
      'pkg/sub/d.py': L('from ..b import h', '', 'def y():', '    h()'),
      'main.py': L('from pkg import f', '', 'def run():', '    f()'),
      'star.py': L('from pkg.a import *', '', 'def run2():', '    f()'),
    });
    expect(ek(graph)).toEqual(
      S([
        'pkg/c.py#x>pkg/b.py#h',
        'pkg/sub/d.py#y>pkg/b.py#h',
        'main.py#run>pkg/a.py#f',
        'star.py#run2>pkg/a.py#f',
      ]),
    );
    expect(edge(graph, 'fn:pkg/c.py#x', 'fn:pkg/b.py#h')?.attrs.count).toBe(2);
  });

  it('resolves self/cls calls to inherited methods and super().m() to the base', async () => {
    const { graph } = await run({
      'app/__init__.py': '',
      'app/base.py': L(
        'class A:',
        '    def m(self):',
        '        pass',
        '',
        '    @classmethod',
        '    def make(cls):',
        '        pass',
      ),
      'app/child.py': L(
        'from .base import A',
        '',
        '',
        'class B(A):',
        '    def own(self):',
        '        pass',
        '',
        '    def go(self):',
        '        self.m()',
        '        self.own()',
        '        super().m()',
        '',
        '    @classmethod',
        '    def build(cls):',
        '        cls.make()',
        '        cls.last()',
        '',
        '    @classmethod',
        '    def last(cls):',
        '        pass',
      ),
    });
    // SPEC-GAP: `super()` is itself a `super(...)` call; the tool adds an edge B.go>A (class node of the base, which
    // declares no __init__). The spec does not say whether the Python `super()` receiver is a construction call site.
    expect(ek(graph).filter((k) => k !== 'app/child.py#B.go>app/base.py#A')).toEqual(
      S([
        'app/child.py#B.go>app/base.py#A.m',
        'app/child.py#B.go>app/child.py#B.own',
        'app/child.py#B.build>app/base.py#A.make',
        'app/child.py#B.build>app/child.py#B.last',
      ]),
    );
    // self.m() and super().m() merge into one edge
    expect.soft(edge(graph, 'fn:app/child.py#B.go', 'fn:app/base.py#A.m')?.attrs.count).toBe(2);
  });

  it('follows annotated params, Optional[T], T | None, assigned self fields and T() constructions', async () => {
    const { graph } = await run({
      'app/__init__.py': '',
      'app/repo.py': L(
        'class Repo:',
        '    def save(self):',
        '        pass',
        '',
        '',
        'class Conn:',
        '    def __init__(self, dsn: str):',
        '        pass',
      ),
      'app/svc.py': L(
        'from typing import Optional',
        '',
        'from .repo import Conn, Repo',
        '',
        '',
        'class S:',
        '    def __init__(self, r: Repo):',
        '        self.r = r',
        '',
        '    def go(self, o: Optional[Repo], p: Repo | None):',
        '        self.r.save()',
        '        o.save()',
        '        p.save()',
        '        q = Repo()',
        '        q.save()',
        '',
        '',
        'def mk():',
        '    Conn("x")',
        '    Repo()',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'app/svc.py#S.go>app/repo.py#Repo.save',
        'app/svc.py#S.go>app/repo.py#Repo',
        'app/svc.py#mk>app/repo.py#Conn.__init__',
        'app/svc.py#mk>app/repo.py#Repo',
      ]),
    );
    expect(edge(graph, 'fn:app/svc.py#S.go', 'fn:app/repo.py#Repo.save')?.attrs.count).toBe(4);
    expect(node(graph, 'ctor:app/repo.py#Repo')?.kind).toBe('class');
    expect(node(graph, 'fn:app/repo.py#Conn.__init__')?.kind).toBe('constructor');
  });

  it('reports untyped receivers, computed callees, nested calls and builtins; a def shadows a builtin', async () => {
    const { graph, result } = await run({
      'm.py': L(
        'def len(x):',
        '    return 0',
        '',
        '',
        'def make():',
        '    return 1',
        '',
        '',
        'def f(a, b: int):',
        '    x = make()',
        '    x.go()',
        '    a.go()',
        '    len([1])',
        '    print(1)',
        '    str(2)',
        '',
        '',
        'def outer():',
        '    def inner():',
        '        helper()',
        '',
        '    inner()',
        '    lam = lambda: helper()',
        '    fs = [helper]',
        '    fs[0]()',
        '    helper()',
        '',
        '',
        'def helper():',
        '    pass',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'm.py#f>m.py#make',
        'm.py#f>m.py#len',
        'm.py#f>unresolved:dynamic-receiver:go',
        'm.py#outer>m.py#helper',
        'm.py#outer>unresolved:computed-callee:',
      ]),
    );
    expect(edge(graph, 'fn:m.py#f', 'unresolved:dynamic-receiver:go')?.attrs.count).toBe(2);
    expect(edge(graph, 'fn:m.py#outer', 'fn:m.py#helper')?.attrs.count).toBe(3);
    expect(nodeIds(graph)).toEqual(
      S([
        'm.py#len',
        'm.py#make',
        'm.py#f',
        'm.py#outer',
        'm.py#helper',
        'unresolved:dynamic-receiver:go',
        'unresolved:computed-callee:',
      ]),
    );
    expect(result.summary.callSites).toMatchObject({
      total: 11,
      resolved: 5,
      unresolved: 3,
      skipped: { builtin: 2, nested: 1, selfCtor: 0 },
    });
  });

  it('owns module and class-body calls by (module); defs inside module-level if/try are functions', async () => {
    const { graph } = await run({
      'm.py': L(
        'import sys',
        '',
        'try:',
        '    def a():',
        '        pass',
        'except Exception:',
        '    pass',
        '',
        'if sys.platform:',
        '    def b():',
        '        a()',
        '',
        '',
        'def make():',
        '    return 1',
        '',
        '',
        'class K:',
        '    x = make()',
        '',
        '    def m(self):',
        '        pass',
        '',
        '',
        'a()',
        'if __name__ == "__main__":',
        '    b()',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'm.py#(module)>m.py#a',
        'm.py#(module)>m.py#b',
        'm.py#(module)>m.py#make',
        'm.py#b>m.py#a',
      ]),
    );
    expect(node(graph, 'fn:m.py#(module)')?.kind).toBe('module');
  });

  it('treats decorators as non-calls; async and generator functions make calls', async () => {
    const { graph, result } = await run({
      'm.py': L(
        'import functools',
        '',
        '',
        'def deco(f):',
        '    return f',
        '',
        '',
        '@deco',
        'def a():',
        '    real()',
        '',
        '',
        '@functools.wraps(a)',
        'def b():',
        '    pass',
        '',
        '',
        'async def c():',
        '    await real()',
        '',
        '',
        'def gen():',
        '    yield real()',
        '',
        '',
        'def real():',
        '    pass',
      ),
    });
    expect(ek(graph)).toEqual(S(['m.py#a>m.py#real', 'm.py#c>m.py#real', 'm.py#gen>m.py#real']));
    expect(result.summary.callSites.total).toBe(3);
    expect(nodeIds(graph)).toEqual(
      S(['m.py#a', 'm.py#b', 'm.py#c', 'm.py#deco', 'm.py#gen', 'm.py#real']),
    );
  });

  it('maps third-party imports to ext nodes by top-level name and resolves static calls on a class', async () => {
    const { graph } = await run({
      'm.py': L(
        'import requests',
        'import yaml as y',
        'import os.path',
        'from numpy import array',
        '',
        '',
        'class U:',
        '    @staticmethod',
        '    def h():',
        '        pass',
        '',
        '',
        'def f():',
        '    requests.get("u")',
        '    y.load("s")',
        '    os.path.join("a")',
        '    array([1])',
        '    U.h()',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'm.py#f>ext:requests',
        'm.py#f>ext:yaml',
        'm.py#f>ext:os',
        'm.py#f>ext:numpy',
        'm.py#f>m.py#U.h',
      ]),
    );
  });

  it('reports ambiguous when two declarations match by name and argument count; ids stay unique', async () => {
    const { graph, result } = await run({
      'a.py': L(
        'import sys',
        '',
        'if sys.argv:',
        '    def f(a):',
        '        pass',
        'else:',
        '    def f(a):',
        '        pass',
        '',
        '',
        'def g():',
        '    f(1)',
      ),
    });
    expect(ek(graph)).toEqual(['a.py#g>unresolved:ambiguous:f']);
    expect(nodeIds(graph)).toEqual(
      S(['a.py#f(1)', 'a.py#f(1)#2', 'a.py#g', 'unresolved:ambiguous:f']),
    );
    expect(result.summary.unresolved.byReason).toMatchObject({ ambiguous: 1 });
  });
});

// ============================================================================================================
// JavaScript
// ============================================================================================================
describe('JavaScript resolution', () => {
  it('handles CommonJS exports and require (not a call site); module-level calls', async () => {
    const { graph, result } = await run({
      'lib.js': L('exports.f = function () { return 1; };', 'exports.g = () => 2;'),
      'app.js': L(
        "const lib = require('./lib');",
        "const { g } = require('./lib');",
        'function run() { lib.f(); g(); }',
        'run();',
      ),
      'ext.js': L("const _ = require('lodash');", 'function t() { _.map(); }'),
    });
    const keys = ek(graph);
    expect(fromSource(keys, 'app.js#(module)')).toEqual(['app.js#(module)>app.js#run']);
    expect(node(graph, 'fn:lib.js#f')?.attrs.language).toBe('JavaScript');
    expect(node(graph, 'fn:lib.js#g')?.kind).toBe('function');
    // SPEC-GAP: resolution through a `require` binding is not described; natural reading: same as an import binding
    expect
      .soft(fromSource(keys, 'app.js#run'))
      .toEqual(S(['app.js#run>lib.js#f', 'app.js#run>lib.js#g']));
    expect.soft(keys).toContain('ext.js#t>ext:lodash');
    // require(...) is not a call site: lib.f(), g(), run(), _.map() only
    expect.soft(result.summary.callSites.total).toBe(4);
  });

  it('resolves classes, this/super and new T().m() without annotations; untyped receivers are dynamic', async () => {
    const { graph } = await run({
      'a.js': L(
        'class A {',
        '  m() {}',
        '}',
        'class B extends A {',
        '  n() { this.m(); super.m(); }',
        '}',
        'function mk() {',
        '  const b = new B();',
        '  b.n();',
        '  const a = new A();',
        '  a.m();',
        '}',
        'function dyn(o) { o.go(); }',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'a.js#B.n>a.js#A.m',
        'a.js#mk>a.js#B',
        'a.js#mk>a.js#B.n',
        'a.js#mk>a.js#A',
        'a.js#mk>a.js#A.m',
        'a.js#dyn>unresolved:dynamic-receiver:go',
      ]),
    );
    expect(edge(graph, 'fn:a.js#B.n', 'fn:a.js#A.m')?.attrs.count).toBe(2);
    for (const n of graph.nodes.filter((x) => x.id.startsWith('fn:'))) {
      expect(n.attrs.language, n.id).toBe('JavaScript');
    }
  });

  it('analyzes mjs/cjs/jsx as JavaScript and tsx/mts/cts as TypeScript', async () => {
    const body = (a: string) => L(`function ${a}x() { ${a}y(); }`, `function ${a}y() {}`);
    const files = {
      'a.mjs': body('a'),
      'b.cjs': body('b'),
      'c.jsx': body('c'),
      'd.tsx': body('d'),
      'e.mts': body('e'),
      'f.cts': body('f'),
    };
    const { graph, result } = await run(files);
    expect(ek(graph)).toEqual(
      S(
        ['a', 'b', 'c', 'd', 'e', 'f'].map((p) => {
          const file = Object.keys(files).find((k) => k.startsWith(p))!;
          return `${file}#${p}x>${file}#${p}y`;
        }),
      ),
    );
    expect(result.summary.byLanguage).toMatchObject({ JavaScript: 6, TypeScript: 6 });
  });
});

// ============================================================================================================
// Java
// ============================================================================================================
describe('Java resolution', () => {
  it('chooses a constructor by argument count', async () => {
    const { graph } = await run({
      'A.java': L(
        'public class A {', // 1
        '  A() {}', // 2
        '  A(int x) {}', // 3
        '  A(int x, int y) {}', // 4
        '}',
      ),
      'Use.java': L('public class Use {', '  void f() { new A(1); new A(1, 2); }', '}'),
    });
    const targets = graph.edges
      .filter((e) => e.source === 'fn:Use.java#Use.f')
      .map((e) => node(graph, e.target)!);
    expect(targets).toHaveLength(2);
    for (const t of targets) expect(t.kind).toBe('constructor');
    expect(targets.map((t) => t.attrs.line).sort()).toEqual([3, 4]);
  });

  it('resolves same-package types, typed fields, generics and typed locals', async () => {
    const { graph } = await run({
      'p/Box.java': L(
        'package p;',
        '',
        'public class Box<T> {',
        '  public T get() { return null; }',
        '}',
      ),
      'p/Repo.java': L('package p;', '', 'public class Repo {', '  public void save() {}', '}'),
      'p/Use.java': L(
        'package p;',
        '',
        'public class Use {',
        '  private Box<Repo> box;',
        '',
        '  void f(Box<String> b2) {',
        '    box.get();',
        '    b2.get();',
        '    Repo r = new Repo();',
        '    r.save();',
        '  }',
        '}',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'p/Use.java#Use.f>p/Box.java#Box.get',
        'p/Use.java#Use.f>p/Repo.java#Repo',
        'p/Use.java#Use.f>p/Repo.java#Repo.save',
      ]),
    );
    expect(edge(graph, 'fn:p/Use.java#Use.f', 'fn:p/Box.java#Box.get')?.attrs.count).toBe(2);
    expect(node(graph, 'ctor:p/Repo.java#Repo')?.kind).toBe('class');
  });

  it('resolves this/super/bare calls through inherited methods across files', async () => {
    const { graph } = await run({
      'p/A.java': L(
        'package p;',
        '',
        'public class A {',
        '  void m() {}',
        '  protected void n() {}',
        '}',
      ),
      'p/B.java': L(
        'package p;',
        '',
        'public class B extends A {',
        '  void own() {}',
        '  void go() { this.m(); super.n(); m(); own(); }',
        '}',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'p/B.java#B.go>p/A.java#A.m',
        'p/B.java#B.go>p/A.java#A.n',
        'p/B.java#B.go>p/B.java#B.own',
      ]),
    );
    expect(edge(graph, 'fn:p/B.java#B.go', 'fn:p/A.java#A.m')?.attrs.count).toBe(2);
  });

  it('dispatches through interfaces, including interfaces implemented by an inherited abstract class', async () => {
    const { graph } = await run({
      'Shape.java': L('public interface Shape {', '  double area();', '}'),
      'Circle.java': L(
        'public class Circle implements Shape {',
        '  public double area() { return 1; }',
        '}',
      ),
      'Person.java': L('public abstract class Person implements Shape {', '}'),
      'Use.java': L(
        'public class Use {',
        '  void f(Shape s, Circle c) { s.area(); c.area(); }',
        '  void h(Person p) { p.area(); }',
        '}',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'Use.java#Use.f>Shape.java#Shape.area',
        'Use.java#Use.f>Circle.java#Circle.area',
        'Use.java#Use.h>Shape.java#Shape.area',
      ]),
    );
    expect(node(graph, 'fn:Shape.java#Shape.area')?.attrs.abstract).toBe(true);
  });

  it('resolves static imports (named and wildcard) and qualified static calls; static attr', async () => {
    const { graph } = await run({
      'p/q/Util.java': L(
        'package p.q;',
        '',
        'public class Util {',
        '  public static void a() {}',
        '  public static void b() {}',
        '}',
      ),
      'p/Main.java': L(
        'package p;',
        '',
        'import p.q.Util;',
        'import static p.q.Util.*;',
        '',
        'public class Main {',
        '  void f() { a(); Util.b(); }',
        '}',
      ),
    });
    // SPEC-GAP: only the named static import form is exemplified; the wildcard form `import static x.*` is assumed to work
    expect(ek(graph)).toEqual(
      S(['p/Main.java#Main.f>p/q/Util.java#Util.a', 'p/Main.java#Main.f>p/q/Util.java#Util.b']),
    );
    expect(node(graph, 'fn:p/q/Util.java#Util.a')?.attrs.static).toBe(true);
    expect(node(graph, 'fn:p/q/Util.java#Util.b')?.attrs.static).toBe(true);
  });

  it('skips JDK builtins unless a local class shadows them; external packages and external bases give ext nodes', async () => {
    const { graph, result } = await run({
      'Math.java': L('public class Math {', '  public static int abs(int x) { return x; }', '}'),
      'Use.java': L(
        'import com.google.common.collect.Lists;',
        'import org.junit.TestCase;',
        '',
        'public class Use extends TestCase {',
        '  void f() {',
        '    Math.abs(1);',
        '    System.out.println(1);',
        '    String.valueOf(2);',
        '    Lists.newArrayList();',
        '    this.setUp();',
        '  }',
        '}',
      ),
      // bare call reaching an external base through the ancestors (spec: "(Java) methods of the enclosing class, its
      // outer classes and their ancestors"; lookup that reaches an external base gives its package, not not-found)
      'Use2.java': L(
        'import org.junit.TestCase;',
        '',
        'public class Use2 extends TestCase {',
        '  void g() { assertTrue(true); }',
        '}',
      ),
    });
    expect.soft(ek(graph)).toContain('Use2.java#Use2.g>ext:org.junit');
    expect(fromSource(ek(graph), 'Use.java#')).toEqual(
      S([
        'Use.java#Use.f>Math.java#Math.abs',
        'Use.java#Use.f>ext:com.google',
        'Use.java#Use.f>ext:org.junit',
      ]),
    );
    expect(result.summary.callSites).toMatchObject({
      total: 6,
      skipped: { builtin: 2, nested: 0, selfCtor: 0 },
    });
  });

  it('owns field-initializer and static-block calls by the (explicit or synthetic) constructor', async () => {
    const { graph } = await run({
      'A.java': L(
        'public class A {',
        '  int x = compute();',
        '  A() {}',
        '  static int compute() { return 1; }',
        '}',
        'class B {',
        '  int y = compute2();',
        '  static int compute2() { return 1; }',
        '}',
        'class C {',
        '  static { init(); }',
        '  static void init() {}',
        '}',
      ),
    });
    const rows = graph.edges
      .map((e) => {
        const src = node(graph, e.source)!;
        return `${src.kind}:${(src.label ?? '').split('.')[0]}>${e.target.replace('fn:', '')}`;
      })
      .sort();
    expect(rows).toEqual(
      S([
        'constructor:A>A.java#A.compute',
        'constructor:B>A.java#B.compute2',
        'constructor:C>A.java#C.init',
      ]),
    );
  });

  it('treats this(...) as no call, super() as construction of the analyzed base and counts unknown-base super() as selfCtor', async () => {
    const { graph, result } = await run({
      'A.java': L('public class A {', '  void h() {}', '}'),
      'B.java': L(
        'public class B extends A {',
        '  B() { this(1); }',
        '  B(int x) { super(); h(); }',
        '}',
      ),
      'C.java': L('public class C extends Missing {', '  C() { super(); }', '}'),
    });
    const edges = graph.edges.map((e) => ({
      src: node(graph, e.source)!,
      tgt: e.target,
    }));
    expect(edges).toHaveLength(2);
    expect(
      edges.every((e) => e.src.kind === 'constructor' && (e.src.label ?? '').startsWith('B.')),
    ).toBe(true);
    expect(edges.map((e) => e.tgt.replace('fn:', '').replace('ctor:', '')).sort()).toEqual(
      S(['A.java#A', 'A.java#A.h']),
    );
    expect(node(graph, 'ctor:A.java#A')?.kind).toBe('class');
    expect(result.summary.callSites.total).toBe(3);
    expect(result.summary.callSites.skipped.selfCtor).toBe(1);
  });

  it('groups nested classes under their outer class group; bare calls reach outer classes', async () => {
    const { graph } = await run({
      'Outer.java': L(
        'public class Outer {',
        '  void a() {}',
        '  class Inner {',
        '    void b() { a(); }',
        '    class Deep { void c() { b(); a(); } }',
        '  }',
        '}',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'Outer.java#Outer.Inner.b>Outer.java#Outer.a',
        'Outer.java#Outer.Inner.Deep.c>Outer.java#Outer.Inner.b',
        'Outer.java#Outer.Inner.Deep.c>Outer.java#Outer.a',
      ]),
    );
    expect(graph.groups.map((g) => g.id)).toEqual([
      'file:Outer.java',
      'class:Outer.java#Outer',
      'class:Outer.java#Outer.Inner',
      'class:Outer.java#Outer.Inner.Deep',
    ]);
    expect(graph.groups.find((g) => g.id === 'class:Outer.java#Outer.Inner')?.parent).toBe(
      'class:Outer.java#Outer',
    );
    expect(graph.groups.find((g) => g.id === 'class:Outer.java#Outer.Inner.Deep')?.parent).toBe(
      'class:Outer.java#Outer.Inner',
    );
    expect(node(graph, 'fn:Outer.java#Outer.Inner.Deep.c')?.group).toBe(
      'class:Outer.java#Outer.Inner.Deep',
    );
  });

  it('picks overloads by argument count, appends the parameter count to ids and reports ambiguous', async () => {
    const { graph } = await run({
      'Main.java': L(
        'public class Main {',
        '  void go(int a) {}',
        '  void go(int a, int b) {}',
        '  void go(String s) {}',
        '  void zero() {}',
        '  void zero(int q) {}',
        '  void caller() { go(1, 2); zero(); zero(1); }',
        '  void caller2() { go(1); }',
        '}',
      ),
    });
    expect(ek(graph)).toEqual(
      S([
        'Main.java#Main.caller>Main.java#Main.go(2)',
        'Main.java#Main.caller>Main.java#Main.zero(0)',
        'Main.java#Main.caller>Main.java#Main.zero(1)',
        'Main.java#Main.caller2>unresolved:ambiguous:go',
      ]),
    );
    // SPEC-GAP: which of two equal-arity overloads gets the `#2` suffix is not specified; only the id set is asserted
    expect(nodeIds(graph).filter((i) => i.includes('Main.go'))).toEqual(
      S(['Main.java#Main.go(1)', 'Main.java#Main.go(1)#2', 'Main.java#Main.go(2)']),
    );
    expect(nodeIds(graph)).toContain('Main.java#Main.caller');
  });
});

// ============================================================================================================
// Entry, depth, modes
// ============================================================================================================
const CHAIN = {
  'c.ts': L(
    'export function a() { b(); }',
    'export function b() { c(); missing(); }',
    'export function c() { d(); }',
    'export function d() {}',
  ),
};

describe('entry matching', () => {
  it('matches full id, qualified name, plain name; ambiguity lists candidates; no match is INVALID_INPUT', async () => {
    const fx = makeRepo(
      {
        'a.ts': L(
          'export class Svc {',
          '  run() { this.step(); }',
          '  step() { leaf(); }',
          '}',
          'export function leaf() {}',
        ),
        'b.ts': L(
          'export class Svc {',
          '  run() {}',
          '}',
          'export function uniq() { uniqCallee(); }',
          'function uniqCallee() {}',
        ),
      },
      'bbc-',
    );
    fxs.push(fx);
    const byId = await runCalls(fx, { mode: 'forward', entry: 'a.ts#Svc.run', depth: 3 });
    expect(ek(byId.graph)).toEqual(S(['a.ts#Svc.run>a.ts#Svc.step', 'a.ts#Svc.step>a.ts#leaf']));
    // SPEC-GAP: the spec does not define `summary.entry.id`; the natural reading is the node id (the tool returns 'f:0:0')
    expect(byId.result.summary.entry?.count).toBe(1);
    expect.soft(byId.result.summary.entry?.id).toBe('fn:a.ts#Svc.run');
    const plain = await runCalls(fx, { mode: 'forward', entry: 'uniq' });
    expect(ek(plain.graph)).toEqual(['b.ts#uniq>b.ts#uniqCallee']);
    expect(plain.result.summary.entry?.count).toBe(1);
    const leaf = await runCalls(fx, { mode: 'forward', entry: 'leaf' });
    expect(nodeIds(leaf.graph)).toEqual(['a.ts#leaf']);
    // SPEC-GAP: whether the "plain function name" also matches a method name (`step` for Svc.step) is not stated
    const method = await runCalls(fx, { mode: 'forward', entry: 'step', depth: 1 }).catch((e) => e);
    expect.soft(method.result?.summary.entry?.count).toBe(1);
    const ambiguous = await runCalls(fx, { mode: 'forward', entry: 'Svc.run' }).catch((e) => e);
    expect(ambiguous).toMatchObject({ code: 'INVALID_INPUT', detail: { path: 'entry' } });
    expect(ambiguous.detail.hint).toContain('a.ts#Svc.run');
    expect(ambiguous.detail.hint).toContain('b.ts#Svc.run');
    await expect(runCalls(fx, { mode: 'forward', entry: 'nothingLikeThis' })).rejects.toMatchObject(
      {
        code: 'INVALID_INPUT',
        detail: { path: 'entry' },
      },
    );
    await expect(runCalls(fx, { mode: 'reverse' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      detail: { path: 'entry' },
    });
  });

  it('a class name means its constructors (all of them) or, when constructed, its class node', async () => {
    const cls = await run(
      { 'n.ts': L('export class N {}', 'export function mk() { new N(); }') },
      { mode: 'forward', entry: 'N' },
    );
    expect(cls.result.summary.entry?.count).toBe(1);
    expect(nodeIds(cls.graph)).toEqual(['ctor:n.ts#N']);
    // SPEC-GAP: "a class name means its constructors" (plural) vs "more than one match is INVALID_INPUT": a class with
    // two constructors is assumed to be accepted with summary.entry.count 2
    const multi = await run(
      {
        'A.java': L(
          'public class A {',
          '  A() { x(); }',
          '  A(int n) { y(); }',
          '  static void x() {}',
          '  static void y() {}',
          '}',
        ),
      },
      { mode: 'forward', entry: 'A', depth: 1 },
    ).catch((e) => e);
    expect(multi.result, String(multi.message)).toBeDefined();
    expect(multi.result.summary.entry?.count).toBe(2);
    const targets = multi.graph.edges
      .map((e: { target: string }) => e.target.replace('fn:', ''))
      .sort();
    expect(targets).toEqual(['A.java#A.x', 'A.java#A.y']);
    for (const e of multi.graph.edges)
      expect(node(multi.graph, e.source)?.kind).toBe('constructor');
  });

  it('lists at most 20 candidates in the ambiguity hint', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 25; i++) files[`d${i}.ts`] = L('export function dup() {}');
    const err = await run(files, { mode: 'forward', entry: 'dup' }).catch((e) => e);
    expect(err).toMatchObject({ code: 'INVALID_INPUT', detail: { path: 'entry' } });
    const hint: string = err.detail.hint;
    expect((hint.match(/#dup/g) ?? []).length).toBe(20);
  });
});

describe('forward and reverse depth', () => {
  it('forward: depth counts call hops, boundary nodes carry hasMore, expanded nodes keep all outgoing edges', async () => {
    const fx = makeRepo(CHAIN, 'bbc-');
    fxs.push(fx);
    const d1 = await runCalls(fx, { mode: 'forward', entry: 'a', depth: 1 });
    expect(ek(d1.graph)).toEqual(['c.ts#a>c.ts#b']);
    expect(nodeIds(d1.graph)).toEqual(['c.ts#a', 'c.ts#b']);
    expect(node(d1.graph, 'fn:c.ts#b')?.attrs.hasMore).toBe(true);
    expect(node(d1.graph, 'fn:c.ts#a')?.attrs.hasMore).toBeUndefined();
    const d2 = await runCalls(fx, { mode: 'forward', entry: 'a', depth: 2 });
    expect(ek(d2.graph)).toEqual(
      S(['c.ts#a>c.ts#b', 'c.ts#b>c.ts#c', 'c.ts#b>unresolved:not-found:missing']),
    );
    expect(node(d2.graph, 'fn:c.ts#c')?.attrs.hasMore).toBe(true);
    expect(node(d2.graph, 'fn:c.ts#b')?.attrs.hasMore).toBeUndefined();
    for (const depth of [3, 20]) {
      const d = await runCalls(fx, { mode: 'forward', entry: 'a', depth });
      expect(ek(d.graph)).toEqual(
        S([
          'c.ts#a>c.ts#b',
          'c.ts#b>c.ts#c',
          'c.ts#b>unresolved:not-found:missing',
          'c.ts#c>c.ts#d',
        ]),
      );
      expect(d.graph.nodes.some((n) => n.attrs.hasMore !== undefined)).toBe(false);
      expect(d.graph.meta).toMatchObject({ mode: 'forward', entry: expect.any(String), depth });
    }
  });

  it('reverse: callers up to the depth, resolved edges only, boundary hasMore', async () => {
    const fx = makeRepo(CHAIN, 'bbc-');
    fxs.push(fx);
    const r1 = await runCalls(fx, { mode: 'reverse', entry: 'd', depth: 1 });
    expect(ek(r1.graph)).toEqual(['c.ts#c>c.ts#d']);
    expect(node(r1.graph, 'fn:c.ts#c')?.attrs.hasMore).toBe(true);
    const r2 = await runCalls(fx, { mode: 'reverse', entry: 'd', depth: 2 });
    expect(ek(r2.graph)).toEqual(S(['c.ts#c>c.ts#d', 'c.ts#b>c.ts#c']));
    expect(node(r2.graph, 'fn:c.ts#b')?.attrs.hasMore).toBe(true);
    const r3 = await runCalls(fx, { mode: 'reverse', entry: 'd', depth: 3 });
    expect(ek(r3.graph)).toEqual(S(['c.ts#c>c.ts#d', 'c.ts#b>c.ts#c', 'c.ts#a>c.ts#b']));
    expect(r3.graph.nodes.some((n) => n.attrs.hasMore !== undefined)).toBe(false);
    expect(r3.graph.nodes.some((n) => n.unresolved)).toBe(false);
    const top = await runCalls(fx, { mode: 'reverse', entry: 'a', depth: 3 });
    expect(nodeIds(top.graph)).toEqual(['c.ts#a']);
    expect(top.graph.edges).toEqual([]);
  });

  it('forward honors externals/unresolved flags without changing the call-site counters', async () => {
    const files = {
      'a.ts': L(
        "import { m } from 'lodash';",
        'export function e() { c(); missing(); m(); }',
        'function c() {}',
      ),
    };
    const full = await run(files, { mode: 'forward', entry: 'e', depth: 1 });
    expect(ek(full.graph)).toEqual(
      S(['a.ts#e>a.ts#c', 'a.ts#e>unresolved:not-found:missing', 'a.ts#e>ext:lodash']),
    );
    const lean = await run(files, {
      mode: 'forward',
      entry: 'e',
      depth: 1,
      externals: false,
      unresolved: false,
    });
    expect(ek(lean.graph)).toEqual(['a.ts#e>a.ts#c']);
    expect(lean.result.summary.callSites).toEqual(full.result.summary.callSites);
  });
});

// ============================================================================================================
// Summary, files, flags, truncation, determinism
// ============================================================================================================
const MIXED = {
  'a.ts': L('export function t1() { t2(); console.log(1); }', 'export function t2() {}'),
  'b.js': L('function j1() { j2(); nope(); }', 'function j2() {}'),
  'c.py': L('def p1():', '    p2()', '    print(1)', '', '', 'def p2():', '    pass'),
  'D.java': L('class D { void j1() { j2(); } void j2() {} }'),
};

describe('summary and files', () => {
  it('reports node/edge/call-site counters per language', async () => {
    const { graph, result } = await run(MIXED);
    expect(ek(graph)).toEqual(
      S([
        'a.ts#t1>a.ts#t2',
        'b.js#j1>b.js#j2',
        'b.js#j1>unresolved:not-found:nope',
        'c.py#p1>c.py#p2',
        'D.java#D.j1>D.java#D.j2',
      ]),
    );
    const s = result.summary;
    expect(s).toMatchObject({ nodes: 9, edges: 5, functions: 8, files: 4, externals: 0 });
    expect(s.callSites).toEqual({
      total: 7,
      resolved: 4,
      external: 0,
      unresolved: 1,
      skipped: { builtin: 2, nested: 0, selfCtor: 0 },
    });
    expect(s.unresolved.byReason['not-found']).toBe(1);
    expect(Object.values(s.unresolved.byReason).reduce((a, b) => a + b, 0)).toBe(1);
    expect(s.byLanguage).toEqual({ TypeScript: 2, JavaScript: 2, Python: 2, Java: 2 });
  });

  it('names and describes the saved IR: hash name, meta, provenance, inline graph, optional name prefix', async () => {
    const fx = makeRepo(MIXED, 'bbc-');
    fxs.push(fx);
    const plain = await runCalls(fx);
    const text = readFileSync(plain.result.graphFile.path, 'utf8');
    expect(plain.result.graphFile.name).toBe(
      `calls-${createHash('sha256').update(text).digest('hex').slice(0, 12)}.json`,
    );
    expect(plain.result.graphFile.bytes).toBe(statSync(plain.result.graphFile.path).size);
    expect(plain.result.graph).toBeUndefined();
    expect(plain.graph.meta).toMatchObject({ mode: 'all' });
    expect(plain.graph.provenance).toMatchObject({ analyzer: 'calls', version: '0.1.0' });
    expect(plain.graph.directed).toBe(true);
    for (const e of plain.graph.edges) expect(e.kind).toBe('call');
    const inline = await runCalls(fx, { inline: true, name: 'foo' });
    expect(inline.result.graphFile.name).toMatch(/^foo-calls-[0-9a-f]{12}\.json$/);
    expect(inline.result.graph).toEqual(inline.graph);
    // SPEC-GAP: the sort order of nodes/edges is "by id" / "by (source, target)"; assumed plain code-unit order
    const ids = inline.graph.nodes.map((n) => n.id);
    expect.soft(ids).toEqual([...ids].sort());
    const es = inline.graph.edges.map((e) => `${e.source}\u0000${e.target}`);
    expect.soft(es).toEqual([...es].sort());
  });

  it('counts discovered, analyzed, syntax-error, ignored, vendored and secret files', async () => {
    const { graph, result } = await run({
      'a.ts': L('export function ok() { helper(); }', 'function helper() {}'),
      'broken.ts': L(
        'export function good() { helper2(); }',
        'function helper2() {}',
        'function ((( {{{',
      ),
      'node_modules/pkg/x.ts': L('export function nm() {}'),
      'gen/g.ts': L('export function gen() {}'),
      '.gitignore': 'gen/\n',
      '.env': 'SECRET=1\n',
      'README.md': '# hi\n',
    });
    const f = result.files;
    expect(f.analyzed).toBe(2);
    expect(f.syntaxErrors).toBe(1);
    expect(f.skipped.vendored).toBeGreaterThanOrEqual(1);
    expect(f.skipped.ignored).toBeGreaterThanOrEqual(1);
    expect(f.skipped.secret).toBeGreaterThanOrEqual(1);
    expect(f.discovered).toBeGreaterThanOrEqual(f.sources);
    expect(f.sources).toBeGreaterThanOrEqual(f.analyzed);
    const ids = nodeIds(graph);
    for (const want of ['a.ts#ok', 'a.ts#helper', 'broken.ts#good', 'broken.ts#helper2'])
      expect(ids).toContain(want);
    expect(ids.some((i) => i.includes('#nm') || i.includes('#gen'))).toBe(false);
    expect(result.summary.files).toBe(2);
  });
});

describe('flags and caps', () => {
  it('externals and unresolved flags are independent; resolved edges and counters never change', async () => {
    const files = {
      'a.ts': L(
        "import { m } from 'lodash';",
        'export function f() { c(); missing(); m(); }',
        'function c() {}',
      ),
    };
    const full = await run(files);
    const noExt = await run(files, { externals: false });
    const noUnres = await run(files, { unresolved: false });
    const none = await run(files, { externals: false, unresolved: false });
    expect(ek(full.graph)).toEqual(
      S(['a.ts#f>a.ts#c', 'a.ts#f>unresolved:not-found:missing', 'a.ts#f>ext:lodash']),
    );
    expect(ek(noExt.graph)).toEqual(S(['a.ts#f>a.ts#c', 'a.ts#f>unresolved:not-found:missing']));
    expect(ek(noUnres.graph)).toEqual(S(['a.ts#f>a.ts#c', 'a.ts#f>ext:lodash']));
    expect(ek(none.graph)).toEqual(['a.ts#f>a.ts#c']);
    expect(nodeIds(none.graph)).toEqual(['a.ts#c', 'a.ts#f']);
    for (const r of [noExt, noUnres, none]) {
      expect(r.result.summary.callSites).toEqual(full.result.summary.callSites);
      expect(r.result.summary.unresolved.byReason).toEqual(full.result.summary.unresolved.byReason);
    }
    expect(full.result.summary.unresolved.byReason).toMatchObject({
      'not-found': 1,
      'external-package': 1,
    });
  });

  it('maxNodes drops sinks first and reports truncation', async () => {
    const src: string[] = [];
    for (let i = 0; i < 10; i++)
      src.push(`export function f${i}() { missing${i}();${i < 9 ? ` f${i + 1}();` : ''} }`);
    const { graph, result } = await run({ 'a.ts': L(...src) }, { maxNodes: 10 });
    expect(nodeIds(graph)).toEqual(S(Array.from({ length: 10 }, (_, i) => `a.ts#f${i}`)));
    expect(ek(graph)).toEqual(S(Array.from({ length: 9 }, (_, i) => `a.ts#f${i}>a.ts#f${i + 1}`)));
    expect(result.truncated).toContain('nodes');
    expect(result.summary.callSites.total).toBe(19);
  });
});

describe('determinism', () => {
  it('is byte-identical across runs, base directories and file creation order', async () => {
    const a = makeRepo(MIXED, 'bbc-');
    const b = makeRepo(Object.fromEntries(Object.entries(MIXED).reverse()), 'bbc-other-');
    fxs.push(a, b);
    const r1 = await runCalls(a);
    const r2 = await runCalls(a);
    const r3 = await runCalls(b);
    expect(r2.result.graphFile.name).toBe(r1.result.graphFile.name);
    expect(r3.result.graphFile.name).toBe(r1.result.graphFile.name);
    expect(readFileSync(r3.result.graphFile.path, 'utf8')).toBe(
      readFileSync(r1.result.graphFile.path, 'utf8'),
    );
  });
});

// ============================================================================================================
// Property / metamorphic tests
// ============================================================================================================
const LIB = L('export class L { go() { h(); } }', 'export function h() {}');
const APP = (imp: string) =>
  L(`import { L, h } from '${imp}';`, 'export function run() { h(); new L().go(); }');
const pathArb = fc.stringMatching(/^[a-z]{1,6}$/);

describe('properties', () => {
  it('renaming/moving a file changes only the ids, not the edge structure', async () => {
    const base = await run({ 'src/lib.ts': LIB, 'src/app.ts': APP('./lib') });
    const baseKeys = ek(base.graph);
    await fc.assert(
      fc.asyncProperty(pathArb, pathArb, async (dir, name) => {
        const p = `src/${dir}/${name}.ts`;
        const r = await run({ [p]: LIB, 'src/app.ts': APP(`./${dir}/${name}`) });
        const expected = S(baseKeys.map((k) => k.replaceAll('src/lib.ts', p)));
        expect(ek(r.graph)).toEqual(expected);
      }),
      { numRuns: 8 },
    );
  }, 120_000);

  it('reordering file creation and moving the tree never changes the IR bytes', async () => {
    const entries = Object.entries({ ...MIXED, 'src/lib.ts': LIB, 'src/app.ts': APP('./lib') });
    const base = await run(Object.fromEntries(entries));
    const baseText = readFileSync(base.result.graphFile.path, 'utf8');
    await fc.assert(
      fc.asyncProperty(
        fc.shuffledSubarray(entries, { minLength: entries.length, maxLength: entries.length }),
        async (perm) => {
          const r = await run(Object.fromEntries(perm));
          expect(r.result.graphFile.name).toBe(base.result.graphFile.name);
          expect(readFileSync(r.result.graphFile.path, 'utf8')).toBe(baseText);
        },
      ),
      { numRuns: 6 },
    );
  }, 120_000);

  it('adding an unrelated file adds only that file’s own edges', async () => {
    const files = { 'src/lib.ts': LIB, 'src/app.ts': APP('./lib') };
    const base = await run(files);
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 999 }), async (n) => {
        const r = await run({
          ...files,
          'extra/zz.ts': L(`export function zq${n}() { zr${n}(); }`, `function zr${n}() {}`),
        });
        expect(ek(r.graph)).toEqual(
          S([...ek(base.graph), `extra/zz.ts#zq${n}>extra/zz.ts#zr${n}`]),
        );
        for (const e of base.graph.edges) {
          expect(edge(r.graph, e.source, e.target)?.attrs).toEqual(e.attrs);
        }
      }),
      { numRuns: 6 },
    );
  }, 120_000);

  // Random DAGs: callees[i] are functions j > i called by f_i, hasSink[i] adds a not-found call.
  const dagArb = fc.integer({ min: 2, max: 7 }).chain((n) =>
    fc.record({
      n: fc.constant(n),
      callees: fc.tuple(
        ...Array.from({ length: n }, (_, i) =>
          fc
            .uniqueArray(fc.integer({ min: i + 1, max: n }), { maxLength: 3 })
            .map((a) => a.filter((j) => j < n)),
        ),
      ),
      sinks: fc.tuple(...Array.from({ length: n }, () => fc.boolean())),
      entry: fc.integer({ min: 0, max: n - 1 }),
      depth: fc.integer({ min: 1, max: 4 }),
    }),
  );
  type Dag = { n: number; callees: number[][]; sinks: boolean[]; entry: number; depth: number };
  const dagSource = (d: Dag) =>
    L(
      ...d.callees.map(
        (cs, i) =>
          `export function f${i}() { ${cs.map((j) => `f${j}();`).join(' ')}${d.sinks[i] ? ` missing${i}();` : ''} }`,
      ),
    );

  it('mode all contains every edge and node of any forward or reverse query', async () => {
    await fc.assert(
      fc.asyncProperty(dagArb, fc.constantFrom('forward', 'reverse'), async (d, mode) => {
        const fx = makeRepo({ 'a.ts': dagSource(d) }, 'bbc-');
        fxs.push(fx);
        const all = await runCalls(fx);
        const q = await runCalls(fx, { mode, entry: `f${d.entry}`, depth: d.depth });
        const allEdges = new Set(edgeKeys(all.graph));
        for (const k of edgeKeys(q.graph)) expect(allEdges.has(k), k).toBe(true);
        const allNodes = new Map(all.graph.nodes.map((x) => [x.id, x]));
        for (const x of q.graph.nodes) {
          const ref = allNodes.get(x.id);
          expect(ref, x.id).toBeDefined();
          const rest: Record<string, unknown> = { ...x.attrs };
          delete rest.hasMore;
          expect(rest).toEqual(ref!.attrs);
        }
        expect(q.graph.nodes.some((x) => x.id === `fn:a.ts#f${d.entry}`)).toBe(true);
      }),
      { numRuns: 12 },
    );
  }, 120_000);

  it('forward result equals the independently computed BFS closure, with hasMore on the boundary', async () => {
    await fc.assert(
      fc.asyncProperty(dagArb, async (d) => {
        const dist = new Map<number, number>([[d.entry, 0]]);
        const queue = [d.entry];
        while (queue.length > 0) {
          const u = queue.shift()!;
          for (const v of d.callees[u]!)
            if (!dist.has(v)) {
              dist.set(v, dist.get(u)! + 1);
              queue.push(v);
            }
        }
        const expected: string[] = [];
        const more: string[] = [];
        for (const [u, du] of dist) {
          if (du < d.depth) {
            for (const v of d.callees[u]!) expected.push(`a.ts#f${u}>a.ts#f${v}`);
            if (d.sinks[u]) expected.push(`a.ts#f${u}>unresolved:not-found:missing${u}`);
          } else if (du === d.depth && (d.callees[u]!.length > 0 || d.sinks[u])) {
            more.push(`fn:a.ts#f${u}`);
          }
        }
        const { graph } = await run(
          { 'a.ts': dagSource(d) },
          {
            mode: 'forward',
            entry: `f${d.entry}`,
            depth: d.depth,
          },
        );
        expect(ek(graph)).toEqual(S(expected));
        expect(
          graph.nodes
            .filter((x) => x.attrs.hasMore === true)
            .map((x) => x.id)
            .sort(),
        ).toEqual(S(more));
      }),
      { numRuns: 12 },
    );
  }, 120_000);

  it('reverse result equals the independently computed caller closure (resolved edges only)', async () => {
    await fc.assert(
      fc.asyncProperty(dagArb, async (d) => {
        const callers = (v: number) => d.callees.flatMap((cs, u) => (cs.includes(v) ? [u] : []));
        const dist = new Map<number, number>([[d.entry, 0]]);
        const queue = [d.entry];
        while (queue.length > 0) {
          const v = queue.shift()!;
          for (const u of callers(v))
            if (!dist.has(u)) {
              dist.set(u, dist.get(v)! + 1);
              queue.push(u);
            }
        }
        const expected: string[] = [];
        const more: string[] = [];
        for (const [v, dv] of dist) {
          if (dv < d.depth) for (const u of callers(v)) expected.push(`a.ts#f${u}>a.ts#f${v}`);
          else if (dv === d.depth && callers(v).length > 0) more.push(`fn:a.ts#f${v}`);
        }
        const { graph } = await run(
          { 'a.ts': dagSource(d) },
          {
            mode: 'reverse',
            entry: `f${d.entry}`,
            depth: d.depth,
          },
        );
        expect(ek(graph)).toEqual(S(expected));
        expect(
          graph.nodes
            .filter((x) => x.attrs.hasMore === true)
            .map((x) => x.id)
            .sort(),
        ).toEqual(S(more));
        expect(graph.nodes.some((x) => x.unresolved)).toBe(false);
      }),
      { numRuns: 12 },
    );
  }, 120_000);

  // Random (cyclic, with repeats and self calls) call graphs: adj[i] = list of callee indices.
  const adjArb = fc.integer({ min: 2, max: 6 }).chain((n) =>
    fc.array(fc.array(fc.integer({ min: 0, max: n - 1 }), { maxLength: 4 }), {
      minLength: n,
      maxLength: n,
    }),
  );
  const expectedCounts = (adj: number[][]) => {
    const m = new Map<string, number>();
    adj.forEach((cs, i) =>
      cs.forEach((j) => m.set(`f${i}>f${j}`, (m.get(`f${i}>f${j}`) ?? 0) + 1)),
    );
    return m;
  };
  const actualCounts = (g: Graph) => {
    const lbl = (id: string) => (g.nodes.find((n) => n.id === id)?.label ?? '').replace(/^C\./, '');
    return new Map(
      g.edges.map((e) => [`${lbl(e.source)}>${lbl(e.target)}`, e.attrs.count as number]),
    );
  };
  const tsSrc = (adj: number[][]) =>
    L(...adj.map((cs, i) => `export function f${i}() { ${cs.map((j) => `f${j}();`).join(' ')} }`));
  const pySrc = (adj: number[][]) =>
    L(
      ...adj.flatMap((cs, i) => [
        `def f${i}():`,
        ...(cs.length > 0 ? cs.map((j) => `    f${j}()`) : ['    pass']),
        '',
      ]),
    );
  const javaSrc = (adj: number[][]) =>
    L(
      'class C {',
      ...adj.map((cs, i) => `  static void f${i}() { ${cs.map((j) => `f${j}();`).join(' ')} }`),
      '}',
    );

  it('random cyclic TypeScript call graphs give exactly the generated edges and counts; IR invariants hold', async () => {
    await fc.assert(
      fc.asyncProperty(adjArb, async (adj) => {
        const { graph, result } = await run({ 'a.ts': tsSrc(adj) });
        const want = expectedCounts(adj);
        expect(actualCounts(graph)).toEqual(want);
        const total = [...want.values()].reduce((a, b) => a + b, 0);
        expect(result.summary.callSites).toMatchObject({ total, resolved: total, unresolved: 0 });
        expect(result.summary.functions).toBe(adj.length);
        // IR invariants
        const ids = new Set(graph.nodes.map((n) => n.id));
        expect(ids.size).toBe(graph.nodes.length);
        for (const e of graph.edges) {
          expect(ids.has(e.source) && ids.has(e.target)).toBe(true);
        }
        expect(new Set(graph.edges.map((e) => `${e.source}>${e.target}`)).size).toBe(
          graph.edges.length,
        );
      }),
      { numRuns: 10 },
    );
  }, 120_000);

  it('the same random call graph in Python and Java gives the same edges and counts as the generator', async () => {
    await fc.assert(
      fc.asyncProperty(adjArb, async (adj) => {
        const want = expectedCounts(adj);
        const py = await run({ 'a.py': pySrc(adj) });
        expect(actualCounts(py.graph)).toEqual(want);
        const java = await run({ 'C.java': javaSrc(adj) });
        expect(actualCounts(java.graph)).toEqual(want);
      }),
      { numRuns: 8 },
    );
  }, 120_000);
});
