// Hostile and degenerate inputs for analyze_calls and analyze_types: nothing may hang, crash, or leak contents.
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { edgeKeys, makeRepo, runCalls, runTypes, short, type Fixture } from '../helpers/m7b.ts';

let fx: Fixture | undefined;
afterEach(() => fx?.cleanup());

describe('degenerate sources', () => {
  it('analyzes files with syntax errors from the recovered tree and counts them', async () => {
    fx = makeRepo(
      {
        'ok.ts': 'export function good() { return 1; }\n',
        'broken.ts':
          'export function a() { b(); }\nfunction ((( {{{ b() \n export function c() { a(); }\n',
        'bad.py': 'def f(:\n    pass\ndef g():\n    f()\n',
      },
      'm7b-',
    );
    const { result, graph } = await runCalls(fx);
    expect(result.files.syntaxErrors).toBeGreaterThanOrEqual(2);
    expect(graph.nodes.some((n) => n.id === 'fn:ok.ts#good')).toBe(true);
    const types = await runTypes(fx);
    expect(types.result.files.syntaxErrors).toBeGreaterThanOrEqual(2);
  });

  it('skips binary and oversized files, secrets, ignored files and vendored directories', async () => {
    fx = makeRepo(
      {
        'a.ts': 'export function a() { return 1; }\n',
        'bin.ts': Buffer.from([0x66, 0x00, 0x01, 0x02, 0x00]),
        '.env': 'SECRET=1\n',
        'secrets/private.ts': 'export function leak() {}\n',
        'node_modules/dep/index.js': 'function nm() { nm(); }\n',
        'ignored/x.ts': 'export function ignored() {}\n',
        '.gitignore': 'ignored/\n',
      },
      'm7b-',
    );
    const { result, graph } = await runCalls(fx, {}, { DIAGRAM_MCP_MAX_FILE_BYTES: '4096' });
    const ids = graph.nodes.map((n) => n.id);
    expect(ids).toContain('fn:a.ts#a');
    expect(ids.join()).not.toMatch(/nm|ignored|leak/);
    expect(result.files.skipped.vendored).toBeGreaterThanOrEqual(1);
    expect(result.files.skipped.binary).toBe(1);
  });

  it('does not follow symlinks out of the root', async () => {
    fx = makeRepo({ 'a.ts': 'export function a() {}\n' }, 'm7b-');
    mkdirSync(join(fx.base, 'outside'));
    writeFileSync(join(fx.base, 'outside', 'o.ts'), 'export function outsider() {}\n');
    symlinkSync(join(fx.base, 'outside'), join(fx.root, 'link'));
    symlinkSync(join(fx.base, 'outside', 'o.ts'), join(fx.root, 'o.ts'));
    const { result, graph } = await runCalls(fx);
    expect(graph.nodes.map((n) => n.id).join()).not.toMatch(/outsider/);
    expect(result.files.skipped.symlink).toBe(2);
  });

  it('empty directories and directories with no sources give empty valid graphs', async () => {
    fx = makeRepo({ 'README.md': 'hello\n' }, 'm7b-');
    const c = await runCalls(fx);
    expect(c.graph.nodes).toEqual([]);
    expect(c.result.summary.callSites.total).toBe(0);
    const t = await runTypes(fx);
    expect(t.graph.nodes).toEqual([]);
  });
});

