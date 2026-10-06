// Hostile and oversized inputs for analyze_imports: nothing may inject into ids/labels, everything is bounded and
// reported, the IR stays valid. (Benchmarks behind the caps are recorded in docs/knowledge/engine-notes/m4.md.)
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { makeRepo, type Fixture } from '../helpers/m4-fixtures.ts';
import { analyze, edgeKeys } from '../helpers/m4-run.ts';

const fixtures: Fixture[] = [];
afterAll(() => fixtures.forEach((f) => f.cleanup()));
const repo = (files: Record<string, string | Buffer>) => {
  const f = makeRepo(files, 'm4adv-');
  fixtures.push(f);
  return f;
};

describe('hostile content', () => {
  it('keeps file contents out of labels and never reads secrets or ignored files', async () => {
    const fx = repo({
      '.gitignore': 'ignored/\n',
      'ignored/skip.ts': "import 'from-ignored';\n",
      '.env': "import 'TOPSECRET-FROM-ENV';\n",
      'key.pem': 'TOPSECRET-PEM',
      'server.ts': "// TOPSECRET-COMMENT\nimport './ignored/skip';\nimport 'lodash';\n",
      'node_modules/dep/index.js': "require('never');\n",
    });
    const { graph, result } = await analyze(fx);
    const text = JSON.stringify(graph);
    expect(text).not.toContain('TOPSECRET');
    expect(text).not.toContain('from-ignored');
    expect(text).not.toContain('never');
    expect(graph.nodes.map((n) => n.id)).toEqual([
      'ext:lodash',
      'server.ts',
      'unresolved:ignored/skip',
    ]);
    expect(result.files.skipped).toMatchObject({ ignored: 1, secret: 2, vendored: 1 });
  });

  it('does not follow symlinks (loops, escapes) and counts them', async () => {
    const fx = repo({ 'a.ts': "import './b';\n", 'b.ts': '' });
    symlinkSync('.', join(fx.root, 'loop'));
    symlinkSync(fx.base, join(fx.root, 'escape'));
    symlinkSync('a.ts', join(fx.root, 'alias.ts'));
    const { graph, result } = await analyze(fx);
    expect(graph.nodes.map((n) => n.id)).toEqual(['a.ts', 'b.ts']);
    expect(result.files.skipped.symlink).toBe(3);
  });

  it('skips source files that cannot be ids (reserved prefixes, long paths) and says so', async () => {
    const long = `${'d'.repeat(100)}/${'e'.repeat(100)}/${'f'.repeat(100)}/${'g'.repeat(100)}/${'h'.repeat(100)}/x.ts`;
    const fx = repo({
      'ext:fake.ts': '',
      'unresolved:fake.ts': '',
      [long]: '',
      'ok.ts': "import './ext:fake';\n",
    });
    const { graph, result } = await analyze(fx);
    expect(result.files.skipped).toMatchObject({ reservedName: 2, longPath: 1 });
    expect(graph.nodes.map((n) => n.id).sort()).toEqual(['ok.ts', 'unresolved:ext:fake.ts']);
    GraphSchema.parse(graph);
  });
});

