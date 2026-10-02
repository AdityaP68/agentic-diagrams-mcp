import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { Sandbox, assertWithin, deadline, isSecretPath, withTimeout } from '../../src/sandbox.ts';

let base: string;
let root: string;
let outside: string;
let sb: Sandbox;

beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'sbx-')));
  root = join(base, 'root');
  outside = join(base, 'outside');
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(outside);
  writeFileSync(join(root, 'src', 'a.ts'), 'x');
  writeFileSync(join(root, '.env'), 'SECRET=1');
  writeFileSync(join(root, 'server.pem'), 'k');
  writeFileSync(join(outside, 'secret.txt'), 'top');
  symlinkSync(outside, join(root, 'link-dir'));
  symlinkSync(join(outside, 'secret.txt'), join(root, 'link-file'));
  symlinkSync(join(root, 'src', 'a.ts'), join(root, 'good-link'));
  symlinkSync(join(root, '.env'), join(root, 'env-link'));
  symlinkSync(join(root, 'loop-b'), join(root, 'loop-a'));
  symlinkSync(join(root, 'loop-a'), join(root, 'loop-b'));
  sb = new Sandbox({ readRoots: [root], outDir: join(base, 'out') });
});

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof DiagramError ? e.code : `other:${String(e)}`;
  }
  return 'ok';
};

describe('Sandbox.resolveReadPath', () => {
  it('allows files inside the root (relative and absolute) and resolves to the real path', () => {
    expect(sb.resolveReadPath('src/a.ts')).toBe(join(root, 'src', 'a.ts'));
    expect(sb.resolveReadPath(join(root, 'src', 'a.ts'))).toBe(join(root, 'src', 'a.ts'));
    expect(sb.resolveReadPath('good-link')).toBe(join(root, 'src', 'a.ts'));
    expect(sb.resolveReadPath('src')).toBe(join(root, 'src'));
  });

  const traversal = [
    '../outside/secret.txt',
    'src/../../outside/secret.txt',
    '..',
    '../',
    'src/..',
    `${'../'.repeat(20)}etc/passwd`,
    '/etc/passwd',
    '@OUTSIDE@/secret.txt',
    '/',
    '%2e%2e/outside/secret.txt',
    '%2E%2E%2foutside/secret.txt',
    '..%2foutside',
    'src%5c..%5c..%5coutside',
    '..\\outside\\secret.txt',
    '．．/outside/secret.txt',
    '․․/outside',
    'src∕..∕..∕outside',
    'src/a.ts\0.png',
    'src/a.ts\n',
    '',
  ];
  for (const p of traversal) {
    it(`denies traversal/encoding: ${JSON.stringify(p)}`, () => {
      expect(code(() => sb.resolveReadPath(p.replace('@OUTSIDE@', outside)))).toBe('PATH_DENIED');
    });
  }

  it('never expands ~ to the home directory (it is just a missing file name)', () => {
    expect(code(() => sb.resolveReadPath('~'))).toBe('NOT_FOUND');
    expect(code(() => sb.resolveReadPath('~/.ssh/id_rsa'))).toBe('PATH_DENIED');
  });

  it('denies non-strings and overlong paths', () => {
    for (const v of [undefined, null, 5, {}, ['a']])
      expect(code(() => sb.resolveReadPath(v))).toBe('PATH_DENIED');
    expect(code(() => sb.resolveReadPath('a'.repeat(5000)))).toBe('PATH_DENIED');
  });

  it('denies symlinks that escape the root (dir, file, nested)', () => {
    expect(code(() => sb.resolveReadPath('link-dir'))).toBe('PATH_DENIED');
    expect(code(() => sb.resolveReadPath('link-dir/secret.txt'))).toBe('PATH_DENIED');
    expect(code(() => sb.resolveReadPath('link-file'))).toBe('PATH_DENIED');
  });

  it('denies symlink loops without hanging', () => {
    expect(code(() => sb.resolveReadPath('loop-a'))).toBe('PATH_DENIED');
  });

  it('denies secret files, including through a symlink', () => {
    for (const p of ['.env', 'server.pem', 'env-link'])
      expect(code(() => sb.resolveReadPath(p))).toBe('PATH_DENIED');
  });

  it('does not reveal whether paths outside the roots exist', () => {
    expect(code(() => sb.resolveReadPath('/definitely/not/here'))).toBe('PATH_DENIED');
    expect(code(() => sb.resolveReadPath(join(outside, 'nope')))).toBe('PATH_DENIED');
  });

  it('reports NOT_FOUND for missing paths inside the root', () => {
    expect(code(() => sb.resolveReadPath('src/missing.ts'))).toBe('NOT_FOUND');
  });

  it('handles hostile but legal filenames inside the root', () => {
    for (const name of [
      "it's.ts",
      'a"b.ts',
      'sp ace.ts',
      'ünï.ts',
      `${'x'.repeat(200)}.ts`,
      '$(rm -rf x).ts',
      'a;b.ts',
    ]) {
      writeFileSync(join(root, name), '');
      expect(sb.resolveReadPath(name)).toBe(join(root, name));
    }
  });

  it('denies a root prefix trick (sibling dir sharing a prefix)', () => {
    mkdirSync(join(base, 'root-evil'), { recursive: true });
    writeFileSync(join(base, 'root-evil', 'f'), '');
    expect(code(() => sb.resolveReadPath(join(base, 'root-evil', 'f')))).toBe('PATH_DENIED');
  });
});

