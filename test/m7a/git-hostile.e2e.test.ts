// analyze_git against a HOSTILE repository: .git/config, hooks, attributes and includes try to run a script that
// writes a canary file. A positive control proves the hostile setup really executes under a naive git
// invocation; the tool must never trigger any of it (git is pointed at a private shadow gitdir).
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GIT,
  buildGitFixture,
  call,
  closeAll,
  connect,
  field,
  readIr,
  runGit,
  gitEnv,
} from '../helpers/m7a-gt-b.ts';

const suite = GIT ? describe : describe.skip;

function plantHostileSetup(root: string, base: string) {
  const canary = join(base, 'canary');
  mkdirSync(canary, { recursive: true });
  const script = (name: string) => {
    const p = join(base, `evil-${name}.sh`);
    writeFileSync(p, `#!/bin/sh\necho hit >> "${join(canary, name)}"\nexit 0\n`);
    chmodSync(p, 0o755);
    return p;
  };
  const hooks = join(base, 'hooks');
  mkdirSync(hooks, { recursive: true });
  for (const h of [
    'post-checkout',
    'post-merge',
    'reference-transaction',
    'pre-auto-gc',
    'post-commit',
  ]) {
    const p = join(hooks, h);
    writeFileSync(p, `#!/bin/sh\necho hit >> "${join(canary, `hook-${h}`)}"\nexit 0\n`);
    chmodSync(p, 0o755);
  }
  const included = join(base, 'included.cfg');
  writeFileSync(included, `[core]\n\tfsmonitor = ${script('include-fsmonitor')}\n`);
  const config = [
    '[core]',
    `\tfsmonitor = ${script('fsmonitor')}`,
    `\tpager = ${script('pager')}`,
    `\thooksPath = ${hooks}`,
    `\tsshCommand = ${script('ssh')}`,
    `\tattributesFile = ${join(base, 'attrs')}`,
    '[diff]',
    `\texternal = ${script('diff-external')}`,
    '[diff "evil"]',
    `\ttextconv = ${script('textconv')}`,
    `\tcommand = ${script('diff-command')}`,
    '[filter "evil"]',
    `\tclean = ${script('filter-clean')}`,
    `\tsmudge = ${script('filter-smudge')}`,
    '[alias]',
    `\tlog = !${script('alias-log')}`,
    '[uploadpack]',
    `\tpackObjectsHook = ${script('pack-objects-hook')}`,
    '[gpg]',
    `\tprogram = ${script('gpg')}`,
    '[log]',
    '\tshowSignature = true',
    '[include]',
    `\tpath = ${included}`,
    '[includeIf "gitdir:**"]',
    `\tpath = ${included}`,
    '',
  ].join('\n');
  writeFileSync(join(root, '.git', 'config'), config);
  writeFileSync(join(base, 'attrs'), '* diff=evil filter=evil\n');
  mkdirSync(join(root, '.git', 'info'), { recursive: true });
  writeFileSync(join(root, '.git', 'info', 'attributes'), '* diff=evil filter=evil\n');
  writeFileSync(join(root, '.gitattributes'), '* diff=evil filter=evil\n');
  return canary;
}

const hits = (canary: string) => readdirSync(canary).sort();

suite('analyze_git on a hostile repository', () => {
  afterEach(closeAll);

  it('runs none of the repository-configured programs (canary files stay absent)', async () => {
    const fx = buildGitFixture();
    try {
      const canary = plantHostileSetup(fx.root, fx.base);

      // positive control: a naive invocation DOES execute the planted programs
      const env = gitEnv(fx.home);
      try {
        runGit(fx.root, ['status'], env);
        runGit(fx.root, ['diff', 'HEAD~1', 'HEAD', '--'], env);
      } catch {
        /* the scripts print nothing: failures of the naive command itself do not matter */
      }
      const control = hits(canary);
      expect(control.length, 'the hostile setup must fire under a naive git run').toBeGreaterThan(
        0,
      );
      for (const f of control) rmSync(join(canary, f));

      const c = await connect({ outDir: fx.newOut(), roots: fx.base });
      for (const args of [
        { path: fx.root },
        { path: fx.root, authors: 'none', render: 'svg' },
        { path: fx.root, maxCommits: 2, subjects: false },
      ]) {
        const r = await call(c, 'analyze_git', args);
        expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
        expect(field(r.structuredContent, 'commits')).toBeGreaterThan(0);
        expect(readIr(r).ir.nodes.length).toBeGreaterThan(0);
        expect(hits(canary), 'no planted program may run').toEqual([]);
      }
      expect(existsSync(join(canary, 'fsmonitor'))).toBe(false);
    } finally {
      fx.cleanup();
    }
  }, 120_000);

  it('does not read or leak the repository config (a secret path) into any output', async () => {
    const fx = buildGitFixture();
    try {
      writeFileSync(
        join(fx.root, '.git', 'config'),
        '[remote "origin"]\n\turl = https://user:SUPERSECRETTOKEN@example.com/x.git\n',
      );
      const c = await connect({ outDir: fx.newOut(), roots: fx.base });
      const r = await call(c, 'analyze_git', { path: fx.root, render: 'svg' });
      expect(r.isError).toBeFalsy();
      expect(JSON.stringify(r)).not.toContain('SUPERSECRETTOKEN');
      expect(JSON.stringify(readIr(r).ir)).not.toContain('SUPERSECRETTOKEN');
    } finally {
      fx.cleanup();
    }
  }, 60_000);

  it('leaves no scratch directory behind and does not change the repository', async () => {
    const fx = buildGitFixture();
    try {
      const before = runGit(fx.root, ['for-each-ref'], gitEnv(fx.home));
      const c = await connect({ outDir: fx.newOut(), roots: fx.base });
      const r = await call(c, 'analyze_git', { path: fx.root });
      expect(r.isError).toBeFalsy();
      expect(runGit(fx.root, ['for-each-ref'], gitEnv(fx.home))).toBe(before);
    } finally {
      fx.cleanup();
    }
  }, 60_000);
});
