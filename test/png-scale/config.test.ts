// PNG scale setting (contract: docs/knowledge/spec/png-scale.md section 1): config key `pngScale` (1 or 2), env
// `DIAGRAM_MCP_PNG_SCALE` (exactly `1` or `2`, empty = unset, env wins), default 1, and a config file found in the
// working directory cannot raise the scale to 2 (fixed warning). Black box through loadConfig.
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.ts';
import { DiagramError } from '../../src/errors.ts';
import { SCALE_WARNING, scaleOf, warningsOf } from '../helpers/png-scale.ts';

const ENV = 'DIAGRAM_MCP_PNG_SCALE';
const dir = () => realpathSync(mkdtempSync(join(tmpdir(), 'png-scale-cfg-')));

/** loadConfig in a fresh directory; `file` is written as a named config (DIAGRAM_MCP_CONFIG) or found in cwd. */
function load(env: Record<string, string> = {}, file?: unknown, where: 'named' | 'cwd' = 'named') {
  const d = dir();
  const base: Record<string, string> = {};
  if (file !== undefined) {
    const name = where === 'cwd' ? 'diagram-mcp.config.json' : 'mine.json';
    writeFileSync(join(d, name), typeof file === 'string' ? file : JSON.stringify(file));
    if (where === 'named') base.DIAGRAM_MCP_CONFIG = join(d, name);
  }
  return () => loadConfig({ cwd: d, env: { ...base, ...env } });
}
function refusal(fn: () => unknown): { err: DiagramError; text: string } {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DiagramError);
    const err = e as DiagramError;
    return { err, text: JSON.stringify([err.message, err.detail, err.issues]) };
  }
  throw new Error('expected a DiagramError');
}

describe('default and accepted values', () => {
  it('no file, no env: pngScale is 1 and there is no scale warning', () => {
    const c = load()();
    expect(scaleOf(c)).toBe(1);
    expect(warningsOf(c)).not.toContain(SCALE_WARNING);
  });
  it('a named config file may set 1 or 2', () => {
    expect(scaleOf(load({}, { pngScale: 1 })())).toBe(1);
    const c = load({}, { pngScale: 2 })();
    expect(scaleOf(c)).toBe(2);
    expect(warningsOf(c)).not.toContain(SCALE_WARNING);
  });
  it('the environment may set 1 or 2', () => {
    expect(scaleOf(load({ [ENV]: '1' })())).toBe(1);
    expect(scaleOf(load({ [ENV]: '2' })())).toBe(2);
  });
  it('the returned value is the number, not the string', () => {
    expect(typeof scaleOf(load({ [ENV]: '2' })())).toBe('number');
  });
});

describe('precedence', () => {
  it('the environment wins over a named file, both ways', () => {
    expect(scaleOf(load({ [ENV]: '1' }, { pngScale: 2 })())).toBe(1);
    expect(scaleOf(load({ [ENV]: '2' }, { pngScale: 1 })())).toBe(2);
  });
  it('an empty environment value is unset: the file decides, else the default', () => {
    expect(scaleOf(load({ [ENV]: '' }, { pngScale: 2 })())).toBe(2);
    expect(scaleOf(load({ [ENV]: '' })())).toBe(1);
  });
});

describe('a config file found in the working directory', () => {
  it('may set 1 (no warning)', () => {
    const c = load({}, { pngScale: 1 }, 'cwd')();
    expect(scaleOf(c)).toBe(1);
    expect(warningsOf(c)).toEqual([]);
  });
  it('its 2 is ignored with exactly the fixed warning', () => {
    const c = load({}, { pngScale: 2 }, 'cwd')();
    expect(scaleOf(c)).toBe(1);
    expect(warningsOf(c)).toEqual([SCALE_WARNING]);
  });
  it('the warning appears once, next to other working-directory warnings', () => {
    const c = load({}, { pngScale: 2, limits: { maxNodes: 500 } }, 'cwd')();
    expect(scaleOf(c)).toBe(1);
    expect(warningsOf(c).filter((w) => w === SCALE_WARNING)).toHaveLength(1);
  });
  it('an empty env value does not rescue it (empty = unset)', () => {
    const c = load({ [ENV]: '' }, { pngScale: 2 }, 'cwd')();
    expect(scaleOf(c)).toBe(1);
    expect(warningsOf(c)).toEqual([SCALE_WARNING]);
  });
  it('no warning when the env var is set: the env wins', () => {
    for (const v of ['1', '2']) {
      const c = load({ [ENV]: v }, { pngScale: 2 }, 'cwd')();
      expect(scaleOf(c)).toBe(Number(v));
      expect(warningsOf(c)).not.toContain(SCALE_WARNING);
    }
  });
  it('the same file named with DIAGRAM_MCP_CONFIG may set 2', () => {
    const c = load({}, { pngScale: 2 }, 'named')();
    expect(scaleOf(c)).toBe(2);
    expect(warningsOf(c)).toEqual([]);
  });
});

describe('invalid values are INVALID_INPUT', () => {
  const FILE_BAD: unknown[] = [0, 3, 1.5, '2', '1', null, -1, 2.0000001, true, [2], { v: 2 }, 4];
  for (const where of ['named', 'cwd'] as const)
    it.each(FILE_BAD.map((v) => [JSON.stringify(v), v]))(
      `in a ${where} file: pngScale %s at path pngScale`,
      (_n, bad) => {
        const { err, text } = refusal(load({}, { pngScale: bad }, where));
        expect(err.code).toBe('INVALID_INPUT');
        expect(err.detail.path).toBe('pngScale');
        expect(text).not.toContain(ENV);
      },
    );

  const ENV_BAD = [
    '3',
    '1.5',
    '02',
    ' 2',
    '2 ',
    'two',
    '0',
    '2\n',
    '+2',
    '1e0',
    '2.0',
    '12',
    '-1',
    'x'.repeat(5000),
  ];
  it.each(ENV_BAD.map((v) => [JSON.stringify(v.slice(0, 12)), v]))(
    'env %s names DIAGRAM_MCP_PNG_SCALE',
    (_n, bad) => {
      const { err, text } = refusal(load({ [ENV]: bad }));
      expect(err.code).toBe('INVALID_INPUT');
      expect(text).toContain(ENV);
      expect(text.length).toBeLessThan(20_000);
    },
  );
  it('a bad env value is refused even when the file sets a valid one', () => {
    expect(refusal(load({ [ENV]: '3' }, { pngScale: 2 })).err.code).toBe('INVALID_INPUT');
  });
  it('a bad file value is refused even when the env sets a valid one', () => {
    expect(refusal(load({ [ENV]: '2' }, { pngScale: 3 })).err.code).toBe('INVALID_INPUT');
  });
});