describe('cycles and amplification', () => {
  it('inheritance cycles, re-export cycles and import cycles terminate', async () => {
    fx = makeRepo(
      {
        'a.ts': `export * from './b';\nimport { B } from './b';\nexport class A extends B { m() { this.n(); } }\n`,
        'b.ts': `export * from './a';\nimport { A } from './a';\nexport class B extends A { n() { this.m(); missing(); } }\n`,
        'C.java':
          'class C extends D { void f() { g(); } }\nclass D extends C { void g() { f(); } }\n',
        'c.py': 'class P(Q):\n    def a(self): self.b()\nclass Q(P):\n    def b(self): self.a()\n',
      },
      'm7b-',
    );
    const c = await runCalls(fx);
    expect(c.result.truncated).toEqual([]);
    expect(short(edgeKeys(c.graph))).toContain('C.java#C.f>C.java#D.g');
    expect(short(edgeKeys(c.graph))).toContain('a.ts#A.m>b.ts#B.n');
    const t = await runTypes(fx);
    expect(t.graph.edges.some((e) => e.kind === 'extends')).toBe(true);
  });

  it('a class with thousands of methods and call sites stays within the caps and the time budget', async () => {
    const methods = Array.from(
      { length: 6000 },
      (_, i) => `m${i}() { this.m${(i + 1) % 6000}(); }`,
    );
    fx = makeRepo({ 'big.ts': `export class Big {\n${methods.join('\n')}\n}\n` }, 'm7b-');
    const t0 = Date.now();
    const { result, graph } = await runCalls(fx, { maxNodes: 50000 });
    expect(Date.now() - t0).toBeLessThan(25_000);
    expect(graph.nodes.length).toBe(6000);
    expect(graph.edges.length).toBe(6000);
    expect(result.truncated).toEqual([]);
    const types = await runTypes(fx, { memberLimit: 10 });
    const big = types.graph.nodes.find((n) => n.id === 'type:big.ts#Big')!;
    expect(big.attrs.membersTruncated).toBe(5990);
  });

  it('thousands of star imports and unknown calls do not make resolution quadratic', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 300; i++) files[`pkg/m${i}.py`] = `def f${i}():\n    pass\n`;
    const stars = Array.from({ length: 300 }, (_, i) => `from pkg.m${i} import *`).join('\n');
    const calls = Array.from({ length: 30_000 }, (_, i) => `    unknown_${i % 500}()`).join('\n');
    files['main.py'] = `${stars}\ndef run():\n${calls}\n`;
    fx = makeRepo(files, 'm7b-');
    const t0 = Date.now();
    const { result } = await runCalls(fx);
    expect(Date.now() - t0).toBeLessThan(20_000);
    expect(result.summary.callSites.total).toBe(30_000);
    expect(result.summary.unresolved.byReason['not-found']).toBe(30_000);
  });

  it('a 5,000-method hierarchy with 50,000 inherited calls stays fast', async () => {
    const base = Array.from({ length: 5000 }, (_, i) => `  void b${i}() { }`).join('\n');
    const calls = Array.from({ length: 50_000 }, (_, i) => `b${i % 5000}();`).join(' ');
    fx = makeRepo(
      {
        'Base.java': `class Base {\n${base}\n}\n`,
        'Sub.java': `class Sub extends Base { void go() { ${calls} } }\n`,
      },
      'm7b-',
    );
    const t0 = Date.now();
    const { result, graph } = await runCalls(fx, { maxNodes: 50000 });
    expect(Date.now() - t0).toBeLessThan(20_000);
    expect(result.summary.callSites.resolved).toBe(50_000);
    expect(graph.edges.length).toBe(5000);
  });

  it('deeply nested expressions and very long receiver chains do not overflow the stack', async () => {
    const deepCall = `${'f('.repeat(3000)}${')'.repeat(3000)}`;
    const chain = `a${'.b'.repeat(500)}.c();`;
    fx = makeRepo(
      {
        'deep.ts': `function f(x?: unknown) { return x; }\nexport function run() { ${deepCall}; ${chain} }\n`,
        'Deep.java': `class Deep { void m() { ${'(('.repeat(500)}x${'))'.repeat(500)}.go(); } }\n`,
      },
      'm7b-',
    );
    const { graph } = await runCalls(fx);
    expect(graph.nodes.length).toBeGreaterThan(0);
  });

  it('hostile identifiers: prototype names, control characters and bidi marks stay data', async () => {
    const bidi = String.fromCodePoint(0x202e);
    const zwsp = String.fromCodePoint(0x200b);
    fx = makeRepo(
      {
        'p.ts': `export class constructor { toString() { this.__proto__(); this.hasOwnProperty(); } }\nexport function __proto__() { constructor.prototype.valueOf(); }\n`,
        [`weird${bidi}name${zwsp}.ts`]: 'export function w() { w(); }\n',
        'q.py': 'class __proto__:\n    def constructor(self):\n        self.constructor()\n',
      },
      'm7b-',
    );
    const c = await runCalls(fx);
    const t = await runTypes(fx);
    for (const g of [c.graph, t.graph]) {
      const text = JSON.stringify(g);
      expect(text).not.toContain(bidi);
      expect(text).not.toContain(zwsp);
    }
    expect(Object.getPrototypeOf(c.result.summary.byLanguage)).toBe(Object.prototype);
    expect(c.graph.nodes.length).toBeGreaterThan(0);
  });
});

describe('input validation', () => {
  it('rejects a path that is not a directory and bad output names before doing work', async () => {
    fx = makeRepo({ 'a.ts': 'export function a() {}\n' }, 'm7b-');
    await expect(runCalls(fx, { path: join(fx.root, 'a.ts') })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(runTypes(fx, { path: join(fx.root, 'a.ts') })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(runCalls(fx, { name: '../escape' })).rejects.toMatchObject({
      code: expect.stringMatching(/PATH_DENIED|INVALID_INPUT/),
    });
  });

  it('refuses paths outside the read roots', async () => {
    fx = makeRepo({ 'a.ts': 'export function a() {}\n' }, 'm7b-');
    await expect(runCalls(fx, { path: '/etc' })).rejects.toMatchObject({ code: 'PATH_DENIED' });
    await expect(runTypes(fx, { path: '/etc' })).rejects.toMatchObject({ code: 'PATH_DENIED' });
  });
});
