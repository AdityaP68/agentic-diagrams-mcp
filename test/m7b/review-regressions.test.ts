// Regressions for the independent M7b review (docs/plans/m7b-fixes.md): each test reproduces a finding.
import { afterEach, describe, expect, it } from 'vitest';
import { fitId } from '../../src/symbols/ids.ts';
import { TOTAL_CAPS, capTotals } from '../../src/symbols/load.ts';
import type { FileParse, FileSymbols } from '../../src/parse/types.ts';
import { edgeKeys, makeRepo, runCalls, runTypes, short, type Fixture } from '../helpers/m7b.ts';

let fx: Fixture | undefined;
afterEach(() => fx?.cleanup());

describe('H1: whole-run caps do not depend on arrival order', () => {
  const file = (fns: number): FileParse => {
    const symbols: FileSymbols = {
      types: [],
      fns: Array.from({ length: fns }, (_, i) => ({
        name: `f${i}`,
        kind: 'function' as const,
        line: 1,
        params: [],
        locals: [],
        nested: [],
      })),
      calls: [],
      bindings: [],
      reexports: [],
      jsx: [],
      locals: [],
      dropped: { types: 0, fns: 0, calls: 0, bindings: 0, jsx: 0, names: 0 },
    };
    return { status: 'ok', imports: [], loc: 1, symbols };
  };
  it('drops the same files for the same sorted input, and the first files within budget are kept', () => {
    const run = () => {
      const parses = Array.from({ length: 5 }, () => file(TOTAL_CAPS.fns / 4));
      const totals = { calls: 0, fns: 0, types: 0 };
      const truncated = new Set<string>();
      for (const p of parses) capTotals(p, totals, truncated);
      return parses.map((p) => p.symbols!.fns.length);
    };
    expect(run()).toEqual([
      TOTAL_CAPS.fns / 4,
      TOTAL_CAPS.fns / 4,
      TOTAL_CAPS.fns / 4,
      TOTAL_CAPS.fns / 4,
      0,
    ]);
    expect(run()).toEqual(run());
  });
});

describe('H2: duplicate names stay linear', () => {
  it('20,000 functions with the same name get unique ids quickly', async () => {
    fx = makeRepo({ 'a.py': 'def f(): pass\n'.repeat(20_000) }, 'm7br-');
    const t0 = Date.now();
    const { graph } = await runCalls(fx, { maxNodes: 50_000 });
    expect(Date.now() - t0).toBeLessThan(15_000);
    expect(new Set(graph.nodes.map((n) => n.id)).size).toBe(20_000);
  });
});

describe('H3: class and function ids never collide', () => {
  it('a function and a class with one name, a Java method and a nested class with one name', async () => {
    fx = makeRepo(
      {
        'a.js': 'function Foo() {}\nclass Foo {}\nfunction main() { new Foo(); }\n',
        'X.java':
          'class Outer { void Inner() {} static class Inner {} void m() { new Inner(); } }\n',
      },
      'm7br-',
    );
    const { graph } = await runCalls(fx);
    const ids = graph.nodes.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    const t = await runTypes(fx);
    const tids = t.graph.nodes.map((n) => n.id);
    expect(new Set(tids).size).toBe(tids.length);
  });
});

describe('H4: more than 20,000 groups flatten instead of producing an invalid IR', () => {
  it('22,500 classes with a method each', async () => {
    const files: Record<string, string> = {};
    for (let f = 0; f < 5; f++)
      files[`c${f}.ts`] = Array.from(
        { length: 4500 },
        (_, i) => `export class C${i} { m() {} }`,
      ).join('\n');
    fx = makeRepo(files, 'm7br-');
    const { graph, result } = await runCalls(fx, { maxNodes: 50_000 });
    expect(graph.nodes.length).toBe(22_500);
    expect(result.truncated).toContain('groups');
    const groupIds = new Set(graph.groups.map((g) => g.id));
    for (const n of graph.nodes)
      if (n.group !== undefined) expect(groupIds.has(n.group)).toBe(true);
  }, 120_000);
});

describe('H5: huge base lists', () => {
  it('a class naming 200,000 bases neither crashes nor loops', async () => {
    fx = makeRepo(
      {
        'a.py': `class B:\n    def m(self): pass\nclass A(${'B,'.repeat(200_000)} B): pass\na = A()\na.m()\n`,
      },
      'm7br-',
    );
    const { result } = await runCalls(fx);
    expect(result.summary.callSites.total).toBeGreaterThan(0);
    const t = await runTypes(fx);
    expect(t.graph.edges.filter((e) => e.kind === 'extends').length).toBeLessThanOrEqual(64);
  });
});

