// Black-box tests for analyze_types, derived by hand from docs/knowledge/spec/analyze_types.md (and the member attr
// format in docs/knowledge/spec/export_mermaid.md). Expectations never come from running the tool.
// `// SPEC-GAP:` marks places where the spec is silent and the most natural reading is asserted.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import type { Graph } from '../../src/ir/schema.ts';
import { makeRepo, runTypes, type Fixture } from '../helpers/m7b.ts';

type GNode = Graph['nodes'][number];
type Over = NonNullable<Parameters<typeof runTypes>[1]>;

const fixtures: Fixture[] = [];
afterEach(() => {
  while (fixtures.length) fixtures.pop()!.cleanup();
});

async function run(files: Record<string, string>, over: Over = {}) {
  const fx = makeRepo(files, 'bbt-');
  fixtures.push(fx);
  return { fx, ...(await runTypes(fx, over)) };
}

const strip = (s: string): string => s.replaceAll('type:', '');
const isMember = (k: string): boolean => k.startsWith('field:') || k.startsWith('method:');
const ek = (g: Graph, kind?: string): string[] =>
  g.edges
    .filter((e) => !kind || e.kind === kind)
    .map((e) => `${strip(e.source)}>${strip(e.target)}:${e.kind}`)
    .sort();
const typeIds = (g: Graph): string[] =>
  g.nodes
    .filter((n) => n.id.startsWith('type:'))
    .map((n) => n.id.slice(5))
    .sort();
const get = (g: Graph, id: string): GNode => {
  const n = g.nodes.find((x) => x.id === id);
  if (!n) throw new Error(`missing node ${id}; have ${g.nodes.map((x) => x.id).join(', ')}`);
  return n;
};
/** Member attrs in the stored (declaration) order. */
const ents = (n: GNode): [string, string][] =>
  Object.entries(n.attrs)
    .filter(([k]) => isMember(k))
    .map(([k, v]) => [k, String(v)]);
const edgeAttr = (g: Graph, source: string, target: string, key: string): unknown => {
  const e = g.edges.find((x) => x.source === source && x.target === target);
  if (!e) throw new Error(`missing edge ${source} > ${target}`);
  return (e.attrs as Record<string, unknown> | undefined)?.[key];
};

describe('declaration kinds', () => {
  it('TypeScript/JS: class, abstract class, interface, enum and object-shape aliases are nodes; other aliases, class expressions and local classes are not', async () => {
    const { graph } = await run({
      'a.ts': `export class A {}
export abstract class B {}
export interface I {}
export enum E { X }
export type O = { a: number };
export type U = 'a' | 'b';
export type M = { [K in 'a']: number };
export type F = (x: number) => void;
const Expr = class {};
function f() { class Local {} return Local; }
namespace N { export class C {} }
`,
      'b.js': 'export class J {}\n',
    });
    const want: Record<string, [string, string]> = {
      'a.ts#A': ['class', 'class'],
      'a.ts#B': ['abstract', 'class'],
      'a.ts#I': ['interface', 'interface'],
      'a.ts#E': ['enum', 'enum'],
      'a.ts#O': ['interface', 'type'],
      'a.ts#C': ['class', 'class'],
      'b.js#J': ['class', 'class'],
    };
    for (const [id, [kind, declared]] of Object.entries(want)) {
      const n = get(graph, `type:${id}`);
      expect([n.kind, n.attrs.declaredKind], id).toEqual([kind, declared]);
      expect(n.label).toBe(id.split('#')[1]);
    }
    expect(typeIds(graph)).toEqual(
      ['a.ts#A', 'a.ts#B', 'a.ts#C', 'a.ts#E', 'a.ts#I', 'a.ts#O', 'b.js#J'].sort(),
    );
  });

  it('Python: class, Protocol, Enum family, dataclass; classes local to a function are not nodes', async () => {
    const { graph } = await run({
      'm.py': `from enum import Enum, IntEnum, StrEnum, Flag
from typing import Protocol
from dataclasses import dataclass

class P(Protocol):
    pass

class E1(Enum):
    A = 1

class E2(IntEnum):
    B = 1

class E3(StrEnum):
    C = "c"

class E4(Flag):
    D = 1

@dataclass
class DC:
    x: int

class Plain:
    pass

def f():
    class Local:
        pass
    return Local
`,
    });
    expect(typeIds(graph)).toEqual(
      ['m.py#DC', 'm.py#E1', 'm.py#E2', 'm.py#E3', 'm.py#E4', 'm.py#P', 'm.py#Plain'].sort(),
    );
    const want: Record<string, [string, string]> = {
      P: ['interface', 'protocol'],
      E1: ['enum', 'enum'],
      E2: ['enum', 'enum'],
      E3: ['enum', 'enum'],
      E4: ['enum', 'enum'],
      DC: ['class', 'class'],
      Plain: ['class', 'class'],
    };
    for (const [name, [kind, declared]] of Object.entries(want)) {
      const n = get(graph, `type:m.py#${name}`);
      expect([n.kind, n.attrs.declaredKind], name).toEqual([kind, declared]);
    }
    expect(get(graph, 'type:m.py#DC').attrs.marks).toBe('dataclass');
  });

  it('Python: a class nested in a class is a node named Outer.Inner', async () => {
    // SPEC-GAP: the Python row of the table does not mention nested classes; Java nested types are nodes and
    // "Outer.Inner" is the general qualified-name rule, so the natural reading is a node.
    const { graph } = await run({
      'm.py': `class Outer:
    class Inner:
        x: int
    y: int
`,
    });
    expect(typeIds(graph)).toEqual(['m.py#Outer', 'm.py#Outer.Inner']);
    expect(ents(get(graph, 'type:m.py#Outer'))).toEqual([['field:+y', 'int']]);
    expect(ents(get(graph, 'type:m.py#Outer.Inner'))).toEqual([['field:+x', 'int']]);
  });

  it('Java: class, interface, @interface, enum, record, nested and inner types are nodes; anonymous and local classes are not', async () => {
    const { graph } = await run({
      'p/Outer.java': `package p;
public class Outer {
  class Inner {}
  static class Nested { interface Deep {} }
  void m() {
    Runnable r = new Runnable() { public void run() {} };
    class Local {}
  }
}
interface I {}
@interface Ann {}
enum En { A }
record R(int a) {}
`,
    });
    const want: Record<string, [string, string]> = {
      Outer: ['class', 'class'],
      'Outer.Inner': ['class', 'class'],
      'Outer.Nested': ['class', 'class'],
      'Outer.Nested.Deep': ['interface', 'interface'],
      I: ['interface', 'interface'],
      En: ['enum', 'enum'],
      R: ['class', 'record'],
    };
    for (const [name, [kind, declared]] of Object.entries(want)) {
      const n = get(graph, `type:p/Outer.java#${name}`);
      expect([n.kind, n.attrs.declaredKind], name).toEqual([kind, declared]);
    }
    expect(typeIds(graph)).toEqual(
      [
        'p/Outer.java#Outer',
        'p/Outer.java#Outer.Inner',
        'p/Outer.java#Outer.Nested',
        'p/Outer.java#Outer.Nested.Deep',
        'p/Outer.java#I',
        'p/Outer.java#Ann',
        'p/Outer.java#En',
        'p/Outer.java#R',
      ].sort(),
    );
    expect(get(graph, 'type:p/Outer.java#Outer.Inner').attrs.outer).toBe('Outer');
    expect(get(graph, 'type:p/Outer.java#Outer.Nested').attrs.outer).toBe('Outer');
    // SPEC-GAP: `outer` for a doubly nested type (qualified "Outer.Nested" vs simple "Nested") and the declaredKind /
    // kind of an @interface (the table lists only class, interface, enum, record) are not stated.
    expect(get(graph, 'type:p/Outer.java#Outer.Nested.Deep').attrs.outer).toBe('Outer.Nested');
    expect(get(graph, 'type:p/Outer.java#Ann').kind).toBe('interface');
    expect(get(graph, 'type:p/Outer.java#Ann').attrs.declaredKind).toBe('interface');
    expect(get(graph, 'type:p/Outer.java#Outer').attrs.outer).toBeUndefined();
  });
});

