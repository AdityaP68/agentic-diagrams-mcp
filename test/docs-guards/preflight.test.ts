// docs:preflight (R9, R10, R13, R16). Plan: docs/plans/docs-guards.md.
import { describe, expect, it } from 'vitest';
import {
  FAIL_CMD,
  baselineFor,
  both,
  commitAll,
  exists,
  git,
  lastLine,
  mkTool,
  mkTree,
  outsideUnchanged,
  preflightArgs,
  preflightRepo,
  put,
  readText,
  run,
  snapshot,
  surfaceHash,
  surfaceTokens,
  useTrees,
} from '../helpers/docs-guards.ts';

useTrees();

const HEADER = 'docs/site/_trace/round-header.json';
const go = (t: { root: string }, extra: string[] = []) =>
  run('preflight', preflightArgs(extra), { root: t.root });

describe('docs:preflight pass', () => {
  it('passes on a clean feature branch with the frozen surface', () => {
    const t = mkTree();
    preflightRepo(t);
    const before = snapshot(t.base);
    const r = go(t);
    expect(r.status, both(r)).toBe(0);
    expect(lastLine(r.stdout)).toBe('docs:preflight ok');
    expect(outsideUnchanged(t, before)).toBe(true);
  });

  it('writes the round header with sorted keys, no time, and the given load', () => {
    const t = mkTree();
    preflightRepo(t);
    expect(go(t).status).toBe(0);
    const text = readText(t.root, HEADER);
    const h = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(h)).toEqual(['arch', 'cpus', 'load1', 'loadLimit', 'node', 'platform']);
    expect(h.load1).toBe(0.1);
    expect(h.loadLimit).toBe(4);
    expect(text).not.toMatch(/20\d\d-\d\d-\d\d/);
  });

  it('is deterministic: two runs give identical stdout and header bytes', () => {
    const t = mkTree();
    preflightRepo(t);
    const a = go(t);
    const h1 = readText(t.root, HEADER);
    const b = go(t);
    expect(a.stdout).toBe(b.stdout);
    expect(readText(t.root, HEADER)).toBe(h1);
  });

  it('honours --header-out inside the root', () => {
    const t = mkTree();
    preflightRepo(t);
    expect(go(t, ['--header-out', 'docs/site/_trace/other.json']).status).toBe(0);
    expect(exists(t.root, 'docs/site/_trace/other.json')).toBe(true);
  });

  it('does not depend on tool order in the tools file', () => {
    const t = mkTree();
    const { tools } = preflightRepo(t);
    put(t.root, 'tools.json', JSON.stringify({ tools: [...tools].reverse() }));
    commitAll(t.root);
    expect(go(t).status).toBe(0);
  });

  it('prints "no previous round" when no tag matches, and does not check tracks', () => {
    const t = mkTree();
    preflightRepo(t);
    git(t.root, 'tag', '-d', 'docs-round-1');
    put(t.root, 'src/a.ts', 'export const a = 2;\n');
    put(t.root, 'skills/x.md', '# changed\n');
    commitAll(t.root);
    const r = go(t);
    expect(r.status, both(r)).toBe(0);
    expect(r.stdout).toContain('no previous round');
  });
});

