// Text on colored fills, the series palette, emphasis strokes, the PNG fonts and the style configuration.
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.ts';
import { PALETTE, onColor, seriesColor } from '../../src/diagrams/chart-common.ts';
import { DiagramError } from '../../src/errors.ts';
import { MONO_FONT_STACK, SYSTEM_FONT_STACK } from '../../src/render/font.ts';
import { engineFingerprint } from '../../src/render/index.ts';
import { pngFontOptions } from '../../src/render/jobs.ts';
import { pal } from '../../src/render/m5/kit.ts';
import { HIGHLIGHT } from '../../src/render/model.ts';
import { setRenderStyle } from '../../src/render/style.ts';
import { THEMES, type ThemeName } from '../../src/render/theme.ts';

const rgb = (hex: string): [number, number, number] =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const lin = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
const lum = (hex: string) => {
  const [r, g, b] = rgb(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
const LINE: ThemeName[] = ['line-light', 'line-dark'];
const hex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

describe('text on a colored fill', () => {
  it('onColor always reaches 4.5:1 (it picks the better of the two text colors)', () => {
    for (let r = 0; r <= 255; r += 17)
      for (let g = 0; g <= 255; g += 17)
        for (let b = 0; b <= 255; b += 17) {
          const bg = hex(r, g, b);
          expect(ratio(onColor(bg), bg), bg).toBeGreaterThanOrEqual(4.5);
        }
  });
  it('the reviewer’s worst cases are fixed (heatmap ramp points and a gray slice)', () => {
    for (const bg of ['#78ac65', '#6baf5c', '#808080'])
      expect(ratio(onColor(bg), bg), bg).toBeGreaterThanOrEqual(4.5);
  });
});

describe.each(LINE)('colors in %s', (theme) => {
  const bg = THEMES[theme].bg;
  it('24 series colors, all different, all at least 4.5:1 on the page', () => {
    expect(PALETTE[theme]).toHaveLength(24);
    expect(new Set(PALETTE[theme]).size).toBe(24);
    for (const c of PALETTE[theme]) expect(ratio(c, bg), c).toBeGreaterThanOrEqual(4.5);
    expect(new Set(Array.from({ length: 24 }, (_, i) => seriesColor(theme, i))).size).toBe(24);
  });
  it('highlight and emphasis strokes are at least 4.5:1 on the page', () => {
    expect(ratio(HIGHLIGHT[theme], bg)).toBeGreaterThanOrEqual(4.5);
    const p = pal(theme);
    for (const c of [p.hlStroke, p.redStroke]) expect(ratio(c, bg), c).toBeGreaterThanOrEqual(4.5);
    expect(ratio(THEMES[theme].accent, bg)).toBeGreaterThanOrEqual(4.5);
  });
  it('text on the heatmap ramp reaches 4.5:1 at every step', () => {
    const [lo, hi] = theme === 'line-light' ? ['#ffffff', '#227702'] : ['#000000', '#83d670'];
    const a = rgb(lo);
    const b = rgb(hi);
    for (let k = 0; k <= 20; k++) {
      const c = hex(
        ...(a.map((v, i) => Math.round(v + (b[i]! - v) * (k / 20))) as [number, number, number]),
      );
      expect(ratio(onColor(c), c), c).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('fonts and identity', () => {
  it('the mono face is given to resvg only for drawings that use it (classic PNG bytes cannot change)', () => {
    expect(pngFontOptions(`<svg font-family="${SYSTEM_FONT_STACK}"/>`).fontBuffers).toHaveLength(1);
    const mono = pngFontOptions(`<svg><text font-family="${MONO_FONT_STACK}"/></svg>`);
    expect(mono.fontBuffers).toHaveLength(2);
    expect(mono.monospaceFamily).toBe('DejaVu Sans Mono');
    expect(pngFontOptions('<svg/>').monospaceFamily).toBe('DejaVu Sans');
  });
  it('the line fingerprint carries the mono face; the classic one does not change', () => {
    const classic = engineFingerprint();
    setRenderStyle('line');
    try {
      expect(engineFingerprint()).toMatch(/^[0-9a-f]{64}-line-[0-9a-f]{12}$/);
    } finally {
      setRenderStyle('classic');
    }
    expect(engineFingerprint()).toBe(classic);
    expect(classic).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('style configuration', () => {
  const dir = () => realpathSync(mkdtempSync(join(tmpdir(), 'line-style-config-')));
  const load = (env: Record<string, string> = {}, file?: unknown) => {
    const d = dir();
    const base: Record<string, string> = {
      DIAGRAM_MCP_READ_ROOTS: d,
      DIAGRAM_MCP_OUT_DIR: join(d, 'out'),
    };
    if (file !== undefined) {
      writeFileSync(join(d, 'c.json'), JSON.stringify(file));
      base.DIAGRAM_MCP_CONFIG = join(d, 'c.json');
    }
    return loadConfig({ cwd: d, env: { ...base, ...env } });
  };
  it('comes from the config file, the environment wins, and only exact values are accepted', () => {
    expect(load({}, { style: 'line' }).style).toBe('line');
    expect(load({ DIAGRAM_MCP_STYLE: 'classic' }, { style: 'line' }).style).toBe('classic');
    for (const bad of ['LINE', ' line', 'line ', 'Classic', 'lines'])
      expect(() => load({ DIAGRAM_MCP_STYLE: bad }), bad).toThrow(DiagramError);
    expect(() => load({}, { style: 'neon' })).toThrow(DiagramError);
  });
  it('a config file found in the working directory may choose the style (it only changes how things look)', () => {
    const d = dir();
    writeFileSync(join(d, 'diagram-mcp.config.json'), JSON.stringify({ style: 'line' }));
    const c = loadConfig({ cwd: d, env: {} });
    expect(c.style).toBe('line');
  });
});