describe('members', () => {
  it('TypeScript: accessibility symbols, fields before methods, declaration order within each', async () => {
    const { graph } = await run({
      'a.ts': `export class V {
  a: number;
  m1(): void {}
  public b: string;
  private c: boolean;
  private m2(): string { return ''; }
  protected d: Foo;
  protected m3() {}
  public static m4(): number { return 1; }
}
`,
    });
    expect(ents(get(graph, 'type:a.ts#V'))).toEqual([
      ['field:+a', 'number'],
      ['field:+b', 'string'],
      ['field:-c', 'boolean'],
      ['field:#d', 'Foo'],
      ['method:+m1()', 'void'],
      ['method:-m2()', 'string'],
      ['method:#m3()', ''],
      ['method:+m4()', 'number'],
    ]);
  });

  it('TypeScript: #private members are private (-); untyped fields have an empty type', async () => {
    const { graph } = await run({
      'a.ts': 'export class P { #x: number = 1; y = 2; #hid(): void {} }\n',
    });
    const e = ents(get(graph, 'type:a.ts#P'));
    // SPEC-GAP: whether the name keeps its `#` ("-#x") is not stated; accept both spellings.
    const x = e.find(([k]) => /^field:-#?x$/.test(k));
    const hid = e.find(([k]) => /^method:-#?hid\(\)$/.test(k));
    expect(x?.[1]).toBe('number');
    expect(hid?.[1]).toBe('void');
    expect(e.find(([k]) => k === 'field:+y')?.[1]).toBe('');
    expect(e).toHaveLength(3);
  });

  it('TypeScript: constructor parameter properties are fields, plain constructor parameters are not', async () => {
    const { graph } = await run({
      'a.ts': `export class Repo {}
export class Svc { constructor(protected readonly repo: Repo, plain: number) {} }
`,
    });
    expect(ents(get(graph, 'type:a.ts#Svc'))).toEqual([
      ['field:#repo', 'Repo'],
      ['method:+constructor(repo: Repo, plain: number)', ''],
    ]);
    expect(edgeAttr(graph, 'type:a.ts#Svc', 'type:a.ts#Repo', 'via')).toBe('repo');
  });

  it('TypeScript: at most 6 parameters are shown, then ", …"; untyped parameters are just names; defaults never show', async () => {
    const { graph } = await run({
      'a.ts': `export class P {
  six(a: number, b: number, c: number, d: number, e: number, f: number): void {}
  seven(a: number, b: number, c: number, d: number, e: number, f: number, g: number): void {}
  bare(x, y = 1) {}
}
`,
    });
    expect(ents(get(graph, 'type:a.ts#P'))).toEqual([
      ['method:+six(a: number, b: number, c: number, d: number, e: number, f: number)', 'void'],
      [
        'method:+seven(a: number, b: number, c: number, d: number, e: number, f: number, …)',
        'void',
      ],
      ['method:+bare(x, y)', ''],
    ]);
  });

  it('Python: methods omit self/cls, defaults are dropped, parameter count is capped at 6', async () => {
    const { graph } = await run({
      'm.py': `class K:
    def m(self, a, b: int = 3):
        pass

    @classmethod
    def c(cls, x):
        pass

    @staticmethod
    def s(x, y: int) -> int:
        return 1

    def many(self, a, b, c, d, e, f, g):
        pass
`,
    });
    expect(ents(get(graph, 'type:m.py#K'))).toEqual([
      ['method:+m(a, b: int)', ''],
      ['method:+c(x)', ''],
      ['method:+s(x, y: int)', 'int'],
      ['method:+many(a, b, c, d, e, f, …)', ''],
    ]);
  });

  it('complex types (object literals, function types, string literal types) are written empty; references, dots, generics and unions are kept', async () => {
    const { graph } = await run({
      'a.ts': `export class X {
  a: { k: number };
  b: (n: number) => void;
  c: 'on' | 'off';
  d: Array<number>;
  e: ns.Thing;
  f: number | null;
  g(): { z: number } { return null as any; }
}
`,
    });
    expect(ents(get(graph, 'type:a.ts#X'))).toEqual([
      ['field:+a', ''],
      ['field:+b', ''],
      ['field:+c', ''],
      ['field:+d', 'Array<number>'],
      ['field:+e', 'ns.Thing'],
      ['field:+f', 'number | null'],
      ['method:+g()', ''],
    ]);
  });

  it('Python: class-level and self.x fields, underscore naming, fields before methods', async () => {
    const { graph } = await run({
      'm.py': `class K:
    a: int = 1
    _b = 2
    __c: str = "s"

    def __init__(self, v):
        self.x = v
        self._y = v
        self.__z = v

    def run(self, n: int) -> str:
        self.w = None
        return "r"
`,
    });
    expect(ents(get(graph, 'type:m.py#K'))).toEqual([
      ['field:+a', 'int'],
      ['field:#_b', ''],
      ['field:-__c', 'str'],
      ['field:+x', ''],
      ['field:#_y', ''],
      ['field:-__z', ''],
      ['field:+w', ''],
      ['method:+__init__(v)', ''],
      ['method:+run(n: int)', 'str'],
    ]);
  });

  it('Java: private, protected, public and package-private (~) symbols; constructor is a method named after the class; interface members are public', async () => {
    const { graph } = await run({
      'p/K.java': `package p;
public class K {
  int a;
  public String b;
  private int c;
  protected long d;
  static final int E = 5;
  K() {}
  void m1() {}
  public int m2(int x, String y) { return 0; }
  private void m3() {}
  protected static String m4() { return ""; }
}
interface Api { int MAX = 1; void run(); String name(int a); }
`,
    });
    expect(ents(get(graph, 'type:p/K.java#K'))).toEqual([
      ['field:~a', 'int'],
      ['field:+b', 'String'],
      ['field:-c', 'int'],
      ['field:#d', 'long'],
      ['field:~E', 'int'],
      ['method:~K()', ''],
      ['method:~m1()', 'void'],
      ['method:+m2(x: int, y: String)', 'int'],
      ['method:-m3()', 'void'],
      ['method:#m4()', 'String'],
    ]);
    const api = ents(get(graph, 'type:p/K.java#Api'));
    expect(api.filter(([k]) => k.startsWith('method:'))).toEqual([
      ['method:+run()', 'void'],
      ['method:+name(a: int)', 'String'],
    ]);
    // SPEC-GAP: interface constants are not mentioned; a declared field of an interface reads as a public field.
    expect(api.filter(([k]) => k.startsWith('field:'))).toEqual([['field:+MAX', 'int']]);
  });

  it('Java: enum constants are public fields with empty type; record components are private fields', async () => {
    const { graph } = await run({
      'p/M.java': `package p;
enum Lvl { LOW, HIGH; int w; int get() { return 1; } }
record Pt(int x, String y) { int sum() { return x; } }
`,
    });
    expect(ents(get(graph, 'type:p/M.java#Lvl'))).toEqual([
      ['field:+LOW', ''],
      ['field:+HIGH', ''],
      ['field:~w', 'int'],
      ['method:~get()', 'int'],
    ]);
    expect(ents(get(graph, 'type:p/M.java#Pt'))).toEqual([
      ['field:-x', 'int'],
      ['field:-y', 'String'],
      ['method:~sum()', 'int'],
    ]);
  });

  it('memberLimit keeps fields first, reports membersTruncated, summary.members and truncated: members', async () => {
    const files = {
      'a.ts': `export class M {
  f1: number;
  m1(): void {}
  f2: string;
  m2(): void {}
  f3: boolean;
  m3(): void {}
  m4(): void {}
}
`,
    };
    const cases: [number, string[], number | undefined, [number, number, number]][] = [
      [5, ['field:+f1', 'field:+f2', 'field:+f3', 'method:+m1()', 'method:+m2()'], 2, [3, 2, 2]],
      [2, ['field:+f1', 'field:+f2'], 5, [2, 0, 5]],
      [0, [], 7, [0, 0, 7]],
      [
        7,
        [
          'field:+f1',
          'field:+f2',
          'field:+f3',
          'method:+m1()',
          'method:+m2()',
          'method:+m3()',
          'method:+m4()',
        ].slice(0, 7),
        undefined,
        [3, 4, 0],
      ],
    ];
    for (const [limit, keys, trunc, [fields, methods, dropped]] of cases) {
      const { graph, result } = await run(files, { memberLimit: limit });
      const n = get(graph, 'type:a.ts#M');
      expect(
        ents(n).map(([k]) => k),
        `limit ${limit}`,
      ).toEqual(keys);
      expect(n.attrs.membersTruncated, `limit ${limit}`).toBe(trunc);
      expect(result.truncated.includes('members')).toBe(trunc !== undefined);
      expect(result.summary.members).toEqual({ fields, methods, dropped });
    }
  });
});

describe('edges', () => {
  it('TypeScript: extends/implements go from the subtype; interfaces extend interfaces; sorted by (source, target, kind)', async () => {
    const { graph } = await run({
      'a.ts': `export interface A {}
export interface B {}
export interface C extends A, B {}
export class Base {}
export class D extends Base implements A, B {}
export abstract class E extends D {}
`,
    });
    expect(ek(graph)).toEqual(
      [
        'a.ts#C>a.ts#A:extends',
        'a.ts#C>a.ts#B:extends',
        'a.ts#D>a.ts#Base:extends',
        'a.ts#D>a.ts#A:implements',
        'a.ts#D>a.ts#B:implements',
        'a.ts#E>a.ts#D:extends',
      ].sort(),
    );
    const tuples = graph.edges.map((e) => [e.source, e.target, e.kind]);
    const sorted = [...tuples].sort((x, y) => {
      for (let i = 0; i < 3; i++) {
        if (x[i]! < y[i]!) return -1;
        if (x[i]! > y[i]!) return 1;
      }
      return 0;
    });
    expect(tuples).toEqual(sorted);
    expect(graph.edges.some((e) => e.unresolved)).toBe(false);
  });

  it('Java: extends, implements (class, enum, record), interface extends several interfaces, generic bases resolve by plain name', async () => {
    const { graph } = await run({
      'p/All.java': `package p;
interface A {}
interface B {}
interface C extends A, B {}
class Base {}
class D extends Base implements A, B {}
enum En implements A { X }
record R(int v) implements B {}
class Box<T> extends Base {}
class Sub extends Box<String> {}
`,
    });
    expect(ek(graph)).toEqual(
      [
        'p/All.java#C>p/All.java#A:extends',
        'p/All.java#C>p/All.java#B:extends',
        'p/All.java#D>p/All.java#Base:extends',
        'p/All.java#D>p/All.java#A:implements',
        'p/All.java#D>p/All.java#B:implements',
        'p/All.java#En>p/All.java#A:implements',
        'p/All.java#R>p/All.java#B:implements',
        'p/All.java#Box>p/All.java#Base:extends',
        'p/All.java#Sub>p/All.java#Box:extends',
      ].sort(),
    );
  });

  it('Python: several bases are several extends edges; Base[T] resolves to Base', async () => {
    const { graph } = await run({
      'm.py': `class A:
    pass

class B:
    pass

class C(A, B):
    pass

class Box(A):
    pass

class Sub(Box[int]):
    pass
`,
    });
    expect(ek(graph)).toEqual(
      [
        'm.py#C>m.py#A:extends',
        'm.py#C>m.py#B:extends',
        'm.py#Box>m.py#A:extends',
        'm.py#Sub>m.py#Box:extends',
      ].sort(),
    );
  });

  it('association follows T, T | null, Optional[T], List<T> only when T is an analyzed type', async () => {
    const ts = await run({
      'a.ts': `export class Repo {}
export class A1 { r: Repo; }
export class A2 { r: Repo | null; }
export class A4 { r: string; }
export class A5 { r: Array<number>; }
`,
    });
    expect(ek(ts.graph)).toEqual(
      ['a.ts#A1>a.ts#Repo:association', 'a.ts#A2>a.ts#Repo:association'].sort(),
    );
    const py = await run({
      'm.py': `from typing import Optional

class Repo:
    pass

class P1:
    r: Repo

class P2:
    r: Optional[Repo]

class P4:
    r: str
`,
    });
    expect(ek(py.graph)).toEqual([
      'm.py#P1>m.py#Repo:association',
      'm.py#P2>m.py#Repo:association',
    ]);
    const java = await run({
      'p/J.java': `package p;
import java.util.List;
class Repo {}
class J1 { Repo r; }
class J2 { List<Repo> r; }
class J3 { String s; List<String> ls; }
`,
    });
    expect(ek(java.graph)).toEqual([
      'p/J.java#J1>p/J.java#Repo:association',
      'p/J.java#J2>p/J.java#Repo:association',
    ]);
  });

  it('association through Repo[], Array<Repo> and Python List[Repo]', async () => {
    // SPEC-GAP: the spec lists T, T | null, Optional[T], List<T>; arrays, Array<T> and Python List[T] are not named,
    // but "an analyzed type named by one of its fields' declared types" reads as including them.
    const ts = await run({
      'a.ts':
        'export class Repo {}\nexport class A { r: Repo[]; }\nexport class B { r: Array<Repo>; }\n',
    });
    const py = await run({
      'm.py': 'from typing import List\n\nclass Repo:\n    pass\n\nclass P:\n    r: List[Repo]\n',
    });
    expect({
      'Repo[]': ek(ts.graph).includes('a.ts#A>a.ts#Repo:association'),
      'Array<Repo>': ek(ts.graph).includes('a.ts#B>a.ts#Repo:association'),
      'List[Repo]': ek(py.graph).includes('m.py#P>m.py#Repo:association'),
    }).toEqual({ 'Repo[]': true, 'Array<Repo>': true, 'List[Repo]': true });
  });

  it('association via is the first field name (sorted) and count appears only for several fields', async () => {
    const { graph } = await run({
      'a.ts': `export class Repo {}
export class Other {}
export class Many { zeta: Repo; beta: Other; alpha: Repo; mid: Repo | null; run(r: Repo): void {} }
export class One { only: Repo; }
`,
    });
    expect(ek(graph, 'association')).toEqual(
      [
        'a.ts#Many>a.ts#Repo:association',
        'a.ts#Many>a.ts#Other:association',
        'a.ts#One>a.ts#Repo:association',
      ].sort(),
    );
    const id = (n: string) => `type:a.ts#${n}`;
    expect(edgeAttr(graph, id('Many'), id('Repo'), 'via')).toBe('alpha');
    expect(edgeAttr(graph, id('Many'), id('Repo'), 'count')).toBe(3);
    expect(edgeAttr(graph, id('Many'), id('Other'), 'via')).toBe('beta');
    expect(edgeAttr(graph, id('Many'), id('Other'), 'count')).toBeUndefined();
    expect(edgeAttr(graph, id('One'), id('Repo'), 'via')).toBe('only');
    expect(edgeAttr(graph, id('One'), id('Repo'), 'count')).toBeUndefined();
  });

  it('self associations and self uses are never emitted', async () => {
    const { graph } = await run(
      {
        'a.ts': `export class N { next: N | null; kids: N[]; clone(n: N): N { return n; } }
export class Q { n: N; }
`,
        'p/J.java': 'package p;\nclass J { J next; J self() { return this; } }\n',
      },
      { includeSignatureTypes: true },
    );
    expect(ek(graph)).toEqual(['a.ts#Q>a.ts#N:association']);
  });

  it('uses edges exist only with includeSignatureTypes, from parameter and return types, via the first method', async () => {
    const files = {
      'a.ts': `export class Repo {}
export class Out {}
export class Svc {
  alpha(r: Repo): void {}
  beta(): Out { return null as any; }
  gamma(x: number): string { return ''; }
}
`,
    };
    const off = await run(files);
    expect(off.graph.edges).toEqual([]);
    const on = await run(files, { includeSignatureTypes: true });
    expect(ek(on.graph)).toEqual(['a.ts#Svc>a.ts#Out:uses', 'a.ts#Svc>a.ts#Repo:uses']);
    expect(edgeAttr(on.graph, 'type:a.ts#Svc', 'type:a.ts#Repo', 'via')).toBe('alpha');
    expect(edgeAttr(on.graph, 'type:a.ts#Svc', 'type:a.ts#Out', 'via')).toBe('beta');
  });
});

describe('reference resolution', () => {
  it('TypeScript: through re-export chains, export *, namespace imports and aliases; a name not imported does not resolve', async () => {
    const { graph } = await run({
      'src/repo.ts': 'export class Repo {}\nexport interface Store {}\n',
      'src/lib.ts': "export { Repo } from './repo';\n",
      'src/all.ts': "export * from './repo';\n",
      'src/c1.ts': "import { Repo } from './lib';\nexport class C1 extends Repo {}\n",
      'src/c2.ts': "import { Store } from './all';\nexport class C2 implements Store {}\n",
      'src/c3.ts': "import * as r from './repo';\nexport class C3 extends r.Repo { s: r.Store; }\n",
      // SPEC-GAP: aliased imports are not mentioned; "resolves like analyze_calls" and "import binding" suggest yes.
      'src/c4.ts': "import { Repo as R } from './repo';\nexport class C4 extends R {}\n",
      'src/c5.ts': 'export class C5 extends Repo {}\n',
    });
    const keys = ek(graph);
    expect(keys.filter((k) => !k.includes('c5.ts'))).toEqual(
      [
        'src/c1.ts#C1>src/repo.ts#Repo:extends',
        'src/c2.ts#C2>src/repo.ts#Store:implements',
        'src/c3.ts#C3>src/repo.ts#Repo:extends',
        'src/c3.ts#C3>src/repo.ts#Store:association',
        'src/c4.ts#C4>src/repo.ts#Repo:extends',
      ].sort(),
    );
    const c5 = keys.filter((k) => k.startsWith('src/c5.ts'));
    expect(c5).toHaveLength(1);
    expect(c5[0]).toMatch(/^src\/c5\.ts#C5>unresolved:[a-z-]+:Repo:extends$/);
  });

  it('Python: relative imports (. and ..), from . import module, and dotted imports', async () => {
    const { graph } = await run({
      'app/__init__.py': '',
      'app/base.py': 'class Base:\n    pass\n',
      'app/sub/__init__.py': '',
      'app/sub/helper.py': 'class Helper:\n    pass\n',
      'app/sub/mod.py': `from ..base import Base
from .helper import Helper
from . import helper

class M(Base):
    pass

class N(Helper):
    pass

class O(helper.Helper):
    pass
`,
      'app/top.py': 'import app.base\n\nclass T(app.base.Base):\n    pass\n',
    });
    expect(ek(graph)).toEqual(
      [
        'app/sub/mod.py#M>app/base.py#Base:extends',
        'app/sub/mod.py#N>app/sub/helper.py#Helper:extends',
        'app/sub/mod.py#O>app/sub/helper.py#Helper:extends',
        'app/top.py#T>app/base.py#Base:extends',
      ].sort(),
    );
  });

  it('Java: same package, single-type import, wildcard import and own nested types resolve; a type from an unimported package does not', async () => {
    const { graph } = await run({
      'j/a/Base.java': 'package a;\npublic class Base {}\n',
      'j/a/Same.java': 'package a;\nclass Same extends Base {}\n',
      'j/b/Util.java': 'package b;\npublic class Util {}\n',
      'j/c/Main.java':
        'package c;\nimport b.Util;\nimport a.*;\nclass Main extends Base { Util u; }\n',
      'j/c/Holder.java':
        'package c;\nclass Holder { static class In {} class Kid extends In {} }\n',
      'j/d/Far.java': 'package d;\nclass Far extends Util {}\n',
    });
    const keys = ek(graph);
    expect(keys.filter((k) => !k.startsWith('j/d/'))).toEqual(
      [
        'j/a/Same.java#Same>j/a/Base.java#Base:extends',
        'j/c/Main.java#Main>j/a/Base.java#Base:extends',
        'j/c/Main.java#Main>j/b/Util.java#Util:association',
        'j/c/Holder.java#Holder.Kid>j/c/Holder.java#Holder.In:extends',
      ].sort(),
    );
    const far = keys.filter((k) => k.startsWith('j/d/'));
    expect(far).toHaveLength(1);
    // SPEC-GAP: Util is declared in an analyzed file but not in scope; unresolved or ext are both plausible,
    // but it must not resolve to the analyzed type.
    expect(far[0]).toMatch(
      /^j\/d\/Far\.java#Far>(unresolved:|ext:).*Util:?.*:extends$|Far>(unresolved:|ext:)[^>]*Util[^>]*:extends$/,
    );
  });
});

describe('external and unresolved bases', () => {
  it('bases bound to external packages become ext:<package>#<written name> nodes flagged unresolved', async () => {
    const { graph } = await run({
      'e.ts': `import { Injectable } from '@angular/core';
import * as React from 'react';
import { Thing } from 'lodash/fp';
export class A extends Injectable {}
export class B extends React.Component {}
export class C extends Thing {}
`,
      'w.py': `from collections import OrderedDict
import abc

class Z(OrderedDict):
    pass

class Y(abc.ABC):
    pass
`,
      'X.java': 'public class X extends Exception implements Runnable {}\n',
    });
    const want: Record<string, string> = {
      'type:e.ts#A': 'ext:@angular/core#Injectable',
      'type:e.ts#B': 'ext:react#React.Component',
      // SPEC-GAP: the package of a deep import ('lodash/fp') is assumed to be the package root.
      'type:e.ts#C': 'ext:lodash#Thing',
      'type:w.py#Z': 'ext:collections#OrderedDict',
      'type:w.py#Y': 'ext:abc#abc.ABC',
    };
    for (const [src, ext] of Object.entries(want)) {
      const n = get(graph, ext);
      expect([n.kind, n.unresolved, n.reason], ext).toEqual(['external', true, 'external-package']);
      const e = graph.edges.find((x) => x.source === src && x.target === ext);
      expect(e?.kind, ext).toBe('extends');
      expect(e?.unresolved).toBe(true);
      expect(e?.reason).toBeTruthy();
    }
    // SPEC-GAP: the package name of java.lang-style simple names is not stated; only the shape is checked.
    for (const name of ['Exception', 'Runnable']) {
      const n = graph.nodes.find((x) => x.id.startsWith('ext:') && x.id.endsWith(`#${name}`));
      expect(n?.kind, name).toBe('external');
      expect(n?.unresolved).toBe(true);
    }
    const x = graph.edges.filter((e) => e.source === 'type:X.java#X');
    expect(x.map((e) => e.kind).sort()).toEqual(['extends', 'implements']);
  });

  it('a name declared nowhere is unresolved:not-found; two analyzed types of that name in scope is unresolved:ambiguous', async () => {
    const { graph } = await run({
      'a.ts': 'export class A extends Nowhere implements Alsonowhere {}\n',
      'm.py': 'class P(Missing):\n    pass\n',
      'j/p1/Dup.java': 'package p1;\npublic class Dup {}\n',
      'j/p2/Dup.java': 'package p2;\npublic class Dup {}\n',
      'j/m/X.java': 'package m;\nimport p1.*;\nimport p2.*;\nclass X extends Dup {}\n',
      'j/m/Y.java': 'package m;\nclass Y extends Missing {}\n',
    });
    expect(
      ek(graph, 'extends').filter(
        (k) => !k.startsWith('j/p') && !k.startsWith('j/m/X') && !k.startsWith('j/m/Y'),
      ),
    ).toEqual(
      [
        'a.ts#A>unresolved:not-found:Nowhere:extends',
        'm.py#P>unresolved:not-found:Missing:extends',
      ].sort(),
    );
    expect(ek(graph, 'implements')).toEqual(['a.ts#A>unresolved:not-found:Alsonowhere:implements']);
    for (const id of [
      'unresolved:not-found:Nowhere',
      'unresolved:not-found:Alsonowhere',
      'unresolved:not-found:Missing',
    ]) {
      const n = get(graph, id);
      expect([n.kind, n.unresolved], id).toEqual(['unresolved', true]);
      expect(n.reason, id).toBeTruthy();
    }
    expect(
      graph.edges
        .filter((e) => e.target.startsWith('unresolved:'))
        .every((e) => e.unresolved && e.reason),
    ).toBe(true);
    // A Java simple name declared nowhere and imported from nowhere: "not-found" by the spec's definition.
    // SPEC-GAP: java.lang-style simple names become ext nodes, but the spec does not say how a name that is not in
    // java.lang is told apart.
    expect(ek(graph, 'extends').filter((k) => k.startsWith('j/m/Y'))).toEqual([
      'j/m/Y.java#Y>unresolved:not-found:Missing:extends',
    ]);
    // two wildcard imports, each bringing an analyzed type named Dup
    expect(ek(graph, 'extends').filter((k) => k.startsWith('j/m/X'))).toEqual([
      'j/m/X.java#X>unresolved:ambiguous:Dup:extends',
    ]);
    const amb = get(graph, 'unresolved:ambiguous:Dup');
    expect([amb.kind, amb.unresolved, !!amb.reason]).toEqual(['unresolved', true, true]);
  });
});

describe('ids, groups and summary', () => {
  it('duplicate declarations in one file get #2, #3 in declaration order', async () => {
    const { graph } = await run({
      'd.py': 'class A:\n    x: int\n\nclass A:\n    y: int\n\nclass A:\n    z: int\n',
      'n.ts':
        'namespace N { export class C { a: number } }\nnamespace M { export class C { b: number } }\n',
    });
    expect(typeIds(graph)).toEqual(['d.py#A', 'd.py#A#2', 'd.py#A#3', 'n.ts#C', 'n.ts#C#2']);
    expect(ents(get(graph, 'type:d.py#A'))).toEqual([['field:+x', 'int']]);
    expect(ents(get(graph, 'type:d.py#A#2'))).toEqual([['field:+y', 'int']]);
    expect(ents(get(graph, 'type:d.py#A#3'))).toEqual([['field:+z', 'int']]);
    expect(ents(get(graph, 'type:n.ts#C'))).toEqual([['field:+a', 'number']]);
    expect(ents(get(graph, 'type:n.ts#C#2'))).toEqual([['field:+b', 'number']]);
    expect(get(graph, 'type:d.py#A#2').label).toBe('A');
  });

  it('ids over 500 characters are cut, end in ~<8 hex>, stay unique; the label keeps the full name; short ids are untouched', async () => {
    // Class names themselves are kept below ~200 characters; the long id comes from a deep path.
    const dir = ['d', 'e', 'f'].map((c) => c.repeat(100)).join('/');
    const name = 'X'.repeat(199);
    const { graph } = await run({
      [`${dir}/a.ts`]: `export class ${name}1 {}\nexport class ${name}2 {}\nexport class Short {}\n`,
    });
    const longs = graph.nodes.filter((n) => (n.label ?? '').startsWith('XXXX'));
    expect(longs).toHaveLength(2);
    expect(new Set(longs.map((n) => n.id)).size).toBe(2);
    for (const n of longs) {
      expect(n.id.length).toBeLessThanOrEqual(500);
      expect(n.id).toMatch(/~[0-9a-f]{8}$/);
      expect((n.label ?? '').length).toBe(200);
    }
    expect(get(graph, `type:${dir}/a.ts#Short`).label).toBe('Short');
  });

  it('groupBy file: every file holding a type is a file:<path> group; files without types are not; provenance and attrs', async () => {
    const { graph } = await run(
      {
        'a.ts': '\n\nexport class A {}\n',
        'b.ts': 'export function f() {}\n',
        'c.py': 'class C:\n    pass\n',
        'x.txt': 'hello\n',
      },
      { groupBy: 'file' },
    );
    expect(graph.groups.map((g) => g.id).sort()).toEqual(['file:a.ts', 'file:c.py']);
    expect(get(graph, 'type:a.ts#A').group).toBe('file:a.ts');
    expect(get(graph, 'type:c.py#C').group).toBe('file:c.py');
    expect(graph.meta).toEqual({});
    expect(graph.provenance).toEqual({ analyzer: 'types', version: '0.1.0' });
    expect(get(graph, 'type:a.ts#A').attrs.file).toBe('a.ts');
    // SPEC-GAP: `line` is assumed to be 1-based.
    expect(get(graph, 'type:a.ts#A').attrs.line).toBe(3);
  });

  it('summary counters describe the IR', async () => {
    const { graph, result } = await run({
      'a.ts': `export class A { x: number; run(): void {} }
export class B extends A implements I {}
export interface I {}
export enum E { X }
`,
      'p.py': 'class P:\n    pass\n\nclass Q(P):\n    pass\n',
      'J.java': 'public class J implements Runnable { }\n',
    });
    const s = result.summary;
    expect([s.types, s.nodes, s.edges]).toEqual([7, 8, 4]);
    expect(s.byKind).toEqual({ class: 5, interface: 1, enum: 1 });
    expect(s.edgesByKind).toEqual({ extends: 2, implements: 2 });
    expect(s.externals).toBe(1);
    expect(s.members).toEqual({ fields: 2, methods: 1, dropped: 0 });
    // SPEC-GAP: the byLanguage keys are not listed; they must equal the nodes' attrs.language values.
    const langs = new Set(graph.nodes.map((n) => n.attrs.language).filter((l) => l !== undefined));
    expect(new Set(Object.keys(s.byLanguage))).toEqual(langs);
    expect(Object.values(s.byLanguage).sort()).toEqual([1, 2, 4]);
    expect(result.truncated).toEqual([]);
  });

  it('unresolved nodes and edges are counted by reason, shared by name, and removed by unresolved: false', async () => {
    const files = {
      'a.ts': 'export class A extends Nowhere {}\nexport class B extends Nowhere {}\n',
    };
    const one = await run({ 'a.ts': 'export class A extends Nowhere {}\n' });
    expect(one.result.summary.unresolved).toEqual({
      nodes: 1,
      edges: 1,
      byReason: { 'not-found': 1 },
    });
    expect(one.result.summary.externals).toBe(0);
    const two = await run(files);
    expect(two.graph.nodes.filter((n) => n.unresolved)).toHaveLength(1);
    expect(two.graph.edges).toHaveLength(2);
    const off = await run(files, { unresolved: false });
    expect(typeIds(off.graph)).toEqual(['a.ts#A', 'a.ts#B']);
    expect(off.graph.edges).toEqual([]);
    expect(off.result.summary.unresolved.nodes).toBe(0);
    expect(off.result.summary.unresolved.edges).toBe(0);
    expect(off.result.summary.nodes).toBe(2);
  });

  it('externals: false and unresolved: false remove exactly their nodes and edges, and the summary follows', async () => {
    const files = {
      'a.ts': `import { Component } from 'react';
export class Base {}
export class W extends Component {}
export class M extends Missing {}
export class S extends Base {}
`,
    };
    const all = await run(files);
    expect([all.graph.nodes.length, all.graph.edges.length, all.result.summary.externals]).toEqual([
      6, 3, 1,
    ]);
    const noExt = await run(files, { externals: false });
    expect(noExt.graph.nodes.some((n) => n.id.startsWith('ext:'))).toBe(false);
    expect(ek(noExt.graph)).toEqual([
      'a.ts#M>unresolved:not-found:Missing:extends',
      'a.ts#S>a.ts#Base:extends',
    ]);
    expect([
      noExt.result.summary.nodes,
      noExt.result.summary.edges,
      noExt.result.summary.externals,
    ]).toEqual([5, 2, 0]);
    const noUn = await run(files, { unresolved: false });
    expect(noUn.graph.nodes.some((n) => n.id.startsWith('unresolved:'))).toBe(false);
    expect(ek(noUn.graph)).toEqual([
      'a.ts#S>a.ts#Base:extends',
      'a.ts#W>ext:react#Component:extends',
    ]);
    expect([noUn.result.summary.nodes, noUn.result.summary.edges]).toEqual([5, 2]);
    const none = await run(files, { externals: false, unresolved: false });
    expect(ek(none.graph)).toEqual(['a.ts#S>a.ts#Base:extends']);
    expect(none.result.summary.nodes).toBe(4);
  });

  it('maxNodes truncates the diagram, reports nodes, and leaves a valid IR', async () => {
    const lines = ['export class C01 {}'];
    for (let i = 2; i <= 15; i++) {
      const n = String(i).padStart(2, '0');
      const p = String(i - 1).padStart(2, '0');
      lines.push(`export class C${n} extends C${p} {}`);
    }
    const files = { 'a.ts': `${lines.join('\n')}\n` };
    const cut = await run(files, { maxNodes: 10 });
    expect(cut.graph.nodes.length).toBeLessThanOrEqual(10);
    expect(cut.result.truncated).toContain('nodes');
    expect(cut.result.summary.nodes).toBe(cut.graph.nodes.length);
    expect(cut.result.summary.edges).toBe(cut.graph.edges.length);
    const full = await run(files, { maxNodes: 50 });
    expect(full.graph.nodes).toHaveLength(15);
    expect(full.graph.edges).toHaveLength(14);
    expect(full.result.truncated).not.toContain('nodes');
  });
});

describe('mermaid output', () => {
  const files = {
    'a.ts': `export interface Shape { area(): number }
export class Base implements Shape { private secret: number; area(): number { return 1; } }
export class Child extends Base { repo: Repo; }
export class Repo { name: string }
export class Svc { run(r: Repo): void {} }
`,
  };

  it('mermaid: true writes a valid classDiagram beside the IR with every relation arrow and the member lines', async () => {
    const { graph, result } = await run(files, {
      mermaid: true,
      name: 'demo',
      includeSignatureTypes: true,
    });
    expect(ek(graph)).toEqual(
      [
        'a.ts#Base>a.ts#Shape:implements',
        'a.ts#Child>a.ts#Base:extends',
        'a.ts#Child>a.ts#Repo:association',
        'a.ts#Svc>a.ts#Repo:uses',
      ].sort(),
    );
    const m = result.mermaid!;
    expect(m.validate.ok).toBe(true);
    expect(Array.isArray(m.warnings)).toBe(true);
    expect(dirname(m.path)).toBe(dirname(result.graphFile.path));
    expect(m.path).toMatch(/\/demo-types-[0-9a-f]+\.mmd$/);
    expect(result.graphFile.path).toMatch(/\/demo-types-[0-9a-f]{12}\.json$/);
    const text = readFileSync(m.path, 'utf8');
    expect(m.bytes).toBe(statSync(m.path).size);
    expect(text.startsWith('classDiagram')).toBe(true);
    const count = (s: string) => text.split('\n').filter((l) => l.includes(s)).length;
    expect([count('<|--'), count('<|..'), count('-->'), count('..>')]).toEqual([1, 1, 1, 1]);
    for (const piece of ['+area()', 'Shape', 'Child']) expect(text).toContain(piece);
    expect(text).toMatch(/^\s*n\d+ : -.*secret$/m);
    expect(text).toMatch(/^\s*n\d+ : \+.*name$/m);
  });

  it('is off by default (no .mmd written); more than 50 members on a class are cut by Mermaid and reported there', async () => {
    const a = await run(files);
    expect(a.result.mermaid).toBeUndefined();
    expect(readdirSync(dirname(a.result.graphFile.path)).some((f) => f.endsWith('.mmd'))).toBe(
      false,
    );
    const fields = Array.from({ length: 60 }, (_, i) => `  f${i}: number;`).join('\n');
    const b = await run(
      { 'a.ts': `export class Big {\n${fields}\n}\n` },
      { memberLimit: 200, mermaid: true },
    );
    expect(ents(get(b.graph, 'type:a.ts#Big'))).toHaveLength(60);
    expect(b.graph.nodes[0]!.attrs.membersTruncated).toBeUndefined();
    expect(b.result.mermaid!.validate.ok).toBe(true);
    expect(b.result.mermaid!.truncated).toContain('members');
    expect(existsSync(b.result.mermaid!.path)).toBe(true);
  });
});

describe('determinism, hostile content, marks, discovery', () => {
  const mixed: Record<string, string> = {
    'src/a.ts': 'export class A { r: B; }\nexport class B extends A {}\n',
    'p.py': 'class P:\n    x: int\n',
    'j/J.java': 'package j;\npublic class J extends Missing {}\n',
  };

  it('the same tree gives byte-identical IR and file names, whatever the creation order or location', async () => {
    const a = await run(mixed);
    const b = await run(Object.fromEntries(Object.entries(mixed).reverse()));
    const again = await runTypes(a.fx);
    expect(b.result.graphFile.name).toBe(a.result.graphFile.name);
    expect(again.result.graphFile.name).toBe(a.result.graphFile.name);
    const bytes = (r: { result: { graphFile: { path: string } } }) =>
      readFileSync(r.result.graphFile.path, 'utf8');
    expect(bytes(b)).toBe(bytes(a));
    expect(bytes(again)).toBe(bytes(a));
    expect(b.result.summary).toEqual(a.result.summary);
  });

  it('no initializer, default, string literal, template, enum value, annotation argument, docstring or comment reaches the IR', async () => {
    const { graph, result } = await run({
      'a.ts': `// SECRET-C1
/* SECRET-C2 */
@Component({ selector: 'SECRET-D1' })
export class A {
  token: string = "SECRET-V1";
  tpl = \`SECRET-T1\`;
  kind: 'SECRET-L1' | 'x' = 'x';
  run(p = "SECRET-P1", q: number = 5): string { return "SECRET-R1"; }
}
export enum E { One = "SECRET-E1", Two = 2 }
export type O = { lit: 'SECRET-L2'; n: 10 };
`,
      'b.py': `"""SECRET-DOC1"""
from typing import Literal

@register("SECRET-D2")
class B:
    """SECRET-DOC2"""
    x: Literal["SECRET-L3"] = "SECRET-V2"

    def f(self, p="SECRET-P2", *, q=3) -> str:
        """SECRET-DOC3"""
        self.y = "SECRET-V3"
        return "SECRET-R2"
`,
      'C.java': `@SuppressWarnings("SECRET-A1")
public class C {
  static final String K = "SECRET-J1";
  @Deprecated(since = "SECRET-A2") int f = 7;
  void m(String s) { String t = "SECRET-J2"; } // SECRET-C3
}
enum En { A("SECRET-J3"), B("SECRET-J4"); En(String s) {} }
record R(int a) { R { String z = "SECRET-J5"; } }
`,
    });
    expect(JSON.stringify(graph)).not.toMatch(/SECRET/);
    expect(JSON.stringify(result)).not.toMatch(/SECRET/);
    expect(readFileSync(result.graphFile.path, 'utf8')).not.toMatch(/SECRET/);
  });

  it('marks are sorted unique decorator/annotation names without their arguments', async () => {
    const { graph } = await run({
      'm.py': '@zeta\n@alpha\nclass X:\n    pass\n\nclass Plain:\n    pass\n',
      'Y.java': '@Entity\n@Deprecated\npublic class Y {}\n',
      'z.ts': '@Injectable()\nexport class Z {}\n',
    });
    const marks = (id: string) => String(get(graph, id).attrs.marks).split(/,\s*/);
    expect(marks('type:m.py#X')).toEqual(['alpha', 'zeta']);
    expect(marks('type:Y.java#Y')).toEqual(['Deprecated', 'Entity']);
    expect(get(graph, 'type:m.py#Plain').attrs.marks).toBeUndefined();
    expect(marks('type:z.ts#Z')).toEqual(['Injectable']);
  });

  it('.gitignore and vendored directories are respected; a file with a syntax error does not fail the run', async () => {
    const files = {
      '.gitignore': 'skipme.ts\n',
      'skipme.ts': 'export class S {}\n',
      'keep.ts': 'export class K {}\n',
      'node_modules/p/x.ts': 'export class V {}\n',
      'bad.ts': 'export class Good {}\nexport class Broken { foo( {{{ \n',
    };
    const a = await run(files);
    const ids = typeIds(a.graph);
    expect(ids).toContain('keep.ts#K');
    expect(ids).toContain('bad.ts#Good');
    expect(ids).not.toContain('skipme.ts#S');
    expect(ids.some((i) => i.startsWith('node_modules/'))).toBe(false);
    const b = await run(files, { respectGitignore: false });
    expect(typeIds(b.graph)).toContain('skipme.ts#S');
    expect(typeIds(b.graph).some((i) => i.startsWith('node_modules/'))).toBe(false);
  });
});

describe('properties', () => {
  const CLASS_ARB = fc.array(
    fc.record({
      hasExt: fc.boolean(),
      ext: fc.nat(),
      hasAssoc: fc.boolean(),
      assoc: fc.nat(),
    }),
    { minLength: 2, maxLength: 6 },
  );

  function model(spec: { hasExt: boolean; ext: number; hasAssoc: boolean; assoc: number }[]) {
    return spec.map((s, i) => ({
      name: `K${i}`,
      ext: s.hasExt && i > 0 ? `K${s.ext % i}` : undefined,
      assoc: s.hasAssoc && i > 0 ? `K${s.assoc % i}` : undefined,
    }));
  }
  type M = ReturnType<typeof model>;
  const classSrc = (c: M[number]): string =>
    `export class ${c.name}${c.ext ? ` extends ${c.ext}` : ''} { ${c.assoc ? `f: ${c.assoc};` : ''} }`;
  const expectedEdges = (m: M): string[] =>
    m
      .flatMap((c) => [
        ...(c.ext ? [`${c.name}>${c.ext}:extends`] : []),
        ...(c.assoc ? [`${c.name}>${c.assoc}:association`] : []),
      ])
      .sort();
  /** name-level view: edges as `Source>Target:kind` and members per class name. */
  function byName(g: Graph) {
    const label = new Map(g.nodes.map((n) => [n.id, n.label]));
    return {
      edges: g.edges.map((e) => `${label.get(e.source)}>${label.get(e.target)}:${e.kind}`).sort(),
      nodes: g.nodes.map((n) => [n.label, n.kind, JSON.stringify(ents(n))].join('|')).sort(),
    };
  }

  it('property: the same classes split over files or merged into one file give the same types, members and edges', async () => {
    await fc.assert(
      fc.asyncProperty(CLASS_ARB, async (spec) => {
        const m = model(spec);
        const merged = await run({ 'all.ts': `${m.map(classSrc).join('\n')}\n` });
        const split: Record<string, string> = {};
        for (const c of m) {
          const need = [...new Set([c.ext, c.assoc].filter((x): x is string => !!x))];
          const imports = need
            .map((n) => `import { ${n} } from './${n.toLowerCase()}';`)
            .join('\n');
          split[`src/${c.name.toLowerCase()}.ts`] = `${imports}\n${classSrc(c)}\n`;
        }
        const sp = await run(split);
        const a = byName(merged.graph);
        const b = byName(sp.graph);
        expect(a.edges).toEqual(expectedEdges(m));
        expect(b).toEqual(a);
        expect(sp.result.truncated).toEqual([]);
        for (const e of sp.graph.edges) expect(e.source).not.toBe(e.target);
      }),
      { numRuns: 12 },
    );
  }, 120_000);

  it('property: adding an unrelated file (even with colliding class names) changes nothing else', async () => {
    const base = {
      'src/a.ts': 'export class Repo { n: number }\nexport class Svc extends Repo { r: Repo; }\n',
      'src/b.ts': "import { Component } from 'react';\nexport class W extends Component {}\n",
    };
    const ref = await run(base);
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.constantFrom('Repo', 'Svc', 'W', 'Zed', 'Qux'), {
          minLength: 1,
          maxLength: 4,
        }),
        async (names) => {
          const extra = names.map((n) => `class ${n}:\n    pass\n`).join('\n');
          const withExtra = await run({ ...base, 'u.py': extra });
          const keep = <T extends { id: string }>(xs: T[]) =>
            xs.filter((x) => !x.id.startsWith('type:u.py#') && x.id !== 'file:u.py');
          expect(keep(withExtra.graph.nodes)).toEqual(ref.graph.nodes);
          expect(withExtra.graph.edges).toEqual(ref.graph.edges);
          expect(keep(withExtra.graph.groups)).toEqual(ref.graph.groups);
          expect(typeIds(withExtra.graph).filter((i) => i.startsWith('u.py#'))).toEqual(
            names.map((n) => `u.py#${n}`).sort(),
          );
        },
      ),
      { numRuns: 10 },
    );
  }, 120_000);

  it('property: the order in which files are created never changes the IR bytes or the file name', async () => {
    const files: Record<string, string> = {
      'src/repo.ts': 'export class Repo {}\nexport interface Store {}\n',
      'src/lib.ts': "export { Repo } from './repo';\n",
      'src/c1.ts': "import { Repo } from './lib';\nexport class C1 extends Repo { s: Missing; }\n",
      'app/__init__.py': '',
      'app/base.py': 'class Base:\n    pass\n',
      'app/mod.py': 'from .base import Base\n\nclass M(Base):\n    pass\n',
      'j/a/A.java': 'package a;\npublic class A {}\n',
      'j/b/B.java': 'package b;\nimport a.*;\nclass B extends A implements Runnable {}\n',
    };
    const ref = await run(files);
    const refBytes = readFileSync(ref.result.graphFile.path, 'utf8');
    const entries = Object.entries(files);
    await fc.assert(
      fc.asyncProperty(
        fc.shuffledSubarray(entries, { minLength: entries.length, maxLength: entries.length }),
        async (perm) => {
          const r = await run(Object.fromEntries(perm));
          expect(r.result.graphFile.name).toBe(ref.result.graphFile.name);
          expect(readFileSync(r.result.graphFile.path, 'utf8')).toBe(refBytes);
        },
      ),
      { numRuns: 6 },
    );
  }, 120_000);

  it('property: for any memberLimit, fields are kept before methods and the dropped count is exact', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 0, max: 14 }),
        async (f, m, limit) => {
          const body = [
            ...Array.from({ length: m }, (_, i) => `  m${i}(): void {}`),
            ...Array.from({ length: f }, (_, i) => `  f${i}: number;`),
          ].join('\n');
          const { graph, result } = await run(
            { 'a.ts': `export class X {\n${body}\n}\n` },
            { memberLimit: limit },
          );
          const keptF = Math.min(limit, f);
          const keptM = Math.min(Math.max(limit - f, 0), m);
          const dropped = Math.max(0, f + m - limit);
          const n = get(graph, 'type:a.ts#X');
          expect(ents(n).map(([k]) => k)).toEqual([
            ...Array.from({ length: keptF }, (_, i) => `field:+f${i}`),
            ...Array.from({ length: keptM }, (_, i) => `method:+m${i}()`),
          ]);
          expect(n.attrs.membersTruncated).toBe(dropped > 0 ? dropped : undefined);
          expect(result.truncated.includes('members')).toBe(dropped > 0);
          expect(result.summary.members).toEqual({ fields: keptF, methods: keptM, dropped });
        },
      ),
      { numRuns: 15 },
    );
  }, 120_000);

  it('property: no random string literal, default, comment or docstring ever reaches the IR', async () => {
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[A-Za-z0-9]{6,12}$/), async (body) => {
        const s = `SECRETQ${body}`;
        const { graph, result } = await run({
          'a.ts': `// ${s}\nexport class A { t: string = "${s}"; run(p = "${s}"): string { return '${s}'; } }\n`,
          'b.py': `class B:\n    """${s}"""\n    t: str = "${s}"\n    # ${s}\n    def f(self, p="${s}"):\n        self.y = "${s}"\n`,
          'C.java': `public class C { String t = "${s}"; /* ${s} */ void m() { String q = "${s}"; } }\n`,
        });
        expect(typeIds(graph)).toEqual(['C.java#C', 'a.ts#A', 'b.py#B']);
        expect(JSON.stringify(graph)).not.toContain('SECRETQ');
        expect(JSON.stringify(result)).not.toContain('SECRETQ');
      }),
      { numRuns: 10 },
    );
  }, 120_000);
});
