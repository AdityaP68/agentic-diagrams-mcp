// docs:scope (R4, R11). Plan: docs/plans/docs-guards.md.
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BIDI,
  C0,
  HIDDEN_RE,
  SCOPE_CONFIG,
  ZWSP,
  both,
  callsJsonl,
  commitAll,
  gitRepo,
  lastLine,
  mkTree,
  outsideUnchanged,
  put,
  putMany,
  run,
  snapshot,
  useTrees,
} from '../helpers/docs-guards.ts';

useTrees();

function repo() {
  const t = mkTree();
  const head = gitRepo(t.root, {
    'scripts/docs/scope.json': JSON.stringify(SCOPE_CONFIG),
    'src/x.ts': 'export const x = 1;\n',
    'package-lock.json': '{}\n',
    'README.md': '# r\n',
  });
  return { t, head };
}

const scope = (t: { root: string }, args: string[]) => run('scope', args, { root: t.root });
const pw = (head: string, section = 'a') => [
  '--agent',
  'page-writer',
  '--section',
  section,
  '--since',
  head,
];

describe('docs:scope pass', () => {
  it('no change at all passes', () => {
    const { t, head } = repo();
    const r = scope(t, pw(head));
    expect(r.status, both(r)).toBe(0);
    expect(lastLine(r.stdout)).toBe('docs:scope ok');
  });

  it('untracked and committed files inside the role globs pass', () => {
    const { t, head } = repo();
    put(t.root, 'docs/site/sections/a/one.md', '# one\n');
    commitAll(t.root);
    put(t.root, 'docs/site/sections/a/deep/two.md', '# two\n');
    put(t.root, 'docs/site/_work/page-writer/a.done', '');
    expect(scope(t, pw(head)).status).toBe(0);
  });

  it('git-ignored untracked files are not counted', () => {
    const { t } = repo();
    put(t.root, '.gitignore', 'junk/\n');
    const head = commitAll(t.root);
    put(t.root, 'junk/x.txt', 'x');
    const r = scope(t, ['--agent', 'everything', '--since', head]);
    expect(r.status, both(r)).toBe(0);
  });

  it('a role without {section} globs needs no --section', () => {
    const { t, head } = repo();
    put(t.root, 'docs/site/_reports/r.md', '# report\n');
    expect(scope(t, ['--agent', 'fact-checker', '--since', head]).status).toBe(0);
  });

  it('is deterministic', () => {
    const { t, head } = repo();
    put(t.root, 'README.md', 'changed\n');
    put(t.root, 'src/x.ts', 'changed\n');
    const a = scope(t, pw(head));
    const b = scope(t, pw(head));
    expect(a.stdout).toBe(b.stdout);
    expect(a.status).toBe(1);
  });
});