describe('resource limits', () => {
  it('reports binary, syntax-error and oversized files instead of failing', async () => {
    const fx = repo({
      'bin.js': Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 1, 2, 3, ...Array(200).fill(0)]),
      'syntax.ts':
        "import a from './ok';\n}{)(][;;import from from ;; ==> <<<<\nimport b from './ok2';\n",
      'ok.ts': '',
      'ok2.ts': '',
      'big.ts': `import './ok';\n${'// padding\n'.repeat(500)}`,
    });
    const { graph, result } = await analyze(fx, {}, { DIAGRAM_MCP_TIMEOUT_MS: '30000' });
    expect(graph.nodes.find((n) => n.id === 'bin.js')!.attrs.parseStatus).toBe('binary');
    expect(graph.nodes.find((n) => n.id === 'syntax.ts')!.attrs.parseStatus).toBe('syntax-error');
    // the parser recovers the valid imports around the error
    expect(edgeKeys(graph)).toContain('syntax.ts>ok.ts');
    expect(result.summary.parseErrors).toMatchObject({
      count: 2,
      byStatus: { binary: 1, 'syntax-error': 1 },
    });
    expect(result.summary.parseErrors.files).toEqual(['bin.js', 'syntax.ts']);
  });

  it('does not read files over limits.maxFileBytes: node kept, counted', async () => {
    const fx = repo({ 'big.ts': `import './x';\n${'// padding\n'.repeat(500)}`, 'x.ts': '' });
    const cfg = join(fx.base, 'cfg.json');
    writeFileSync(cfg, JSON.stringify({ limits: { maxFileBytes: 1000 } }));
    const { graph, result } = await analyze(fx, {}, { DIAGRAM_MCP_CONFIG: cfg });
    expect(result.summary.skipped.tooLarge).toBe(1);
    expect(graph.nodes.find((n) => n.id === 'big.ts')!.attrs.parseStatus).toBe('tooLarge');
    expect(edgeKeys(graph)).toEqual([]);
  });

  it('caps imports per file and group depth, reporting truncation', async () => {
    const imports = Array.from({ length: 5_200 }, (_, i) => `import './m${i}';`).join('\n');
    const deep = Array.from({ length: 35 }, (_, i) => `d${i}`).join('/');
    const fx = repo({ 'many.ts': imports, [`${deep}/leaf.ts`]: "import 'x';\n" });
    const { graph, result } = await analyze(fx, { maxDepth: 64 });
    expect(result.truncated).toEqual(expect.arrayContaining(['importsPerFile', 'groupDepth']));
    expect(result.summary.importsTruncatedFiles).toBe(1);
    expect(graph.edges.filter((e) => e.source === 'many.ts')).toHaveLength(5_000);
    expect(Math.max(...graph.groups.map((g) => g.id.split('/').length))).toBe(32);
    expect(graph.nodes.find((n) => n.id.endsWith('leaf.ts'))!.group!.split('/')).toHaveLength(32);
    GraphSchema.parse(graph);
  });

  it('returns a partial, valid result at the time budget and reports it', async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 1500; i++)
      files[`p${i % 30}/f${i}.ts`] = `import './f${i + 1}';\n${'const a = 1;\n'.repeat(50)}`;
    const fx = repo(files);
    const { graph, result } = await analyze(fx, {}, { DIAGRAM_MCP_TIMEOUT_MS: '1' });
    expect(result.truncated).toContain('timeout');
    GraphSchema.parse(graph);
    // everything the walker listed is still a node; unparsed files are marked, never dropped silently
    const parsed = graph.nodes.filter((n) => n.kind === 'file');
    for (const n of parsed)
      if (n.attrs.parseStatus) expect(['timeout', 'notParsed']).toContain(n.attrs.parseStatus);
  });

  it('survives deeply nested and very long-line sources', async () => {
    const fx = repo({
      'deep.js': `${'['.repeat(30_000)}${']'.repeat(30_000)};require('d');\n`,
      'deep.ts': `type A = ${'Array<'.repeat(2_000)}number${'>'.repeat(2_000)};\nimport 'e';\n`,
      'deep.py': `x = ${'('.repeat(2_000)}1${')'.repeat(2_000)}\nimport f\n`,
      'Deep.java': `class A { int x = ${'('.repeat(2_000)}1${')'.repeat(2_000)}; }\n`,
      'long.js': `var s = "${'a'.repeat(1_500_000)}";\nrequire('l');\n`,
      'mini.js': `!function(){${'a(b,c);'.repeat(150_000)}}();require('m');`,
    });
    const t0 = Date.now();
    const { graph } = await analyze(fx);
    expect(Date.now() - t0).toBeLessThan(25_000);
    // every import is found, or (only when the machine is overloaded) its file is visibly marked as timed out
    const files: Record<string, string> = {
      d: 'deep.js',
      e: 'deep.ts',
      f: 'deep.py',
      l: 'long.js',
      m: 'mini.js',
    };
    for (const [id, file] of Object.entries(files)) {
      const found = graph.nodes.some((n) => n.id === `ext:${id}`);
      const status = graph.nodes.find((n) => n.id === file)?.attrs.parseStatus;
      expect(
        found || status === 'timeout' || status === 'failed',
        `${file}: ${String(status)}`,
      ).toBe(true);
    }
  });

  it('handles a wide directory and a deep chain', async () => {
    const fx = repo({});
    mkdirSync(join(fx.root, 'wide'));
    for (let i = 0; i < 3_000; i++)
      writeFileSync(join(fx.root, 'wide', `f${i}.ts`), `import './f${(i + 1) % 3000}';\n`);
    const { graph, result } = await analyze(fx);
    expect(graph.nodes.filter((n) => n.kind === 'file')).toHaveLength(3_000);
    expect(result.cycles).toMatchObject({ count: 1, nodes: 3_000 });
  });
});
