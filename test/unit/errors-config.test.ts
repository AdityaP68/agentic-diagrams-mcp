import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../src/config.ts';
import { DiagramError, pathToString, safeGot, toToolResult } from '../../src/errors.ts';

describe('errors', () => {
  it('formats paths', () => {
    expect(pathToString(['nodes', 3, 'id'])).toBe('nodes[3].id');
    expect(pathToString([])).toBe('(root)');
  });

  it('bounds the value echoed back', () => {
    expect(safeGot('x'.repeat(500))).toMatch(/…\(500 chars\)$/);
    expect(String(safeGot('x'.repeat(500))).length).toBeLessThan(120);
    expect(safeGot([1, 2, 3])).toBe('array(3)');
    expect(safeGot({ a: 1 })).toBe('object');
    expect(safeGot(undefined)).toBe('undefined');
  });

  it('turns DiagramError into a structured result', () => {
    const r = toToolResult(new DiagramError('PATH_DENIED', 'nope', { hint: 'h' }));
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toEqual({
      error: { code: 'PATH_DENIED', message: 'nope', hint: 'h' },
    });
    expect(JSON.parse((r.content[0] as { text: string }).text).error.code).toBe('PATH_DENIED');
  });

  it('hides internals of unknown errors (stack goes to stderr only)', () => {
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const r = toToolResult(new Error('secret /etc/passwd detail'));
    spy.mockRestore();
    expect(JSON.stringify(r)).not.toContain('passwd');
    expect(r.structuredContent).toEqual({
      error: { code: 'INTERNAL', message: 'Internal error; see server stderr.' },
    });
  });
});

describe('config', () => {
  const dir = () => realpathSync(mkdtempSync(join(tmpdir(), 'cfg-')));

  it('defaults: cwd as the only read root, ./diagram-out as output dir', () => {
    const d = dir();
    const c = loadConfig({ cwd: d, env: {} });
    expect(c.readRoots).toEqual([d]);
    expect(c.outDir).toBe(join(d, 'diagram-out'));
    expect(c.limits.maxNodes).toBe(2000);
  });

  it('reads the config file relative to its own directory', () => {
    const d = dir();
    mkdirSync(join(d, 'src'));
    writeFileSync(
      join(d, 'diagram-mcp.config.json'),
      JSON.stringify({ readRoots: ['src'], outDir: 'out', limits: { maxNodes: 100 } }),
    );
    const c = loadConfig({ cwd: d, env: {} });
    expect(c.readRoots).toEqual([join(d, 'src')]);
    expect(c.outDir).toBe(join(d, 'out'));
    expect(c.limits.maxNodes).toBe(100);
    expect(c.limits.timeoutMs).toBe(30000);
  });

  it('env overrides the file', () => {
    const d = dir();
    mkdirSync(join(d, 'a'));
    mkdirSync(join(d, 'b'));
    writeFileSync(
      join(d, 'diagram-mcp.config.json'),
      JSON.stringify({ readRoots: ['a'], outDir: 'fileout' }),
    );
    const c = loadConfig({
      cwd: d,
      env: {
        DIAGRAM_MCP_READ_ROOTS: 'b',
        DIAGRAM_MCP_OUT_DIR: 'envout',
        DIAGRAM_MCP_TIMEOUT_MS: '5000',
      },
    });
    expect(c.readRoots).toEqual([join(d, 'b')]);
    expect(c.outDir).toBe(join(d, 'envout'));
    expect(c.limits.timeoutMs).toBe(5000);
  });

  it('rejects unknown keys, bad JSON, bad roots and bad limits with structured errors', () => {
    const d = dir();
    const cfg = join(d, 'diagram-mcp.config.json');
    writeFileSync(cfg, JSON.stringify({ readRoot: ['x'] }));
    expect(() => loadConfig({ cwd: d, env: {} })).toThrowError(/Invalid config file/);
    writeFileSync(cfg, '{nope');
    expect(() => loadConfig({ cwd: d, env: {} })).toThrowError(/not valid JSON/);
    writeFileSync(cfg, JSON.stringify({ readRoots: ['missing'] }));
    expect(() => loadConfig({ cwd: d, env: {} })).toThrowError(/does not exist/);
    writeFileSync(cfg, JSON.stringify({ readRoots: ['/'] }));
    expect(() => loadConfig({ cwd: d, env: {} })).toThrowError(/filesystem root/);
    writeFileSync(cfg, '{}');
    expect(() => loadConfig({ cwd: d, env: { DIAGRAM_MCP_TIMEOUT_MS: '-1' } })).toThrow();
  });

  it('errors when an explicitly named config file is missing', () => {
    expect(() => loadConfig({ cwd: dir(), env: { DIAGRAM_MCP_CONFIG: 'nope.json' } })).toThrowError(
      /not found/,
    );
  });
});
