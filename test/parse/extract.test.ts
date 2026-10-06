import { describe, expect, it } from 'vitest';
import { parserFor } from '../../src/parse/loader.ts';
import type { Grammar } from '../../src/parse/langs.ts';
import { grammarOf } from '../../src/parse/langs.ts';
import { parseFile } from '../../src/parse/extract.ts';
import { ParsePool } from '../../src/parse/pool.ts';

const enc = (s: string) => new TextEncoder().encode(s);
async function parse(g: Grammar, src: string) {
  return parseFile(await parserFor(g), g, enc(src));
}
const brief = (r: Awaited<ReturnType<typeof parse>>) =>
  r.imports.map((i) => `${i.kind}:${i.spec ?? '<non-literal>'}${i.typeOnly ? ':type' : ''}`);

describe('grammarOf', () => {
  it('maps extensions case-insensitively and rejects look-alikes', () => {
    expect(grammarOf('a.ts')).toBe('typescript');
    expect(grammarOf('a.TSX')).toBe('tsx');
    expect(grammarOf('a.mjs')).toBe('javascript');
    expect(grammarOf('a.py')).toBe('python');
    expect(grammarOf('a.java')).toBe('java');
    expect(grammarOf('a.constructor')).toBeUndefined();
    expect(grammarOf('.ts')).toBeUndefined();
    expect(grammarOf('ts')).toBeUndefined();
    expect(grammarOf('a.__proto__')).toBeUndefined();
  });
});

describe('TS/JS extraction', () => {
  it('finds static, type-only, re-export, dynamic and require forms', async () => {
    const r = await parse(
      'typescript',
      [
        "import a from './a';",
        "import type { B } from './b';",
        "import { type C, type D } from './cd';",
        "import { type E, f } from './ef';",
        "import './side';",
        "import x = require('./x');",
        "export * from './star';",
        "export { y } from './y';",
        "export type { T } from './t';",
        "const z = await import('./z');",
        'const w = import(`./tpl`);',
        'const v = import(`./t${n}`);',
        "const q = require('q');",
        'require(dyn);',
        'import(a + b);',
        "type U = typeof import('./u');",
        "let k: import('./k').K;",
        "foo.require('no');",
        "require.resolve('no2');",
        '',
      ].join('\n'),
    );
    expect(brief(r)).toEqual([
      'static:./a',
      'static:./b:type',
      'static:./cd:type',
      'static:./ef',
      'static:./side',
      'require:./x',
      'reexport:./star',
      'reexport:./y',
      'reexport:./t:type',
      'dynamic:./z',
      'dynamic:./tpl',
      'dynamic:<non-literal>',
      'require:q',
      'require:<non-literal>',
      'dynamic:<non-literal>',
      'dynamic:./u:type',
      'dynamic:./k:type',
    ]);
    expect(r.status).toBe('ok');
    expect(r.imports.map((i) => i.line)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
    ]);
  });

  it('recognizes nested requires and JSX files, and recovers imports around syntax errors', async () => {
    const js = await parse(
      'javascript',
      "function f() { if (x) { return require('./n'); } }\nconst c = <div />;\n",
    );
    expect(brief(js)).toEqual(['require:./n']);
    const bad = await parse('typescript', "import a from './a';\n}{)(][;;\nimport b from './b';\n");
    expect(bad.status).toBe('syntax-error');
    expect(brief(bad)).toEqual(['static:./a', 'static:./b']);
  });

  it('counts lines like the filesystem analyzer and flags binary input', async () => {
    expect((await parse('javascript', 'a\nb\n')).loc).toBe(2);
    expect((await parse('javascript', 'a\nb')).loc).toBe(2);
    expect((await parse('javascript', '')).loc).toBe(0);
    const bin = parseFile(
      await parserFor('javascript'),
      'javascript',
      new Uint8Array([105, 0, 1, 2]),
    );
    expect(bin).toMatchObject({ status: 'binary', imports: [], loc: 0 });
  });

  it('marks over-long specifiers instead of keeping them', async () => {
    const r = await parse(
      'javascript',
      `import '${'x'.repeat(2000)}';\nrequire('${'y'.repeat(2000)}');\n`,
    );
    expect(r.imports.map((i) => [i.spec, i.tooLong])).toEqual([
      [null, true],
      [null, true],
    ]);
  });

  it('caps the number of imports per file and says so', async () => {
    const r = await parse(
      'javascript',
      Array.from({ length: 5_100 }, (_, i) => `import './m${i}';`).join('\n'),
    );
    expect(r.imports).toHaveLength(5_000);
    expect(r.importsTruncated).toBe(true);
  });
});