describe('isSecretPath', () => {
  it.each([
    '.env',
    '.env.local',
    'a/.env.production',
    'k.PEM',
    'id_rsa',
    'id_ed25519.pub',
    '.npmrc',
    '.ssh/config',
    'x/.aws/credentials',
    'secrets.json',
  ])('flags %s', (p) => expect(isSecretPath(p)).toBe(true));
  it.each(['src/env.ts', 'environment.md', 'pem.ts', 'keyboard.ts'])('does not flag %s', (p) =>
    expect(isSecretPath(p)).toBe(false),
  );
});

describe('Sandbox.resolveOutPath', () => {
  it('accepts plain filenames with allowed extensions', () => {
    expect(sb.resolveOutPath('graph-1a2b.svg')).toBe(join(base, 'out', 'graph-1a2b.svg'));
    expect(sb.resolveOutPath('x.dot')).toBe(join(base, 'out', 'x.dot'));
  });
  it.each([
    '../x.svg',
    'a/b.svg',
    '/abs.svg',
    '..svg',
    'a..b.svg',
    '.hidden.svg',
    'x.exe',
    'x',
    'x.svg\0',
    'sp ace.svg',
    'x\n.svg',
    `${'a'.repeat(201)}.svg`,
    '',
  ])('denies %j', (n) => expect(code(() => sb.resolveOutPath(n))).toBe('PATH_DENIED'));
  it('denies non-strings', () => {
    expect(code(() => sb.resolveOutPath(undefined))).toBe('PATH_DENIED');
  });
  it('denies an output target that is a symlink', () => {
    mkdirSync(join(base, 'out'), { recursive: true });
    symlinkSync(join(outside, 'secret.txt'), join(base, 'out', 'evil.svg'));
    expect(code(() => sb.resolveOutPath('evil.svg'))).toBe('PATH_DENIED');
  });
});

describe('limits and timeouts', () => {
  it('assertWithin throws LIMIT_EXCEEDED with expected/got', () => {
    expect(() => assertWithin('nodes', 5, 5)).not.toThrow();
    try {
      assertWithin('nodes', 6, 5);
      expect.unreachable();
    } catch (e) {
      expect((e as DiagramError).code).toBe('LIMIT_EXCEEDED');
      expect((e as DiagramError).detail).toMatchObject({ expected: '<= 5', got: 6 });
    }
  });
  it('withTimeout rejects slow work and passes fast work', async () => {
    await expect(
      withTimeout(new Promise((r) => setTimeout(r, 200)), 20, 'slow'),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
    await expect(withTimeout(Promise.resolve(7), 50, 'fast')).resolves.toBe(7);
  });
  it('deadline() throws once the budget is spent', async () => {
    const check = deadline(10, 'loop');
    check();
    await new Promise((r) => setTimeout(r, 30));
    expect(() => check()).toThrowError(/exceeded/);
  });
});