describe('H6: file text never reaches ids, labels or attrs', () => {
  it('comments inside member expressions, decorators, annotations and string annotations', async () => {
    fx = makeRepo(
      {
        'a.ts': `class A extends ns /* SECRET_ONE */ . Base {}\nfunction f() { new a /* SECRET_TWO */ . B(); }\n@registry["SECRET_THREE"] class D {}\n`,
        'b.py': [
          'from typing import Annotated',
          'class P:',
          '    x: Annotated[str, "hunter2password"] = 1',
          '    y: "some secret words" = 2',
          '    z: dict[str, "Hidden"] = 3',
          '@(deco  # SECRET_FOUR\n)',
          'class Q: pass',
          '',
        ].join('\n'),
        'C.java': `import a.b /* SECRET_FIVE */ .D;\nclass C extends p /* SECRET_SIX */ . Base { }\n`,
      },
      'm7br-',
    );
    const t = await runTypes(fx);
    const c = await runCalls(fx);
    for (const g of [t.graph, c.graph])
      expect(JSON.stringify(g)).not.toMatch(/SECRET|hunter2|secret words/);
    const x = t.graph.nodes.find((n) => n.id === 'type:b.py#P')!;
    expect(x.attrs['field:+x']).toBe('str');
    expect(x.attrs['field:+y']).toBe('');
  });
});