describe('Python extraction', () => {
  it('finds absolute, relative, aliased, wildcard, TYPE_CHECKING and importlib forms', async () => {
    const r = await parse(
      'python',
      [
        'import a.b.c as d, e',
        'from . import x',
        'from ..m import (y, z as zz)',
        'from a import *',
        'if TYPE_CHECKING:',
        '    from t import T',
        'else:',
        '    from u import U',
        'import importlib',
        "importlib.import_module('p.q')",
        '__import__(name)',
        "foo.import_module('no')",
        '',
      ].join('\n'),
    );
    expect(r.imports.map((i) => [i.spec, i.names, i.wildcard, i.typeOnly, i.kind])).toEqual([
      ['a.b.c', undefined, undefined, false, 'static'],
      ['e', undefined, undefined, false, 'static'],
      ['.', ['x'], undefined, false, 'static'],
      ['..m', ['y', 'z'], undefined, false, 'static'],
      ['a', [], true, false, 'static'],
      ['t', ['T'], undefined, true, 'static'],
      ['u', ['U'], undefined, false, 'static'],
      ['importlib', undefined, undefined, false, 'static'],
      ['p.q', undefined, undefined, false, 'dynamic'],
      [null, undefined, undefined, false, 'dynamic'],
    ]);
  });
});

describe('Java extraction', () => {
  it('finds package, types, plain/static/wildcard imports and used names', async () => {
    const r = await parse(
      'java',
      [
        'package a.b;',
        'import x.Y;',
        'import static x.Z.m;',
        'import w.*;',
        'class A { Foo f; Bar.baz(); }',
        'interface I {} enum E {} record R(int a) {}',
        '',
      ].join('\n'),
    );
    expect(r.pkg).toBe('a.b');
    expect(r.types).toEqual(['A', 'I', 'E', 'R']);
    expect(r.imports.map((i) => [i.spec, i.wildcard ?? false, i.isStatic ?? false])).toEqual([
      ['x.Y', false, false],
      ['x.Z.m', false, true],
      ['w', true, false],
    ]);
    expect(r.used).toEqual(expect.arrayContaining(['A', 'Bar', 'Foo']));
  });
});

describe('ParsePool', () => {
  it('parses batches in parallel and returns statuses, never rejections', async () => {
    const pool = await ParsePool.open({ workers: 2, deadlineAt: Date.now() + 60_000 });
    try {
      const mk = (i: number, src: string) => ({
        index: i,
        grammar: 'typescript' as const,
        bytes: enc(src),
      });
      const batches = await Promise.all([
        pool.submit([mk(0, "import './a';"), mk(1, "require('b');")]),
        pool.submit([mk(2, '\u0000binary')]),
      ]);
      expect(batches[0]!.map((o) => o.parse.imports.length)).toEqual([1, 1]);
      expect(batches[1]![0]!.parse.status).toBe('binary');
    } finally {
      pool.close();
    }
  });

  it('kills a worker that exceeds the batch watchdog, reports the batch as timed out and keeps working', async () => {
    const pool = await ParsePool.open({
      workers: 1,
      deadlineAt: Date.now() + 60_000,
      batchTimeoutMs: 1,
    });
    try {
      const big = enc(Array.from({ length: 200_000 }, (_, i) => `import './m${i}';`).join('\n'));
      const r = await pool.submit([{ index: 0, grammar: 'typescript', bytes: big }]);
      expect(r[0]!.parse.status).toBe('timeout');
      expect(pool.stats.watchdogKills).toBe(1);
      expect(pool.stats.respawns).toBe(1);
    } finally {
      pool.close();
    }
  });

  it('resolves everything as timed out once the overall deadline passes', async () => {
    const pool = await ParsePool.open({ workers: 1, deadlineAt: Date.now() + 1 });
    try {
      await new Promise((r) => setTimeout(r, 20));
      const r = await pool.submit([{ index: 7, grammar: 'python', bytes: enc('import a') }]);
      expect(r).toEqual([{ index: 7, parse: { status: 'timeout', imports: [], loc: 0 } }]);
      expect(pool.stats.deadlineHit).toBe(true);
    } finally {
      pool.close();
    }
  });

  it('does not leak worker slots: many sequential pools still open', async () => {
    for (let i = 0; i < 10; i++) {
      const pool = await ParsePool.open({ workers: 4, deadlineAt: Date.now() + 60_000 });
      pool.close();
    }
  });
});
