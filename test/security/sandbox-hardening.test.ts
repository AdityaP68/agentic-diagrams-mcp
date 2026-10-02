// Regression tests for the M1 reviewer findings (oracle, secrets, symlinked outDir, hard links, ..foo).
import { spawnSync } from 'node:child_process';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { Sandbox, isSecretPath } from '../../src/sandbox.ts';

let base: string;
let root: string;
let outside: string;
let sb: Sandbox;

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof DiagramError ? e.code : `other:${String(e)}`;
  }
  return 'ok';
};

beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'sbx2-')));
  root = join(base, 'root');
  outside = join(base, 'outside');
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(root, '.docker'));
  mkdirSync(outside);
  writeFileSync(join(root, 'src', 'a.ts'), 'hello');
  writeFileSync(join(root, '..foo'), 'dots');
  writeFileSync(join(root, 'big.txt'), 'x'.repeat(100));
  writeFileSync(join(root, '.envrc'), 's');
  writeFileSync(join(root, 'Prod.env'), 's');
  writeFileSync(join(root, 'ok.ts'), '');
  writeFileSync(join(outside, 'exists.txt'), 'x');
  symlinkSync(base, join(root, 'esc'));
  sb = new Sandbox({ readRoots: [root], outDir: join(base, 'out'), maxFileBytes: 50 });
});

describe('existence oracle through escaping symlinks', () => {
  it('denies both existing and missing targets under an escaping symlink', () => {
    expect(code(() => sb.resolveReadPath('esc/outside/exists.txt'))).toBe('PATH_DENIED');
    expect(code(() => sb.resolveReadPath('esc/outside/nope.txt'))).toBe('PATH_DENIED');
    expect(code(() => sb.resolveReadPath('esc/nope/deeper/x'))).toBe('PATH_DENIED');
  });
  it('still reports NOT_FOUND for missing paths that stay inside the root', () => {
    expect(code(() => sb.resolveReadPath('src/missing.ts'))).toBe('NOT_FOUND');
  });
  it('does not echo roots in hints or long input in NOT_FOUND', () => {
    try {
      sb.resolveReadPath('/etc/hosts');
    } catch (e) {
      expect(JSON.stringify((e as DiagramError).detail)).not.toContain(root);
    }
    try {
      sb.resolveReadPath(`${'a'.repeat(3000)}.ts`);
    } catch (e) {
      expect(JSON.stringify((e as DiagramError).detail).length).toBeLessThan(300);
    }
  });
});

describe('names that look like traversal but are legal', () => {
  it('allows a file named ..foo inside the root', () => {
    expect(sb.resolveReadPath('..foo')).toBe(join(root, '..foo'));
  });
});

describe('secret policy', () => {
  it.each([
    'Prod.env',
    '.envrc',
    'id_rsa.bak',
    'id_ed25519_sk',
    '.git-credentials.bak',
    '.docker/config.json',
    '.config/gh/hosts.yml',
    '.pypirc',
    '.yarnrc.yml',
    'infra/terraform.tfstate',
    'service-account-prod.json',
    '.git/config',
    '.bash_history',
    '.SSH/config',
  ])('flags %s', (p) => expect(isSecretPath(p)).toBe(true));
  it.each(['src/history.ts', 'docs/environment.md', 'src/keyboard.ts', 'index.env.ts'])(
    'does not flag %s',
    (p) => expect(isSecretPath(p)).toBe(false),
  );
  it('denies them on read, and listDir hides them entirely', () => {
    expect(code(() => sb.resolveReadPath('.envrc'))).toBe('PATH_DENIED');
    expect(code(() => sb.resolveReadPath('Prod.env'))).toBe('PATH_DENIED');
    expect(code(() => sb.resolveReadPath('.docker/config.json'))).toBe('PATH_DENIED');
    const names = sb.listDir('.').map((e) => e.name);
    expect(names).toContain('src');
    expect(names).toContain('..foo');
    for (const hidden of ['.envrc', 'Prod.env', '.docker']) expect(names).not.toContain(hidden);
  });
});

describe('readFile', () => {
  it('reads files inside the roots', () => {
    expect(sb.readFile('src/a.ts').toString()).toBe('hello');
  });
  it('enforces the size cap on the open file', () => {
    expect(code(() => sb.readFile('big.txt'))).toBe('LIMIT_EXCEEDED');
  });
  it('refuses directories, secrets and escapes', () => {
    expect(code(() => sb.readFile('src'))).toBe('PATH_DENIED');
    expect(code(() => sb.readFile('.envrc'))).toBe('PATH_DENIED');
    expect(code(() => sb.readFile('esc/outside/exists.txt'))).toBe('PATH_DENIED');
  });
});

describe('output directory safety', () => {
  it('writes only inside outDir and overwrites deterministically', () => {
    const p = sb.writeOutFile('g.svg', '<svg/>');
    expect(p).toBe(join(base, 'out', 'g.svg'));
    sb.writeOutFile('g.svg', '<svg>2</svg>');
    expect(readFileSync(p, 'utf8')).toBe('<svg>2</svg>');
  });
  it('refuses when outDir itself is a symlink', () => {
    const real = join(base, 'victim');
    mkdirSync(real);
    symlinkSync(real, join(base, 'linkout'));
    const bad = new Sandbox({ readRoots: [root], outDir: join(base, 'linkout') });
    expect(code(() => bad.resolveOutPath('settings.json'))).toBe('PATH_DENIED');
    expect(code(() => bad.writeOutFile('settings.json', '{}'))).toBe('PATH_DENIED');
  });
  it('refuses a hard-linked target and leaves the other file untouched', () => {
    mkdirSync(join(base, 'out'), { recursive: true });
    const shared = join(outside, 'shared.json');
    writeFileSync(shared, 'KEEP');
    linkSync(shared, join(base, 'out', 'hard.json'));
    expect(code(() => sb.writeOutFile('hard.json', 'CLOBBER'))).toBe('PATH_DENIED');
    expect(readFileSync(shared, 'utf8')).toBe('KEEP');
  });
  it('refuses a symlinked target file', () => {
    mkdirSync(join(base, 'out'), { recursive: true });
    const victim = join(outside, 'v.json');
    writeFileSync(victim, 'KEEP');
    symlinkSync(victim, join(base, 'out', 'sym.json'));
    expect(code(() => sb.writeOutFile('sym.json', 'CLOBBER'))).toBe('PATH_DENIED');
    expect(readFileSync(victim, 'utf8')).toBe('KEEP');
  });
});

describe('special files in the output directory', () => {
  it('a FIFO named like an output file is refused quickly instead of hanging the server', () => {
    mkdirSync(join(base, 'out'), { recursive: true });
    const fifo = join(base, 'out', 'pipe.svg');
    expect(spawnSync('mkfifo', [fifo]).status).toBe(0);
    const t0 = Date.now();
    expect(code(() => sb.writeOutFile('pipe.svg', '<svg/>'))).toBe('PATH_DENIED');
    expect(Date.now() - t0).toBeLessThan(2000);
  });
  it('a directory named like an output file is refused', () => {
    mkdirSync(join(base, 'out', 'dir.svg'), { recursive: true });
    expect(code(() => sb.writeOutFile('dir.svg', '<svg/>'))).toBe('PATH_DENIED');
  });
  it('large writes are written completely', () => {
    const big = Buffer.alloc(3_000_000, 7);
    const p = sb.writeOutFile('big.png', big);
    expect(readFileSync(p).length).toBe(3_000_000);
  });
});