describe('M1-M3: shadowing and module scopes', () => {
  it('module-level code of each file has its own typed locals', async () => {
    fx = makeRepo(
      {
        'r.py': 'class Repo:\n    def save(self): pass\nclass Other:\n    def save(self): pass\n',
        'a.py': 'from r import Repo\nrepo = Repo()\nrepo.save()\n',
        'b.py': 'from r import Other\nrepo = Other()\nrepo.save()\n',
      },
      'm7br-',
    );
    const { graph } = await runCalls(fx);
    expect(short(edgeKeys(graph))).toEqual(
      [
        'a.py#(module)>r.py#Repo',
        'a.py#(module)>r.py#Repo.save',
        'b.py#(module)>r.py#Other',
        'b.py#(module)>r.py#Other.save',
      ].sort(),
    );
  });

  it('untyped parameters, loop variables and locals shadow module-level typed names and functions', async () => {
    fx = makeRepo(
      {
        'a.py': `class Repo:\n    def save(self): pass\nrepo = Repo()\ndef cb(): pass\ndef f(repo, cb):\n    repo.save()\n    cb()\ndef g(items):\n    for repo in items:\n        repo.save()\n`,
        'b.ts': `class Repo { save() {} }\nconst db = new Repo();\nfunction g() { let db = 1 as any; db.save(); }\nfunction cb() {}\nfunction h(cb: () => void) { cb(); const g2 = () => 1; g2(); }\n`,
      },
      'm7br-',
    );
    const { graph } = await runCalls(fx);
    expect(
      short(edgeKeys(graph)).filter((k) => /Repo\.save|#cb|#g2/.test(k.split('>')[1] ?? '')),
    ).toEqual([]);
  });
});

describe('M4-M7: attribution', () => {
  it('super() uses the extended class, never an interface', async () => {
    fx = makeRepo(
      {
        'a.ts': `interface I {}\nclass A extends Ext implements I { constructor() { super(); } }\n`,
      },
      'm7br-',
    );
    const { graph } = await runCalls(fx);
    expect(graph.edges.map((e) => e.target)).not.toContain('ctor:a.ts#I');
  });

  it('Java anonymous and local classes are not types or members of the enclosing type', async () => {
    fx = makeRepo(
      {
        'X.java': `class X { void helper() {} void run() { Runnable r = new Runnable() { int leaked = compute(); public void run() { helper(); } void helper() {} }; class Local { void m() {} } } int compute() { return 1; } }\n`,
        'l.ts': `function f() { class Local { m() {} } return Local; }\n`,
      },
      'm7br-',
    );
    const t = await runTypes(fx);
    const ids = t.graph.nodes.map((n) => n.id);
    expect(ids.join()).not.toMatch(/Local/);
    const x = t.graph.nodes.find((n) => n.id === 'type:X.java#X')!;
    expect(Object.keys(x.attrs).join()).not.toMatch(/leaked/);
    const c = await runCalls(fx);
    const keys = short(edgeKeys(c.graph));
    expect(keys).toContain('X.java#X.run>X.java#X.compute');
    expect(keys).not.toContain('X.java#X.run>X.java#X.helper');
  });

  it('computed and string method names own their calls (not the constructor)', async () => {
    fx = makeRepo(
      { 'a.ts': `function helper() {}\nclass A { constructor() {} ["x"]() { helper(); } }\n` },
      'm7br-',
    );
    const { graph } = await runCalls(fx);
    expect(short(edgeKeys(graph))).toEqual(['a.ts#A.[computed]>a.ts#helper']);
  });
});

describe('M8 and misc', () => {
  it('generic and array field types give associations', async () => {
    fx = makeRepo(
      {
        'J.java': `import java.util.List;\nclass Repo {}\nclass J2 { List<Repo> r; }\n`,
        'a.ts': `class Repo {}\nclass B { xs: Array<Repo>; ys: Repo[]; }\n`,
        'p.py': `from typing import List\nclass Repo: pass\nclass P:\n    zs: List[Repo]\n`,
      },
      'm7br-',
    );
    const { graph } = await runTypes(fx);
    const keys = graph.edges
      .filter((e) => e.kind === 'association')
      .map((e) => `${e.source}>${e.target}`);
    expect(keys).toEqual(
      expect.arrayContaining([
        'type:J.java#J2>type:J.java#Repo',
        'type:a.ts#B>type:a.ts#Repo',
        'type:p.py#P>type:p.py#Repo',
      ]),
    );
  });

  it('an ambiguous entry that is a class lists the classes as candidates', async () => {
    fx = makeRepo(
      { 'a.ts': 'class Svc {}\nfunction zzz() {}\n', 'b.ts': 'class Svc {}\nfunction yyy() {}\n' },
      'm7br-',
    );
    await expect(runCalls(fx, { mode: 'forward', entry: 'Svc' })).rejects.toMatchObject({
      detail: { hint: expect.stringMatching(/a\.ts#Svc.*b\.ts#Svc/) },
    });
  });

  it('class names over 200 characters are cut, not dropped', async () => {
    const long = `C${'x'.repeat(300)}`;
    fx = makeRepo({ 'a.ts': `export class ${long} { m() {} }\n` }, 'm7br-');
    const t = await runTypes(fx);
    expect(t.graph.nodes.length).toBe(1);
    expect(t.result.truncated).toContain('perFileCaps');
  });

  it('ids are cut on a code point boundary', () => {
    const id = fitId(`fn:${'a'.repeat(496)}\u{1d465}\u{1d465}\u{1d465}`);
    expect(/[\ud800-\udbff](?![\udc00-\udfff])/.test(id)).toBe(false); // no lone high surrogate
    expect(id.length).toBeLessThanOrEqual(500);
  });

  it('a Java simple name that is declared nowhere is not-found, a wildcard clash is ambiguous', async () => {
    fx = makeRepo(
      {
        'p1/Dup.java': 'package p1;\npublic class Dup {}\n',
        'p2/Dup.java': 'package p2;\npublic class Dup {}\n',
        'm/X.java':
          'package m;\nimport p1.*;\nimport p2.*;\nclass X extends Dup {}\nclass Y extends Missing {}\n',
      },
      'm7br-',
    );
    const { graph } = await runTypes(fx);
    const keys = graph.edges.map((e) => `${e.source}>${e.target}`);
    expect(keys).toContain('type:m/X.java#X>unresolved:ambiguous:Dup');
    expect(keys).toContain('type:m/X.java#Y>unresolved:not-found:Missing');
  });

  it('decorators on exported TypeScript classes are marks; mapped types are not nodes', async () => {
    fx = makeRepo(
      {
        'a.ts': `@Injectable() export class Z {}\nexport type M = { [K in 'a']: number };\nexport type S = { a: number };\n`,
      },
      'm7br-',
    );
    const { graph } = await runTypes(fx);
    expect(graph.nodes.find((n) => n.id === 'type:a.ts#Z')?.attrs.marks).toBe('Injectable');
    expect(graph.nodes.map((n) => n.id)).toEqual(['type:a.ts#S', 'type:a.ts#Z']);
  });
});