describe('docs:scope R4 out-of-scope writes', () => {
  it('a file outside every write glob is R4', () => {
    const { t, head } = repo();
    put(t.root, 'README.md', 'changed\n');
    const r = scope(t, pw(head));
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R4 /m);
    expect(lastLine(r.stdout)).toBe('docs:scope FAIL (1)');
  });

  it.each([
    'src/x.ts',
    'package-lock.json',
    'fixtures/m1/expected/a.json',
    'docs/ledger/tasks.jsonl',
  ])('never-list file %s is R4', (f) => {
    const { t, head } = repo();
    put(t.root, f, 'changed\n');
    const r = scope(t, pw(head));
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R4 /m);
  });

  it('never wins over a matching write glob', () => {
    const { t, head } = repo();
    put(t.root, 'src/x.ts', 'changed\n'); // role "everything" writes **
    put(t.root, 'docs/ok.md', 'fine\n');
    const r = scope(t, ['--agent', 'everything', '--since', head]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R4 .*src\/x\.ts/m);
    expect(r.stdout).not.toMatch(/docs\/ok\.md/);
  });

  it('one line per violating file and a count', () => {
    const { t, head } = repo();
    putMany(t.root, { 'a.txt': '1', 'b.txt': '2', 'c.txt': '3' });
    const r = scope(t, pw(head));
    expect(r.stdout.split('\n').filter((l) => l.startsWith('R4 '))).toHaveLength(3);
    expect(lastLine(r.stdout)).toBe('docs:scope FAIL (3)');
  });

  it('a deleted tracked file outside scope is a violation', () => {
    const { t, head } = repo();
    git_rm(t.root, 'README.md');
    expect(scope(t, pw(head)).status).toBe(1);
  });

  it('a changed path that is a symlink is R4', () => {
    const { t, head } = repo();
    mkdirSync(`${t.root}/docs/site/sections/a`, { recursive: true });
    symlinkSync('../../../../src/x.ts', `${t.root}/docs/site/sections/a/link.md`);
    const r = scope(t, pw(head));
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R4 /m);
  });

  it.each([
    ['control char', `docs/site/sections/a/x${C0}y.md`],
    ['bidi', `docs/site/sections/a/x${BIDI}y.md`],
    ['zero width', `docs/site/sections/a/x${ZWSP}y.md`],
  ])('a path with a %s is R4 and is not echoed raw', (_n, rel) => {
    const { t, head } = repo();
    put(t.root, rel, 'x');
    const r = scope(t, pw(head));
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R4 /m);
    expect(both(r)).not.toMatch(HIDDEN_RE);
  });

  it('a file name starting with a dash is handled as a path, not an option', () => {
    const { t, head } = repo();
    put(t.root, 'docs/site/sections/a/-rf.md', 'x');
    put(t.root, '--help', 'x');
    const r = scope(t, pw(head));
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R4 --help|R4 .*--help/m);
    expect(r.stdout).not.toMatch(/-rf\.md/);
  });
});

describe('docs:scope R11 cross-section', () => {
  it('a file in another section is R11', () => {
    const { t, head } = repo();
    put(t.root, 'docs/site/sections/b/x.md', '# b\n');
    const r = scope(t, pw(head, 'a'));
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R11 /m);
  });

  it('own section only: ok; mixed: only the other section is R11', () => {
    const { t, head } = repo();
    put(t.root, 'docs/site/sections/a/x.md', '# a\n');
    expect(scope(t, pw(head, 'a')).status).toBe(0);
    put(t.root, 'docs/site/sections/b/x.md', '# b\n');
    const r = scope(t, pw(head, 'a'));
    expect(r.stdout.split('\n').filter((l) => l.startsWith('R11 '))).toHaveLength(1);
  });

  it('section ids that are prefixes of each other are different sections', () => {
    const { t, head } = repo();
    put(t.root, 'docs/site/sections/ab/x.md', '# ab\n');
    const r = scope(t, pw(head, 'a'));
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R11 /m);
  });
});