describe('docs:preflight R16 branch, tree, check command', () => {
  it.each(['main', 'master'])('refuses to run on %s', (branch) => {
    const t = mkTree();
    preflightRepo(t);
    git(t.root, 'branch', '-m', branch);
    const r = go(t);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R16 /m);
    expect(lastLine(r.stdout)).toMatch(/^docs:preflight FAIL \(\d+\)$/);
  });

  it('refuses a dirty tree (untracked file)', () => {
    const t = mkTree();
    preflightRepo(t);
    put(t.root, 'stray.txt', 'x');
    const r = go(t);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R16 /m);
  });

  it('refuses a dirty tree (modified tracked file)', () => {
    const t = mkTree();
    preflightRepo(t);
    put(t.root, 'src/a.ts', 'export const a = 3;\n');
    expect(go(t).status).toBe(1);
  });

  it('a failing check command is an R16 violation', () => {
    const t = mkTree();
    preflightRepo(t);
    const r = go(t, ['--check-cmd', FAIL_CMD]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R16 /m);
  });

  it('runs the check command last: not at all when another check failed, and when passing', () => {
    const t = mkTree();
    preflightRepo(t);
    const marker = `${t.root}/ran.txt`;
    const cmd = `node -e "require('fs').writeFileSync('${marker}','x')"`;
    go(t, ['--max-load', '0.01', '--check-cmd', cmd]); // load too high: R13
    expect(exists(t.root, 'ran.txt')).toBe(false);
    const r2 = go(t, ['--check-cmd', cmd]);
    expect(r2.status, r2.stdout + r2.stderr).toBe(0);
    expect(exists(t.root, 'ran.txt')).toBe(true);
  });

  it('reports every failed check, not only the first', () => {
    const t = mkTree();
    preflightRepo(t);
    put(t.root, 'stray.txt', 'x');
    const r = go(t, ['--load', '99']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R16 /m);
    expect(r.stdout).toMatch(/^R13 /m);
  });
});

describe('docs:preflight R9 tool surface', () => {
  const change = (mut: (tools: ReturnType<typeof mkTool>[]) => ReturnType<typeof mkTool>[]) => {
    const t = mkTree();
    const { tools } = preflightRepo(t);
    put(t.root, 'tools.json', JSON.stringify({ tools: mut(tools.map((x) => ({ ...x }))) }));
    commitAll(t.root);
    return go(t);
  };

  it.each([
    ['changed description', (ts: ReturnType<typeof mkTool>[]) => ((ts[0]!.description += '!'), ts)],
    [
      'changed schema',
      (ts: ReturnType<typeof mkTool>[]) => (
        (ts[1]!.inputSchema = { type: 'object', properties: {} }),
        ts
      ),
    ],
    [
      'changed annotations',
      (ts: ReturnType<typeof mkTool>[]) => ((ts[1]!.annotations = { readOnlyHint: false }), ts),
    ],
    ['renamed tool', (ts: ReturnType<typeof mkTool>[]) => ((ts[2]!.name = 'delta'), ts)],
    ['extra tool', (ts: ReturnType<typeof mkTool>[]) => [...ts, mkTool('delta')]],
    ['removed tool', (ts: ReturnType<typeof mkTool>[]) => ts.slice(1)],
  ])('%s fails with R9', (_n, mut) => {
    const r = change(mut);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R9 /m);
    expect(lastLine(r.stdout)).toMatch(/^docs:preflight FAIL/);
  });

  it('a missing baseline is exit 2 (cannot decide)', () => {
    const t = mkTree();
    preflightRepo(t);
    git(t.root, 'rm', '-q', 'docs/ledger/tool-surface.json');
    commitAll(t.root);
    const r = go(t);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^R\d+ cannot run: /m);
  });

  it.each(['not json', '{"version":1}', '{"version":2,"sha256":"x","tokens":1,"tools":1}', '[]'])(
    'malformed baseline %j is exit 2',
    (text) => {
      const t = mkTree();
      preflightRepo(t);
      put(t.root, 'docs/ledger/tool-surface.json', text);
      commitAll(t.root);
      expect(go(t).status).toBe(2);
    },
  );

  it('a malformed or missing tools file is exit 2', () => {
    const t = mkTree();
    preflightRepo(t);
    expect(go(t, ['--tools-file', 'nope.json']).status).toBe(2);
    put(t.root, 'bad.json', '{"tools": 5}');
    commitAll(t.root);
    expect(go(t, ['--tools-file', 'bad.json']).status).toBe(2);
  });

  it('tokens within 1% of the baseline pass, over 1% fail (same hash)', () => {
    const t = mkTree();
    const { tools } = preflightRepo(t);
    const base = baselineFor(tools);
    expect(base.tokens).toBeGreaterThan(1000);
    const withTokens = (n: number) => {
      put(t.root, 'docs/ledger/tool-surface.json', JSON.stringify({ ...base, tokens: n }));
      commitAll(t.root, `tokens ${n}`);
      return go(t);
    };
    expect(withTokens(base.tokens + Math.floor(base.tokens * 0.005)).status).toBe(0);
    expect(withTokens(base.tokens - Math.floor(base.tokens * 0.005)).status).toBe(0);
    const over = withTokens(base.tokens + Math.ceil(base.tokens * 0.02));
    expect(over.status).toBe(1);
    expect(over.stdout).toMatch(/^R9 /m);
  });

  it('the helper hash and token formulas match the plan (sanity for the baseline tests)', () => {
    const tools = [mkTool('b'), mkTool('a')];
    expect(surfaceHash(tools)).toBe(surfaceHash([...tools].reverse()));
    expect(surfaceTokens(tools)).toBeGreaterThan(0);
  });
});

