// Secret NAME rules (.env, *.pem, id_rsa*, credentials, ...) are file-name rules. A directory named `env`
// (axios has lib/env/data.js) must stay visible and readable; secret files stay secret everywhere.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { Sandbox, isSecretPath } from '../../src/sandbox.ts';

let base: string;
let root: string;
let sb: Sandbox;

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof DiagramError ? e.code : `other:${String(e)}`;
  }
  return 'ok';
};

const put = (rel: string, data = 'x') => {
  const p = join(root, ...rel.split('/'));
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, data);
};

beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'sbx-env-')));
  root = join(base, 'root');
  mkdirSync(root);
  // directories that merely share a name with a secret file rule
  put('lib/env/data.js');
  put('lib/env/index.js');
  put('prod.env/settings.js');
  put('env/top.js');
  put('lib/env2/x.js');
  // secret files
  for (const f of [
    '.env',
    'a.pem',
    'id_rsa',
    'credentials',
    'secrets.json',
    'service-account-x.json',
    '.npmrc',
    '.envrc',
    '.env.local',
    'lib/env/.env',
    'lib/env/key.pem',
    'lib/env/credentials',
  ])
    put(f);
  put('plain.js');
  // a file called prod.env (kept in a separate dir; a dir named prod.env exists at the root)
  put('conf/prod.env');
  // secret directories
  put('.ssh/config');
  put('.aws/credentials');
  // virtualenv-style directory named .env
  put('venv-holder/.env/pyvenv.cfg');
  put('.env.d/x.js');
  sb = new Sandbox({ readRoots: [root], outDir: join(base, 'out') });
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('a directory named env is visible and readable', () => {
  it('listDir shows lib/env and prod.env as directories', () => {
    const top = sb.listDir(root);
    expect(top.find((e) => e.name === 'env')).toEqual({ name: 'env', isDir: true });
    expect(top.find((e) => e.name === 'prod.env')).toEqual({ name: 'prod.env', isDir: true });
    const lib = sb.listDir(join(root, 'lib'));
    expect(lib.find((e) => e.name === 'env')).toEqual({ name: 'env', isDir: true });
  });

  it('listDirDetailed shows it as a dir without counting it as a hidden secret', () => {
    const lib = sb.listDirDetailed(join(root, 'lib'));
    expect(lib.entries.find((e) => e.name === 'env')?.kind).toBe('dir');
    expect(lib.hiddenSecret).toBe(0);
    const top = sb.listDirDetailed(root);
    expect(top.entries.find((e) => e.name === 'prod.env')?.kind).toBe('dir');
    expect(top.entries.find((e) => e.name === 'env')?.kind).toBe('dir');
  });

  it('can be entered and resolved', () => {
    expect(sb.resolveReadPath('lib/env')).toBe(join(root, 'lib', 'env'));
    expect(sb.resolveReadPath(join(root, 'prod.env'))).toBe(join(root, 'prod.env'));
    expect(sb.resolveReadPath('env')).toBe(join(root, 'env'));
    const children = sb.listDir(join(root, 'lib', 'env')).map((e) => e.name);
    expect(children).toContain('data.js');
    expect(children).toContain('index.js');
  });

  it('a normal file inside it is readable', () => {
    expect(sb.resolveReadPath('lib/env/data.js')).toBe(join(root, 'lib', 'env', 'data.js'));
    expect(sb.readFile('lib/env/data.js').toString()).toBe('x');
    expect(sb.readFile(join(root, 'prod.env', 'settings.js')).toString()).toBe('x');
  });
});

describe('secrets stay secret', () => {
  it.each([
    '.env',
    '.envrc',
    '.env.local',
    'a.pem',
    'id_rsa',
    'credentials',
    'secrets.json',
    'service-account-x.json',
    '.npmrc',
    'conf/prod.env',
  ])('file %s is denied', (p) => {
    expect(code(() => sb.resolveReadPath(p))).toBe('PATH_DENIED');
    expect(code(() => sb.readFile(p))).toBe('PATH_DENIED');
  });

  it('secret files are hidden from listings and counted', () => {
    const top = sb.listDirDetailed(root);
    const names = top.entries.map((e) => e.name);
    for (const n of [
      '.env',
      '.envrc',
      '.env.local',
      'a.pem',
      'id_rsa',
      'credentials',
      'secrets.json',
    ])
      expect(names).not.toContain(n);
    expect(top.hiddenSecret).toBeGreaterThan(0);
    expect(sb.listDir(root).map((e) => e.name)).not.toContain('.env');
    const conf = sb.listDirDetailed(join(root, 'conf'));
    expect(conf.entries.map((e) => e.name)).not.toContain('prod.env');
    expect(conf.hiddenSecret).toBe(1);
  });

  it('secret directories .ssh and .aws are denied and hidden', () => {
    expect(code(() => sb.resolveReadPath('.ssh'))).toBe('PATH_DENIED');
    expect(code(() => sb.resolveReadPath('.ssh/config'))).toBe('PATH_DENIED');
    expect(code(() => sb.resolveReadPath('.aws/credentials'))).toBe('PATH_DENIED');
    expect(code(() => sb.listDirDetailed(join(root, '.ssh')))).toBe('PATH_DENIED');
    const names = sb.listDir(root).map((e) => e.name);
    expect(names).not.toContain('.ssh');
    expect(names).not.toContain('.aws');
  });

  it('a directory named .env (virtualenv style) stays hidden and denied', () => {
    expect(code(() => sb.resolveReadPath('venv-holder/.env'))).toBe('PATH_DENIED');
    const d = sb.listDirDetailed(join(root, 'venv-holder'));
    expect(d.entries.map((e) => e.name)).not.toContain('.env');
    expect(d.hiddenSecret).toBe(1);
    expect(sb.listDir(join(root, 'venv-holder')).map((e) => e.name)).not.toContain('.env');
  });

  it('a directory named .env.d is judged by the .env* rule and hidden', () => {
    expect(code(() => sb.resolveReadPath('.env.d'))).toBe('PATH_DENIED');
    expect(sb.listDir(root).map((e) => e.name)).not.toContain('.env.d');
  });

  it('secret files inside a plain env directory are still hidden and denied', () => {
    for (const p of ['lib/env/.env', 'lib/env/key.pem', 'lib/env/credentials']) {
      expect(code(() => sb.resolveReadPath(p))).toBe('PATH_DENIED');
      expect(code(() => sb.readFile(p))).toBe('PATH_DENIED');
    }
    const d = sb.listDirDetailed(join(root, 'lib', 'env'));
    const names = d.entries.map((e) => e.name);
    expect(names).toEqual(expect.arrayContaining(['data.js', 'index.js']));
    for (const n of ['.env', 'key.pem', 'credentials']) expect(names).not.toContain(n);
    expect(d.hiddenSecret).toBe(3);
  });

  it('.git config path rules are unchanged', () => {
    expect(isSecretPath('.git/config')).toBe(true);
    expect(isSecretPath('.git/modules/sub/config')).toBe(true);
    expect(isSecretPath('.git/config', true)).toBe(true);
    expect(isSecretPath('.git/HEAD')).toBe(false);
  });
});