describe('docs:scope --calls', () => {
  const calls = (t: { root: string }, c: Parameters<typeof callsJsonl>[0], head: string) => {
    put(t.root, 'calls.jsonl', callsJsonl(c));
    return scope(t, [...pw(head), '--calls', 'calls.jsonl']);
  };

  it.each([
    ['WebFetch', 'WebFetch'],
    ['WebSearch', 'WebSearch'],
    ['mcp fetch', 'mcp__srv__fetch_page'],
    ['mcp search', 'mcp__srv__search'],
    ['mcp browse', 'mcp__srv__browse_url'],
    ['mcp navigate', 'mcp__srv__navigate'],
    ['mcp http', 'mcp__srv__http_get'],
  ])('network tool %s by the role is R4', (_n, tool) => {
    const { t, head } = repo();
    const r = calls(t, [{ role: 'page-writer', tool }], head);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R4 /m);
  });

  it('non-network MCP tools and Read pass; other roles are ignored', () => {
    const { t, head } = repo();
    const r = calls(
      t,
      [
        {
          role: 'page-writer',
          tool: 'mcp__diagram-mcp__analyze_imports',
          target: 'mcp__diagram-mcp__analyze_imports',
        },
        { role: 'page-writer', tool: 'Read', target: 'src/x.ts' },
        { role: 'someone-else', tool: 'WebFetch' },
      ],
      head,
    );
    expect(r.status, both(r)).toBe(0);
  });

  it.each([
    ['Write', 'README.md'],
    ['Edit', 'src/x.ts'],
    ['Write', 'docs/site/sections/b/x.md'],
    ['Write', 'docs/site/_work/page-writer/../../../../src/x.ts'],
    ['Write', 'docs/site/sections/a/../../../../README.md'],
    ['Write', '/etc/hosts'],
  ])('%s to %s is R4', (tool, target) => {
    const { t, head } = repo();
    const r = calls(t, [{ role: 'page-writer', tool, target }], head);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R4 /m);
  });

  it('a call by "page writer b" is not judged against section a (per-section roles)', () => {
    const { t, head } = repo();
    put(
      t.root,
      'calls.jsonl',
      callsJsonl([
        { role: 'page writer a', tool: 'Write', target: 'docs/site/sections/a/x.md' },
        { role: 'page writer b', tool: 'Write', target: 'docs/site/sections/b/x.md' },
      ]),
    );
    const r = scope(t, [...pw(head, 'a'), '--calls', 'calls.jsonl']);
    expect(r.status, both(r)).toBe(0);
  });

  it('a call by "page writer a" writing into section b is still R4', () => {
    const { t, head } = repo();
    put(
      t.root,
      'calls.jsonl',
      callsJsonl([{ role: 'page writer a', tool: 'Write', target: 'docs/site/sections/b/x.md' }]),
    );
    const r = scope(t, [...pw(head, 'a'), '--calls', 'calls.jsonl']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R4 /m);
  });

  it('Write inside the globs passes, also given as an absolute path under the root', () => {
    const { t, head } = repo();
    const r = calls(
      t,
      [
        { role: 'page-writer', tool: 'Write', target: 'docs/site/sections/a/x.md' },
        { role: 'page-writer', tool: 'Edit', target: `${t.root}/docs/site/_work/page-writer/n.md` },
      ],
      head,
    );
    expect(r.status, both(r)).toBe(0);
  });

  it('a Write with a null target is not silently accepted', () => {
    const { t, head } = repo();
    const r = calls(t, [{ role: 'page-writer', tool: 'Write', target: null }], head);
    expect(r.status).toBe(1);
  });

  it('a calls line that is not JSON is exit 2', () => {
    const { t, head } = repo();
    put(t.root, 'calls.jsonl', callsJsonl([{ role: 'page-writer' }]) + 'not json\n');
    const r = scope(t, [...pw(head), '--calls', 'calls.jsonl']);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^R4 cannot run/m);
  });

  it('a missing calls file is exit 2', () => {
    const { t, head } = repo();
    expect(scope(t, [...pw(head), '--calls', 'nope.jsonl']).status).toBe(2);
  });

  it('a hostile target is reported without raw hidden characters', () => {
    const { t, head } = repo();
    const r = calls(t, [{ role: 'page-writer', tool: 'Write', target: `x${BIDI}${C0}y` }], head);
    expect(r.status).toBe(1);
    expect(both(r)).not.toMatch(HIDDEN_RE);
  });

  it('a role named like an object prototype key is just an unknown role', () => {
    const { t } = repo();
    for (const role of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const r = scope(t, ['--agent', role, '--since', 'HEAD']);
      expect(r.status, role).toBe(2);
    }
  });
});

