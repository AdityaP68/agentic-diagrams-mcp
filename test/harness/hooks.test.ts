import { spawnSync } from 'node:child_process';
import { mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkCommand } from '../../scripts/hooks/guard-bash.mjs';
import { onlyFile } from '../../scripts/hooks/post-edit.mjs';
import { fingerprint } from '../../scripts/hooks/stop-check.mjs';
import { checkPath } from '../../scripts/hooks/guard-write.mjs';

const R = '/repo';
const blocked = (c: string, cwd = R) => checkCommand(c, cwd, R);

describe('guard-bash', () => {
  for (const c of [
    'curl http://x',
    'wget x',
    'echo hi | curl -d @- y',
    'c\\url x',
    '"curl" x',
    '/usr/bin/curl x',
    'sudo curl x',
    'FOO=1 curl x',
    'nc host 80',
    'npm install left-pad',
    'npm i x',
    'npm in x',
    'npm --prefix . install x',
    'npm install evil && npm ci --ignore-scripts',
    'npm ci',
    'npm ci --ignore-scripts=false',
    'pnpm add x',
    'pip install x',
    'npx cowsay',
    'git push origin main',
    'git -c a=b push',
    'git -C . push',
    'git --no-pager push',
    'npx vitest run -u',
    'rm -rf /tmp/x',
    'rm -rf ../x',
    'rm -rf ~/x',
    'rm -fr /',
    'rm -f -r /',
    'rm --recursive --force /x',
    'rm -rf "/Users/x"',
    'rm -rf .',
    'rm -rf .git',
    'cd .. && rm -rf Documents',
    'echo x > package-lock.json',
    'echo x | tee docs/ledger/tasks.jsonl',
    'echo x >> fixtures/a/expected/x.json',
  ]) {
    it(`blocks: ${c}`, () => expect(blocked(c)).toBeTruthy());
  }
  it('uses the workspace root, not the payload cwd', () => {
    expect(blocked('echo x > ledger/tasks.jsonl', `${R}/docs`)).toBeTruthy();
    expect(blocked('rm -rf ../../x', `${R}/docs`)).toBeTruthy();
  });
  for (const c of [
    'npm ci --ignore-scripts',
    'npm run check',
    'npx --no-install tsx scripts/ledger.ts plan x',
    'npx vitest run',
    'npx tsc --noEmit',
    'git commit -m x',
    'git status',
    'rm -rf out',
    'rm -rf ./out/x',
    'cd src && ls',
    'ls',
  ]) {
    it(`allows: ${c}`, () => expect(blocked(c)).toBeNull());
  }
});

describe('guard-write', () => {
  for (const f of [
    'package-lock.json',
    'Package-Lock.json',
    'fixtures/a/expected/x.json',
    'fixtures/expected/x.svg',
    'docs/ledger/tasks.jsonl',
    '.env',
    '/etc/passwd',
    'k.pem',
    '.claude/settings.json',
    '.claude/agents/reviewer.md',
    'scripts/hooks/guard-write.mjs',
    'test/harness/context-budget.test.ts',
  ])
    it(`blocks: ${f}`, () => expect(checkPath(f, R, R)).toBeTruthy());
  it('resolves relative paths against cwd but protects relative to the root', () => {
    expect(checkPath('ledger/tasks.jsonl', `${R}/docs`, R)).toBeTruthy();
    expect(checkPath('a/expected/x', `${R}/fixtures`, R)).toBeTruthy();
  });
  for (const f of ['src/a.ts', 'docs/STATE.md', 'fixtures/a/input/x.ts'])
    it(`allows: ${f}`, () => expect(checkPath(f, R, R)).toBeNull());
});

describe('hook scripts run as processes (path spaces, symlinks, fail-closed)', () => {
  const script = (s: string) => resolve(import.meta.dirname, `../../scripts/hooks/${s}`);
  const run = (path: string, input: string) =>
    spawnSync(process.execPath, [path], { input, encoding: 'utf8' });
  const payload = (command: string) =>
    JSON.stringify({ tool_input: { command }, cwd: process.cwd() });

  it('guard-bash exits 2 on a blocked command', () => {
    const r = run(script('guard-bash.mjs'), payload('git push'));
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('BLOCKED');
  });
  it('guard-bash still blocks when invoked through a symlinked path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hooklink-'));
    symlinkSync(resolve(import.meta.dirname, '../../scripts/hooks'), join(dir, 'h'));
    expect(run(join(dir, 'h/guard-bash.mjs'), payload('git push')).status).toBe(2);
  });
  it('fails closed on unreadable payloads', () => {
    expect(run(script('guard-bash.mjs'), 'not json').status).toBe(2);
    expect(run(script('guard-write.mjs'), 'not json').status).toBe(2);
  });
  it('guard-write exits 2 on the lockfile and the notebook path, 0 on src', () => {
    const f = (tool_input: object) =>
      run(script('guard-write.mjs'), JSON.stringify({ tool_input, cwd: process.cwd() })).status;
    expect(f({ file_path: 'package-lock.json' })).toBe(2);
    expect(f({ notebook_path: 'package-lock.json' })).toBe(2);
    expect(f({ file_path: 'src/a.ts' })).toBe(0);
  });
});

describe('hook output stays small', () => {
  const tsc = [
    'src/a.ts(3,5): error TS2322: Type x.',
    '  Type y is not assignable.',
    'src/b.ts(1,1): error TS2304: Cannot find name.',
    'src/a.ts(9,2): error TS1005: Expected.',
  ].join('\n');
  it('post-edit keeps only the edited file and its continuation lines', () => {
    expect(onlyFile(tsc, 'src/a.ts').split('\n')).toEqual([
      'src/a.ts(3,5): error TS2322: Type x.',
      '  Type y is not assignable.',
      'src/a.ts(9,2): error TS1005: Expected.',
    ]);
    expect(onlyFile(tsc, 'src/c.ts')).toBe('');
  });
  it('stop-check fingerprint is stable for an unchanged tree', () => {
    expect(fingerprint(process.cwd())).toBe(fingerprint(process.cwd()));
  });
});