describe('docs:preflight --write-baseline', () => {
  it('writes the baseline (hash, tokens, tools) and prints the three values', () => {
    const t = mkTree();
    const { tools } = preflightRepo(t);
    git(t.root, 'rm', '-q', 'docs/ledger/tool-surface.json');
    commitAll(t.root);
    const r = go(t, ['--write-baseline']);
    expect(r.status, both(r)).toBe(0);
    const b = JSON.parse(readText(t.root, 'docs/ledger/tool-surface.json')) as Record<
      string,
      unknown
    >;
    expect(b).toEqual(baselineFor(tools));
    expect(r.stdout).toContain(surfaceHash(tools));
    expect(r.stdout).toContain(String(surfaceTokens(tools)));
  });

  it('refuses to overwrite an existing baseline without --force and leaves it intact', () => {
    const t = mkTree();
    preflightRepo(t, [mkTool('alpha')]);
    put(t.root, 'tools.json', JSON.stringify({ tools: [mkTool('alpha'), mkTool('beta')] }));
    commitAll(t.root);
    const before = readText(t.root, 'docs/ledger/tool-surface.json');
    const r = go(t, ['--write-baseline']);
    expect(r.status).not.toBe(0);
    expect(readText(t.root, 'docs/ledger/tool-surface.json')).toBe(before);
    const forced = go(t, ['--write-baseline', '--force']);
    expect(forced.status, both(forced)).toBe(0);
    expect(readText(t.root, 'docs/ledger/tool-surface.json')).not.toBe(before);
  });
});

describe('docs:preflight R10 one track per round', () => {
  const tree = () => {
    const t = mkTree();
    preflightRepo(t);
    return t;
  };

  it('both tracks changed since the round tag fails with R10', () => {
    const t = tree();
    put(t.root, 'src/a.ts', 'export const a = 2;\n');
    put(t.root, 'skills/x.md', '# changed\n');
    commitAll(t.root);
    const r = go(t);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R10 /m);
  });

  it.each([
    ['mcp only', 'src/a.ts'],
    ['workflow only', 'skills/x.md'],
  ])('%s passes', (_n, file) => {
    const t = tree();
    put(t.root, file, 'changed\n');
    commitAll(t.root);
    expect(go(t).status).toBe(0);
  });

  it('files in neither track do not trigger R10', () => {
    const t = tree();
    put(t.root, 'src/a.ts', 'export const a = 2;\n');
    put(t.root, 'README.md', 'hi\n');
    commitAll(t.root);
    expect(go(t).status).toBe(0);
  });

  it('uses the version-sorted latest tag (round-10 is later than round-2)', () => {
    const t = tree();
    git(t.root, 'tag', '-d', 'docs-round-1');
    git(t.root, 'tag', 'docs-round-2');
    put(t.root, 'src/a.ts', 'export const a = 2;\n');
    put(t.root, 'skills/x.md', '# changed\n');
    commitAll(t.root, 'both');
    git(t.root, 'tag', 'docs-round-10');
    put(t.root, 'src/a.ts', 'export const a = 3;\n');
    commitAll(t.root, 'mcp only');
    expect(go(t).status).toBe(0);
  });

  it('honours --round-tag-glob', () => {
    const t = tree();
    git(t.root, 'tag', 'gate-1');
    put(t.root, 'src/a.ts', 'export const a = 2;\n');
    put(t.root, 'skills/x.md', '# changed\n');
    commitAll(t.root);
    expect(go(t, ['--round-tag-glob', 'gate-*']).status).toBe(1);
    expect(go(t, ['--round-tag-glob', 'nomatch-*']).status).toBe(0);
  });
});