describe('no existence oracle for secret names', () => {
  it('missing secret files give PATH_DENIED, not NOT_FOUND', () => {
    for (const p of [
      'missing/.env',
      'lib/prod.env',
      'lib/env/missing.pem',
      'nope/id_rsa',
      '.env.production',
    ])
      expect(
        code(() => sb.resolveReadPath(p)),
        p,
      ).toBe('PATH_DENIED');
  });

  it('a missing plain path still gives NOT_FOUND', () => {
    expect(code(() => sb.resolveReadPath('lib/env2/y.js'))).toBe('NOT_FOUND');
    expect(code(() => sb.resolveReadPath('lib/env/missing.js'))).toBe('NOT_FOUND');
    expect(code(() => sb.resolveReadPath('lib/envx'))).toBe('NOT_FOUND');
    expect(code(() => sb.resolveReadPath('lib/env2/x.js'))).toBe('ok');
  });

  it('a missing path under a secret directory is denied', () => {
    expect(code(() => sb.resolveReadPath('.ssh/nope'))).toBe('PATH_DENIED');
  });
});

describe('isSecretPath', () => {
  it('judges the one-argument form as a file (unchanged)', () => {
    expect(isSecretPath('lib/env')).toBe(true);
    expect(isSecretPath('env')).toBe(true);
    expect(isSecretPath('prod.env')).toBe(true);
    expect(isSecretPath('.env')).toBe(true);
    expect(isSecretPath('lib/env/key.pem')).toBe(true);
    expect(isSecretPath('lib/env/data.js')).toBe(false);
    expect(isSecretPath('src/env.ts')).toBe(false);
    expect(isSecretPath('lib/env', false)).toBe(true);
  });

  it('judges the last component as a directory name when isDir is true', () => {
    expect(isSecretPath('lib/env', true)).toBe(false);
    expect(isSecretPath('env', true)).toBe(false);
    expect(isSecretPath('prod.env', true)).toBe(false);
    expect(isSecretPath('.env', true)).toBe(true);
    expect(isSecretPath('venv-holder/.env', true)).toBe(true);
    expect(isSecretPath('.ssh', true)).toBe(true);
    expect(isSecretPath('x/.aws', true)).toBe(true);
    expect(isSecretPath('lib/env/key.pem', true)).toBe(true);
  });
});

// Review findings: a directory swapped for a file after resolveReadPath, and a link named like a secret file.
describe('review regressions: kind is judged again at read time', () => {
  it('readFile refuses a file named env even when resolveReadPath judged a directory (swap race)', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sbx-swap-')));
    try {
      const r = join(dir, 'root');
      mkdirSync(r);
      writeFileSync(join(r, 'env'), 'TOKEN=1'); // the swapped-in file
      const s = new Sandbox({ readRoots: [r], outDir: join(dir, 'out') });
      const orig = s.resolveReadPath.bind(s);
      s.resolveReadPath = () => join(r, 'env'); // the stale answer of the directory-kind judgement
      expect(code(() => s.readFile('env'))).toBe('PATH_DENIED');
      s.resolveReadPath = orig;
      expect(code(() => s.readFile('env'))).toBe('PATH_DENIED'); // a plain read of that file is denied too
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a link named like a secret file that leads to a normal file is denied, and so is a bare file env', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sbx-link-')));
    try {
      const r = join(dir, 'root');
      mkdirSync(r);
      writeFileSync(join(r, 'notes.txt'), 'hello');
      writeFileSync(join(r, 'env'), 'x');
      symlinkSync(join(r, 'notes.txt'), join(r, 'prod.env'));
      const s = new Sandbox({ readRoots: [r], outDir: join(dir, 'out') });
      expect(code(() => s.readFile('prod.env'))).toBe('PATH_DENIED');
      expect(code(() => s.readFile('env'))).toBe('PATH_DENIED');
      expect(code(() => s.readFile('notes.txt'))).toBe('ok');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
