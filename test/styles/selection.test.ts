// Choosing a style: config key `style`, `DIAGRAM_MCP_STYLE` wins, accepted values are exactly styleIds(), and no tool
// gains an input. Contract: docs/knowledge/spec/style-registry.md ("Choosing a style (unchanged surface)").
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.ts';
import { DiagramError } from '../../src/errors.ts';
import { styleIds } from '../../src/render/styles/registry.ts';
import { cp } from '../helpers/styles.ts';

const dir = () => realpathSync(mkdtempSync(join(tmpdir(), 'style-sel-')));
const load = (env: Record<string, string> = {}, file?: Record<string, unknown>, inCwd = false) => {
  const d = dir();
  const base: Record<string, string> = {
    DIAGRAM_MCP_READ_ROOTS: d,
    DIAGRAM_MCP_OUT_DIR: join(d, 'out'),
  };
  let configPath = '';
  if (file) {
    configPath = join(d, inCwd ? 'diagram-mcp.config.json' : 'c.json');
    writeFileSync(configPath, JSON.stringify(file));
    if (!inCwd) base.DIAGRAM_MCP_CONFIG = configPath;
  }
  return { configPath, config: () => loadConfig({ cwd: d, env: { ...base, ...env } }) };
};
const errorText = (fn: () => unknown): { err: DiagramError; text: string } => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DiagramError);
    const err = e as DiagramError;
    return { err, text: JSON.stringify([err.message, err.detail, err.issues]) };
  }
  throw new Error('expected a DiagramError');
};

describe('the accepted values are exactly styleIds()', () => {
  it('styleIds() is ["classic", "line"]', () => {
    expect(styleIds()).toEqual(['classic', 'line']);
  });
  it('every id of styleIds() is accepted from the environment and from the file', () => {
    for (const id of styleIds()) {
      expect(load({ DIAGRAM_MCP_STYLE: id }).config().style).toBe(id);
      expect(load({}, { style: id }).config().style).toBe(id);
    }
  });
  it('default is classic', () => {
    expect(load().config().style).toBe('classic');
  });
});

describe('precedence', () => {
  it('the environment wins over the file', () => {
    expect(load({ DIAGRAM_MCP_STYLE: 'classic' }, { style: 'line' }).config().style).toBe(
      'classic',
    );
    expect(load({ DIAGRAM_MCP_STYLE: 'line' }, { style: 'classic' }).config().style).toBe('line');
  });
  it('an empty environment value means "not set": the file decides, then the default', () => {
    expect(load({ DIAGRAM_MCP_STYLE: '' }, { style: 'line' }).config().style).toBe('line');
    expect(load({ DIAGRAM_MCP_STYLE: '' }).config().style).toBe('classic');
  });
  it('a config file found in the working directory may choose the style', () => {
    expect(load({}, { style: 'line' }, true).config().style).toBe('line');
    expect(load({ DIAGRAM_MCP_STYLE: 'classic' }, { style: 'line' }, true).config().style).toBe(
      'classic',
    );
  });
});

describe('anything else is INVALID_INPUT', () => {
  const BAD = [
    'Classic',
    'LINE',
    'Line',
    ' line',
    'line ',
    'line\n',
    'li ne',
    '__proto__',
    'constructor',
    'toString',
    'hasOwnProperty',
    'board',
    'studio',
    'line-light',
    'line-dark',
    'light',
    'dark',
    'none',
    '0',
    `line${cp(0x200b)}`,
    `${cp(0x202e)}line`,
    'x'.repeat(5000),
  ];
  it.each(BAD)('from the environment: %j names DIAGRAM_MCP_STYLE', (bad) => {
    const { err, text } = errorText(load({ DIAGRAM_MCP_STYLE: bad }).config);
    expect(err.code).toBe('INVALID_INPUT');
    expect(text).toContain('DIAGRAM_MCP_STYLE');
    expect(text.length).toBeLessThan(20_000); // a huge value is not echoed whole
  });
  it.each(BAD)('from the file: %j names the config file, not the environment variable', (bad) => {
    const l = load({}, { style: bad });
    const { err, text } = errorText(l.config);
    expect(err.code).toBe('INVALID_INPUT');
    expect(text).not.toContain('DIAGRAM_MCP_STYLE');
    expect(text.includes(l.configPath) || /config/i.test(err.message)).toBe(true);
    expect(text).toContain('style');
  });
  it('a non-string style in the file is rejected too', () => {
    for (const bad of [1, null, true, ['line'], { id: 'line' }])
      expect(errorText(load({}, { style: bad }).config).err.code).toBe('INVALID_INPUT');
  });
  it('a valid environment value does not rescue an invalid file value (the file is rejected whole)', () => {
    expect(() => load({ DIAGRAM_MCP_STYLE: 'line' }, { style: 'board' }).config()).toThrow(
      DiagramError,
    );
  });
});