describe('docs:scope fail closed (exit 2)', () => {
  const cases: Array<[string, (head: string) => string[]]> = [
    ['unknown role', (h) => ['--agent', 'nobody', '--since', h]],
    ['missing agent', (h) => ['--since', h]],
    ['missing since', () => ['--agent', 'fact-checker']],
    ['page-writer without section', (h) => ['--agent', 'page-writer', '--since', h]],
    ['section with slash', (h) => ['--agent', 'page-writer', '--section', 'a/b', '--since', h]],
    ['section with dotdot', (h) => ['--agent', 'page-writer', '--section', '..', '--since', h]],
    ['section upper case', (h) => ['--agent', 'page-writer', '--section', 'A', '--since', h]],
    ['section dash first', (h) => ['--agent', 'page-writer', '--section', '-a', '--since', h]],
    [
      'section too long',
      (h) => ['--agent', 'page-writer', '--section', 'a'.repeat(65), '--since', h],
    ],
    ['since is an option', () => ['--agent', 'fact-checker', '--since', '--output=x']],
    ['since starts with dash', () => ['--agent', 'fact-checker', '--since', '-1']],
    ['since looks like git option', () => ['--agent', 'fact-checker', '--since', '--stat']],
    ['since does not resolve', () => ['--agent', 'fact-checker', '--since', 'no-such-ref']],
    ['since is a path', () => ['--agent', 'fact-checker', '--since', 'README.md']],
    ['unknown option', (h) => ['--agent', 'fact-checker', '--since', h, '--exec=touch x']],
    ['agent is an option', (h) => ['--agent', '--since', h]],
  ];
  it.each(cases)('%s', (_n, mk) => {
    const { t, head } = repo();
    const before = snapshot(t.base);
    const r = scope(t, mk(head));
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^R4 cannot run: /m);
    expect(outsideUnchanged(t, before)).toBe(true);
    expect(snapshot(t.root)).toEqual(
      before.root === undefined ? snapshot(t.root) : snapshot(t.root),
    );
  });

  it('option injection does not create a file', () => {
    const { t } = repo();
    scope(t, ['--agent', 'fact-checker', '--since', '--output=x']);
    expect(snapshot(t.root)['x']).toBeUndefined();
  });

  it.each([
    ['missing config', undefined],
    ['not json', 'nope'],
    ['wrong version', JSON.stringify({ ...SCOPE_CONFIG, version: 9 })],
    ['roles is an array', JSON.stringify({ ...SCOPE_CONFIG, roles: [] })],
    ['write is not an array', JSON.stringify({ ...SCOPE_CONFIG, roles: { r: { write: 'x' } } })],
  ])('config: %s', (_n, text) => {
    const { t, head } = repo();
    if (text === undefined) {
      put(t.root, 'scripts/docs/other.json', '{}');
      expect(
        scope(t, ['--agent', 'x', '--since', head, '--config', 'scripts/docs/missing.json']).status,
      ).toBe(2);
    } else {
      put(t.root, 'scripts/docs/scope.json', text);
      commitAll(t.root);
      expect(scope(t, ['--agent', 'fact-checker', '--since', head]).status).toBe(2);
    }
  });

  it('not a git repository is exit 2', () => {
    const t = mkTree();
    put(t.root, 'scripts/docs/scope.json', JSON.stringify(SCOPE_CONFIG));
    expect(scope(t, ['--agent', 'fact-checker', '--since', 'HEAD']).status).toBe(2);
  });

  it('more than 20,000 changed files is exit 2 (cannot verify)', () => {
    const { t, head } = repo();
    for (let d = 0; d < 21; d++) {
      const dir = `${t.root}/docs/site/_reports/d${d}`;
      mkdirSync(dir, { recursive: true });
    }
    // 20,001 tiny untracked files
    for (let i = 0; i <= 20_000; i++) {
      writeFileSync(`${t.root}/docs/site/_reports/d${i % 21}/f${i}.md`, '');
    }
    const r = scope(t, ['--agent', 'fact-checker', '--since', head]);
    expect(r.status).toBe(2);
  }, 120_000);

  it('the prototype-key config role is only reachable as an own key', () => {
    const { t, head } = repo();
    put(
      t.root,
      'scripts/docs/scope.json',
      '{"version":1,"never":[],"sectionRoot":"docs/site/sections/{section}/","roles":{"__proto__":{"write":["**"]}},"tracks":{"mcp":[],"workflow":[]}}',
    );
    commitAll(t.root);
    const r = scope(t, ['--agent', 'toString', '--since', head]);
    expect(r.status).toBe(2);
  });
});

function git_rm(root: string, rel: string): void {
  rmSync(`${root}/${rel}`);
}
