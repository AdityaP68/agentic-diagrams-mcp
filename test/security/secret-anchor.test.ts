// Audit finding F8: a config found in the working directory may narrow readRoots, but narrowing into a secret
// directory must not make its contents readable (the secret check used to be relative to the narrowed root).
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.ts';
import { DiagramError } from '../../src/errors.ts';
import { Sandbox, isSecretPath } from '../../src/sandbox.ts';

let repo: string;

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof DiagramError ? e.code : `other:${String(e)}`;
  }
  return 'ok';
};

const SECRET_FILES: [string, string][] = [
  ['.ssh', 'config'],
  ['.gnupg', 'pubring.kbx'],
  ['.config/gh', 'hosts.yml'],
  ['.git', 'config'],
];

beforeEach(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), 'anchor-')));
  for (const [dir, file] of SECRET_FILES) {
    mkdirSync(join(repo, dir), { recursive: true });
    writeFileSync(join(repo, dir, file), 'x');
  }
  mkdirSync(join(repo, 'src'));
  writeFileSync(join(repo, 'src', 'a.ts'), 'x');
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

function sandboxFor(readRoots: string[]) {
  writeFileSync(join(repo, 'diagram-mcp.config.json'), JSON.stringify({ readRoots }));
  const cfg = loadConfig({ cwd: repo, env: {} });
  return new Sandbox({ ...cfg, maxFileBytes: 1000 });
}

describe('secret policy survives narrowing readRoots in a repository config', () => {
  it.each(SECRET_FILES)('%s/%s stays denied when the root is narrowed to %s', (dir, file) => {
    const sb = sandboxFor([dir]);
    expect(code(() => sb.resolveReadPath(join(repo, dir, file)))).toBe('PATH_DENIED');
    expect(code(() => sb.readFile(join(repo, dir, file)))).toBe('PATH_DENIED');
  });

  it('a narrowed secret directory cannot be listed at all', () => {
    const sb = sandboxFor(['.ssh']);
    expect(code(() => sb.listDirDetailed(join(repo, '.ssh')))).toBe('PATH_DENIED');
  });

  it('a normal narrowed root still reads', () => {
    const sb = sandboxFor(['src']);
    expect(code(() => sb.resolveReadPath(join(repo, 'src', 'a.ts')))).toBe('ok');
  });

  it("an explicit environment root is the owner's choice and unchanged", () => {
    const cfg = loadConfig({
      cwd: repo,
      env: { DIAGRAM_MCP_READ_ROOTS: join(repo, 'src') },
    });
    expect(cfg.secretAnchor).toBeUndefined();
  });

  it('submodule and worktree git configs are secret (review L4)', () => {
    expect(isSecretPath('.git/modules/sub/config')).toBe(true);
    expect(isSecretPath('.git/modules/a/b/config')).toBe(true);
    expect(isSecretPath('.git/config.worktree')).toBe(true);
    expect(isSecretPath('.git/HEAD')).toBe(false);
  });

  it('listDir hides secrets by path when a root is narrowed (review L3)', () => {
    const sb = sandboxFor(['.git']);
    expect(sb.listDir(join(repo, '.git')).map((e) => e.name)).not.toContain('config');
  });
});
