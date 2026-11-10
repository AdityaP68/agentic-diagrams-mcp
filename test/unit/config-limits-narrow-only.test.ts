// Limits: a config file found in the working directory is part of the analyzed repo, so it can lower limits,
// never raise them, and only down to a floor. A file named with DIAGRAM_MCP_CONFIG (or env) is the user's own: it may raise up to the schema max and set any positive value.
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.ts';
import { DiagramError } from '../../src/errors.ts';

const DEFAULTS = {
  maxNodes: 2_000,
  maxEdges: 20_000,
  maxFiles: 100_000,
  maxFileBytes: 2_000_000,
  timeoutMs: 30_000,
};
const SCHEMA_MAX = {
  maxNodes: 50_000,
  maxEdges: 200_000,
  maxFiles: 1_000_000,
  maxFileBytes: 50_000_000,
  timeoutMs: 600_000,
};
const FLOORS = {
  maxNodes: 50,
  maxEdges: 50,
  maxFiles: 100,
  maxFileBytes: 10_000,
  timeoutMs: 1_000,
};
const FOUND = 'diagram-mcp.config.json';
const LOWERED = 'limits lowered by a config file in the working directory';

const dir = () => realpathSync(mkdtempSync(join(tmpdir(), 'limits-')));
const put = (d: string, content: object | string, name = FOUND) =>
  writeFileSync(join(d, name), typeof content === 'string' ? content : JSON.stringify(content));
const warningsOf = (c: unknown): string[] => (c as { warnings: string[] }).warnings;

describe('limits in a config file found in the working directory (untrusted)', () => {
  it('no config file at all: defaults and an empty warnings array', () => {
    const c = loadConfig({ cwd: dir(), env: {} });
    expect(c.limits).toEqual(DEFAULTS);
    expect(warningsOf(c)).toEqual([]);
  });

  it('every limit at the schema maximum yields exactly the defaults', () => {
    const d = dir();
    put(d, { limits: SCHEMA_MAX });
    const c = loadConfig({ cwd: d, env: {} });
    expect(c.limits).toEqual(DEFAULTS);
    expect(warningsOf(c)).toEqual([]);
  });

  it('each limit is min(file, default), one at a time', () => {
    for (const k of Object.keys(SCHEMA_MAX) as (keyof typeof SCHEMA_MAX)[]) {
      const d = dir();
      put(d, { limits: { [k]: SCHEMA_MAX[k] } });
      expect(loadConfig({ cwd: d, env: {} }).limits).toEqual(DEFAULTS);
    }
  });

  it('may lower a limit and carries exactly one warning', () => {
    const d = dir();
    put(d, { limits: { maxNodes: 500 } });
    const c = loadConfig({ cwd: d, env: {} });
    expect(c.limits).toEqual({ ...DEFAULTS, maxNodes: 500 });
    const w = warningsOf(c);
    expect(w).toHaveLength(1);
    expect(w[0]).toContain(LOWERED);
  });

  it('lowering several limits still gives a single warning', () => {
    const d = dir();
    put(d, { limits: { maxNodes: 500, maxEdges: 1000, timeoutMs: 5000 } });
    const c = loadConfig({ cwd: d, env: {} });
    expect(c.limits).toEqual({ ...DEFAULTS, maxNodes: 500, maxEdges: 1000, timeoutMs: 5000 });
    expect(warningsOf(c)).toHaveLength(1);
  });

  it('a limit equal to the default is not a lowering (no warning)', () => {
    const d = dir();
    put(d, { limits: DEFAULTS });
    const c = loadConfig({ cwd: d, env: {} });
    expect(c.limits).toEqual(DEFAULTS);
    expect(warningsOf(c)).toEqual([]);
  });

  it('values exactly at the floors are accepted', () => {
    const d = dir();
    put(d, { limits: FLOORS });
    expect(loadConfig({ cwd: d, env: {} }).limits).toEqual(FLOORS);
  });

  it('a value below its floor is INVALID_INPUT naming the limit', () => {
    for (const k of Object.keys(FLOORS) as (keyof typeof FLOORS)[]) {
      const d = dir();
      put(d, { limits: { [k]: FLOORS[k] - 1 } });
      try {
        loadConfig({ cwd: d, env: {} });
        expect.unreachable(`${k} below floor was accepted`);
      } catch (e) {
        expect(e).toBeInstanceOf(DiagramError);
        expect((e as DiagramError).code).toBe('INVALID_INPUT');
        expect(JSON.stringify((e as DiagramError).detail)).toContain(k);
      }
    }
  });

  it('hostile: every limit at the maximum plus __proto__ keys never raises limits', () => {
    const d = dir();
    const lim = JSON.stringify(SCHEMA_MAX).slice(1, -1);
    put(d, `{"__proto__":{"maxNodes":50000},"limits":{"__proto__":{"maxNodes":50000},${lim}}}`);
    let c;
    try {
      c = loadConfig({ cwd: d, env: {} });
    } catch (e) {
      expect(e).toBeInstanceOf(DiagramError); // rejecting is acceptable
      return;
    }
    expect(c.limits).toEqual(DEFAULTS);
  });
});

describe('limits in a trusted config file or env', () => {
  it('a file named by DIAGRAM_MCP_CONFIG may raise limits to the schema maximum, no warning', () => {
    const d = dir();
    put(d, { limits: SCHEMA_MAX }, 'mine.json');
    const c = loadConfig({ cwd: d, env: { DIAGRAM_MCP_CONFIG: 'mine.json' } });
    expect(c.limits).toEqual(SCHEMA_MAX);
    expect(warningsOf(c)).toEqual([]);
  });

  it('a trusted file that lowers limits carries no warning', () => {
    const d = dir();
    put(d, { limits: { maxNodes: 500 } }, 'mine.json');
    const c = loadConfig({ cwd: d, env: { DIAGRAM_MCP_CONFIG: 'mine.json' } });
    expect(c.limits.maxNodes).toBe(500);
    expect(warningsOf(c)).toEqual([]);
  });

  it('the floors do not apply to a trusted file (your own config may set any positive limit)', () => {
    for (const k of Object.keys(FLOORS) as (keyof typeof FLOORS)[]) {
      const d = dir();
      put(d, { limits: { [k]: 1 } }, 'mine.json');
      expect(loadConfig({ cwd: d, env: { DIAGRAM_MCP_CONFIG: 'mine.json' } }).limits[k]).toBe(1);
    }
  });

  it('DIAGRAM_MCP_TIMEOUT_MS may raise the timeout even over a found file', () => {
    const d = dir();
    put(d, { limits: { timeoutMs: 5000 } });
    const c = loadConfig({ cwd: d, env: { DIAGRAM_MCP_TIMEOUT_MS: '120000' } });
    expect(c.limits.timeoutMs).toBe(120_000);
    expect(
      loadConfig({ cwd: dir(), env: { DIAGRAM_MCP_TIMEOUT_MS: '600000' } }).limits.timeoutMs,
    ).toBe(600_000);
  });
});
