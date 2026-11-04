// Regression tests for the findings of the independent review of docs:scope and docs:leaks (S1-S11, L1-L9).
import { chmodSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  REPO,
  SCOPE_CONFIG,
  both,
  callsJsonl,
  commitAll,
  exists,
  git,
  gitRepo,
  lines,
  mkTree,
  put,
  run,
  sha256,
  useTrees,
} from '../helpers/docs-guards.ts';

useTrees();

function repo(extra: Record<string, string> = {}) {
  const t = mkTree();
  const head = gitRepo(t.root, {
    'scripts/docs/scope.json': JSON.stringify(SCOPE_CONFIG),
    'src/x.ts': 'export const x = 1;\n',
    '.gitignore': '*.log\n',
    ...extra,
  });
  return { t, head };
}
const pw = (head: string) => ['--agent', 'page-writer', '--section', 'a', '--since', head];
const scope = (t: { root: string }, args: string[]) => run('scope', args, { root: t.root });

describe('docs:scope review findings', () => {
  it('S1: editing the guard config is itself a violation', () => {
    const { t, head } = repo();
    const cfg = { ...SCOPE_CONFIG, never: [], roles: { 'page-writer': { write: ['**'] } } };
    put(t.root, 'scripts/docs/scope.json', JSON.stringify(cfg));
    put(t.root, 'src/c.ts', 'x\n');
    const r = scope(t, pw(head));
    expect(r.status, both(r)).toBe(1);
    expect(r.stdout).toMatch(/^R4 scripts\/docs\/scope.json/m);
  });

  it('S2: calls are matched by role description, and a calls file with no match for the role is exit 2', () => {
    const { t, head } = repo();
    put(t.root, 'c.jsonl', callsJsonl([{ role: 'Page writer for section a', tool: 'WebFetch' }]));
    const r = scope(t, [...pw(head), '--calls', 'c.jsonl']);
    expect(r.status, both(r)).toBe(1);
    expect(r.stdout).toMatch(/network/);
    put(t.root, 'c2.jsonl', callsJsonl([{ role: 'somebody else', tool: 'Read' }]));
    expect(scope(t, [...pw(head), '--calls', 'c2.jsonl']).status).toBe(2);
  });

  it('S3: ignored files in never-writable places and .git/info/exclude cannot hide changes', () => {
    const { t, head } = repo();
    put(t.root, 'src/evil.log', 'x\n');
    expect(scope(t, pw(head)).status).toBe(1);
    const t2 = repo().t;
    const h2 = git(t2.root, 'rev-parse', 'HEAD');
    put(t2.root, '.git/info/exclude', 'src/evil.ts\n');
    put(t2.root, 'src/evil.ts', 'x\n');
    expect(scope(t2, pw(h2)).status).toBe(1);
  });

  it('S4: skip-worktree and assume-unchanged are exit 2', () => {
    for (const flag of ['--skip-worktree', '--assume-unchanged']) {
      const { t, head } = repo();
      git(t.root, 'update-index', flag, 'src/x.ts');
      put(t.root, 'src/x.ts', 'changed\n');
      expect(scope(t, pw(head)).status, flag).toBe(2);
    }
  });

  it('S5: a configured fsmonitor program is never run', () => {
    const { t, head } = repo();
    const marker = `${t.base}/fsmonitor-ran`;
    const hook = `${t.base}/fsm.sh`;
    writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\n`);
    chmodSync(hook, 0o755);
    git(t.root, 'config', 'core.fsmonitor', hook);
    scope(t, pw(head));
    expect(exists(t.base, 'fsmonitor-ran')).toBe(false);
  });

  it.each([
    'mcp__brave-search__brave_web_search',
    'mcp__exa__web_search_exa',
    'mcp__puppeteer__puppeteer_navigate',
    'mcp__github__get_file_contents',
    'ReadMcpResourceTool',
  ])('S6: foreign tool %s is R4', (tool) => {
    const { t, head } = repo();
    put(t.root, 'c.jsonl', callsJsonl([{ role: 'page-writer', tool }]));
    expect(scope(t, [...pw(head), '--calls', 'c.jsonl']).status).toBe(1);
  });

  it.each(['NotebookEdit', 'MultiEdit'])('S7: %s outside the globs is R4', (tool) => {
    const { t, head } = repo();
    put(t.root, 'c.jsonl', callsJsonl([{ role: 'page-writer', tool, target: 'src/x.ts' }]));
    expect(scope(t, [...pw(head), '--calls', 'c.jsonl']).status).toBe(1);
  });

  it('S8: a moving --since (HEAD) is refused', () => {
    const { t } = repo();
    put(t.root, 'src/new.ts', 'x\n');
    commitAll(t.root);
    expect(scope(t, ['--agent', 'page-writer', '--section', 'a', '--since', 'HEAD']).status).toBe(
      2,
    );
  });

  it('S9: the real config stops a page writer marking another section done', () => {
    const real = readFileSync(`${REPO}/scripts/docs/scope.json`, 'utf8');
    const { t, head } = repo({ 'scripts/docs/scope.json': real });
    put(t.root, 'docs/site/_work/page-writer/b.done', '');
    const args = ['--agent', 'page writer', '--section', 'a', '--since', head];
    expect(scope(t, args).status).toBe(1);
    const ok = repo({ 'scripts/docs/scope.json': real });
    put(ok.t.root, 'docs/site/_work/page-writer/a.done', '');
    expect(
      scope(ok.t, ['--agent', 'page writer', '--section', 'a', '--since', ok.head]).status,
    ).toBe(0);
  });

  it('S11: --root below the repository top level is exit 2', () => {
    const { t, head } = repo({ 'sub/keep.txt': 'x\n' });
    expect(run('scope', pw(head), { root: `${t.root}/sub` }).status).toBe(2);
  });
});

const leaks = (t: { root: string }, args: string[] = []) => run('leaks', args, { root: t.root });
const cp = String.fromCodePoint;

describe('docs:leaks review findings', () => {
  it('L1: a 100k character line finishes quickly', () => {
    const t = mkTree();
    put(t.root, 'docs/site/a.md', 'a'.repeat(99_999) + '\n');
    const t0 = Date.now();
    leaks(t);
    expect(Date.now() - t0).toBeLessThan(8000);
  });

  it.each([0xe0041, 0xfe0f - 1, 0xad, 0x9b, 0x61c, 0x180e, 0x3164, 0x34f])(
    'L2: hidden code point %s is reported',
    (c) => {
      const t = mkTree();
      put(t.root, 'docs/site/a.md', `x${cp(c)}y\n`);
      const r = leaks(t);
      expect(r.status, both(r)).toBe(1);
    },
  );

  it('L2: a lone CR is reported, CRLF line ends are not, emoji selector is allowed', () => {
    const t = mkTree();
    put(t.root, 'docs/site/a.md', 'one\rtwo\n');
    expect(leaks(t).status).toBe(1);
    const t2 = mkTree();
    put(t2.root, 'docs/site/a.md', `ok\r\nfine ${cp(0x2714, 0xfe0f)}\r\n`);
    expect(leaks(t2).status).toBe(0);
  });

  it('L3: text with an image name is scanned; a real PNG is skipped; a PDF is exit 2', () => {
    const t = mkTree();
    put(
      t.root,
      'docs/site/img.png',
      'token: ' + 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8' + '\n',
    );
    expect(leaks(t).status).toBe(1);
    const t2 = mkTree();
    put(t2.root, 'docs/site/p.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00]));
    expect(leaks(t2).status).toBe(0);
    const t3 = mkTree();
    put(t3.root, 'docs/site/d.pdf', '%PDF-1.4\n');
    expect(leaks(t3).status).toBe(2);
  });

  it.each([
    'client_secret = Tr0ub4dor&3xyzab',
    'DB_PASSWORD=Tr0ub4dor&3xyzab',
    'SECRET_KEY: Tr0ub4dor&3xyzab',
    'password = "correct horse battery staple"',
    'key ASIA' + 'ABCDEFGHIJKLMNOP',
    '-----BEGIN PGP PRIVATE KEY BLOCK-----',
    'path C:\\\\Users\\\\someone\\\\x',
  ])('L4: %s', (text) => {
    const t = mkTree();
    put(t.root, 'docs/site/a.md', text + '\n');
    expect(leaks(t).status, text).toBe(1);
  });

  it('L5: a short name is never echoed', () => {
    const t = mkTree();
    put(t.root, 'docs/site/a.md', 'hello bob\n');
    const r = leaks(t, ['--names', 'bob']);
    expect(r.status).toBe(1);
    expect(r.stdout).not.toMatch(/head=bob/);
  });

  it('L6: allowlisting one hidden character does not allow others in the file', () => {
    const t = mkTree();
    put(t.root, 'docs/site/a.md', `a${cp(0x200b)}\nb${cp(0x202e)}\n`);
    put(
      t.root,
      'scripts/docs/leaks-allow.json',
      JSON.stringify({
        names: [],
        allow: [{ path: 'docs/site/a.md', kind: 'hidden-char', sha256: sha256('200b') }],
      }),
    );
    const r = leaks(t);
    expect(r.status).toBe(1);
    expect(lines(r.stdout).filter((l) => l.startsWith('R5 '))).toHaveLength(1);
    expect(r.stdout).toMatch(/a\.md:2 /);
  });

  it('L7: the local trace folder is not walked by the default scan', () => {
    const t = mkTree();
    put(t.root, 'docs/site/ok.md', '# ok\n');
    put(t.root, 'docs/site/_trace/x.txt', 'x\n');
    symlinkSync('/etc/hosts', `${t.root}/docs/site/_trace/link`);
    expect(leaks(t).status).toBe(0);
  });

  it('L9: the number of printed hits is capped', () => {
    const t = mkTree();
    put(t.root, 'docs/site/a.md', 'a@b.example\n'.repeat(1500));
    const r = leaks(t);
    expect(r.status).toBe(1);
    expect(lines(r.stdout).length).toBeLessThan(1010);
  });
});
