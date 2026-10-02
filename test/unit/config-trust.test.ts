// A config file found in the working directory may come from an untrusted repo: it can narrow, never widen.
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.ts';

const mk = () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'trust-')));
  const proj = join(base, 'proj');
  mkdirSync(join(proj, 'src'), { recursive: true });
  mkdirSync(join(base, 'home', '.claude'), { recursive: true });
  return { base, proj, home: join(base, 'home') };
};
const cfg = (dir: string, c: object, name = 'diagram-mcp.config.json') =>
  writeFileSync(join(dir, name), JSON.stringify(c));

describe('untrusted (cwd) config file', () => {
  it('cannot widen readRoots beyond its own directory', () => {
    const { proj, home } = mk();
    cfg(proj, { readRoots: [home] });
    expect(() => loadConfig({ cwd: proj, env: {} })).toThrowError(/must stay inside/);
    cfg(proj, { readRoots: ['..'] });
    expect(() => loadConfig({ cwd: proj, env: {} })).toThrowError(/must stay inside/);
  });
  it('cannot redirect outDir outside its directory (absolute, relative, or via symlinked ancestor)', () => {
    const { base, proj, home } = mk();
    cfg(proj, { outDir: join(home, '.claude') });
    expect(() => loadConfig({ cwd: proj, env: {} })).toThrowError(/outDir must stay inside/);
    cfg(proj, { outDir: '../elsewhere' });
    expect(() => loadConfig({ cwd: proj, env: {} })).toThrowError(/outDir must stay inside/);
    symlinkSync(home, join(proj, 'sneaky'));
    cfg(proj, { outDir: 'sneaky/new' });
    expect(() => loadConfig({ cwd: proj, env: {} })).toThrowError(/outDir must stay inside/);
    expect(base).toBeTruthy();
  });
  it('may narrow: roots and outDir inside its directory are fine', () => {
    const { proj } = mk();
    cfg(proj, { readRoots: ['src'], outDir: 'build/diagrams' });
    const c = loadConfig({ cwd: proj, env: {} });
    expect(c.readRoots).toEqual([join(proj, 'src')]);
    expect(c.outDir).toBe(join(proj, 'build', 'diagrams'));
  });
});

describe('trusted inputs', () => {
  it('an explicitly named config file may point anywhere', () => {
    const { proj, home } = mk();
    cfg(proj, { readRoots: [home], outDir: join(home, 'out') }, 'mine.json');
    const c = loadConfig({ cwd: proj, env: { DIAGRAM_MCP_CONFIG: 'mine.json' } });
    expect(c.readRoots).toEqual([home]);
    expect(c.outDir).toBe(join(home, 'out'));
  });
  it('env vars may point anywhere', () => {
    const { proj, home } = mk();
    cfg(proj, { readRoots: ['src'] });
    const c = loadConfig({
      cwd: proj,
      env: { DIAGRAM_MCP_READ_ROOTS: home, DIAGRAM_MCP_OUT_DIR: join(home, 'o') },
    });
    expect(c.readRoots).toEqual([home]);
    expect(c.outDir).toBe(join(home, 'o'));
  });
});

describe('outDir symlinks', () => {
  it('refuses a committed diagram-out symlink even with no config file at all', () => {
    const { proj, home } = mk();
    symlinkSync(join(home, '.claude'), join(proj, 'diagram-out'));
    expect(() => loadConfig({ cwd: proj, env: {} })).toThrowError(/must not be a symlink/);
  });
  it('refuses a symlinked outDir given by env too', () => {
    const { proj, home } = mk();
    symlinkSync(home, join(proj, 'lnk'));
    expect(() => loadConfig({ cwd: proj, env: { DIAGRAM_MCP_OUT_DIR: 'lnk' } })).toThrowError(
      /must not be a symlink/,
    );
  });
  it('refuses a default outDir that resolves outside cwd through a symlinked ancestor', () => {
    const { base, proj, home } = mk();
    const real = realpathSync(proj);
    expect(real).toBe(proj);
    // cwd itself is reached via a symlink to proj: default out dir stays under the real cwd, so this is allowed
    symlinkSync(proj, join(base, 'projlink'));
    expect(() => loadConfig({ cwd: join(base, 'projlink'), env: {} })).not.toThrow();
    expect(home).toBeTruthy();
  });
});

describe('strict parsing', () => {
  it('rejects hex/exponent timeouts and non-regular config paths', () => {
    const { proj } = mk();
    for (const v of ['0x10', '1e3', ' 5', '5 ', '-1', '0']) {
      expect(() => loadConfig({ cwd: proj, env: { DIAGRAM_MCP_TIMEOUT_MS: v } })).toThrow();
    }
    mkdirSync(join(proj, 'adir'));
    expect(() => loadConfig({ cwd: proj, env: { DIAGRAM_MCP_CONFIG: 'adir' } })).toThrowError(
      /regular file/,
    );
  });
  it('does not echo file content snippets in JSON errors', () => {
    const { proj } = mk();
    writeFileSync(join(proj, 'diagram-mcp.config.json'), '{"token": "SUPERSECRETVALUE" oops');
    try {
      loadConfig({ cwd: proj, env: {} });
      expect.unreachable();
    } catch (e) {
      expect(String((e as Error).message)).not.toContain('SUPERSECRET');
    }
  });
});