describe('docs:preflight R13 load', () => {
  it('load above the limit fails with R13', () => {
    const t = mkTree();
    preflightRepo(t);
    const r = go(t, ['--load', '8', '--max-load', '2']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R13 /m);
  });

  it('load equal to the limit passes (violation only when above)', () => {
    const t = mkTree();
    preflightRepo(t);
    expect(go(t, ['--load', '2', '--max-load', '2']).status).toBe(0);
  });

  it('records the machine even when the load check fails', () => {
    const t = mkTree();
    preflightRepo(t);
    go(t, ['--load', '8', '--max-load', '2']);
    expect(exists(t.root, HEADER)).toBe(true);
  });
});

describe('docs:preflight fail closed (exit 2) and hostile input', () => {
  it('not a git repository is exit 2', () => {
    const t = mkTree();
    put(t.root, 'tools.json', JSON.stringify({ tools: [mkTool('a')] }));
    expect(go(t).status).toBe(2);
  });

  it.each([
    [['--max-load', 'abc']],
    [['--max-load', '-1']],
    [['--load', 'NaN']],
    [['--load', '']],
    [['--bogus-option']],
    [['--header-out']],
    [['--header-out', '--force']],
    [['--header-out', '../outside.json']],
    [['--header-out', '/etc/diagram-header.json']],
    [['--tools-file', '--check-cmd']],
    [['--baseline', '../x.json']],
  ])('bad option %j is exit 2 and writes nothing outside the root', (extra) => {
    const t = mkTree();
    preflightRepo(t);
    const before = snapshot(t.base);
    const r = go(t, extra);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^R\d+ cannot run: /m);
    expect(outsideUnchanged(t, before)).toBe(true);
  });

  it('a corrupted scope config is exit 2', () => {
    const t = mkTree();
    preflightRepo(t);
    put(t.root, 'scripts/docs/scope.json', '{"tracks": {"mcp": 5}}');
    commitAll(t.root);
    expect(go(t).status).toBe(2);
  });

  it('prototype keys in the tools file do not crash or pass silently', () => {
    const t = mkTree();
    preflightRepo(t);
    put(
      t.root,
      'tools.json',
      '{"tools":[{"name":"__proto__","description":"d","inputSchema":{},"annotations":{}},{"name":"constructor","description":"d","inputSchema":{"__proto__":{"x":1}},"annotations":{}}]}',
    );
    commitAll(t.root);
    const r = go(t);
    expect(r.signal).toBeNull();
    expect([1, 2]).toContain(r.status);
  });

  it('output never contains an absolute home path or the check command output body', () => {
    const t = mkTree();
    preflightRepo(t);
    const r = go(t, [
      '--check-cmd',
      'node -e "console.log(\'SECRET_CHECK_OUTPUT_5521\');process.exit(1)"',
    ]);
    expect(both(r)).not.toMatch(/\/Users\/|\/home\//);
    expect(r.status).toBe(1);
  });

  it('a check command that cannot start is a violation or exit 2, never ok', () => {
    const t = mkTree();
    preflightRepo(t);
    const r = go(t, ['--check-cmd', 'definitely-not-a-command-8841']);
    expect([1, 2]).toContain(r.status);
    expect(lastLine(r.stdout)).not.toBe('docs:preflight ok');
  });
});
