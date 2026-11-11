// Line style (unit): the line style's tokens meet the contrast rules, the style maps themes in one place, the config
// parses, and every custom kind, chart and data structure draws in both line variants within the kit invariants.
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.ts';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { DiagramError } from '../../src/errors.ts';
import { getRenderStyle, setRenderStyle, styleJob } from '../../src/render/style.ts';
import { THEMES, baseTheme, styledTheme, type ThemeName } from '../../src/render/theme.ts';
import { SPECS as M6 } from '../fixtures/m6/specs.ts';
import { SPECS as M11 } from '../fixtures/m11/specs.ts';
import { checkChart } from '../helpers/m11.ts';
import { checkInvariants, renderPng } from '../helpers/m6.ts';

type RGB = [number, number, number];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const lin = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
const lum = ([r, g, b]: RGB) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(rgb(a)), lum(rgb(b))].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const LINE: ThemeName[] = ['line-light', 'line-dark'];

describe.each(LINE)('%s tokens', (name) => {
  const t = THEMES[name];
  it('is black on white or white on black; fills are the page color or a tone (a pattern), never a tint', () => {
    expect(t.tokens.shape.node).toBe('pill');
    expect(t.tokens.shape.group).toBe('dotted');
    expect(t.bg).toBe(name === 'line-dark' ? '#000000' : '#ffffff');
    expect(t.text).toBe(name === 'line-dark' ? '#ffffff' : '#000000');
    expect(t.kindFills[0]).toBe(t.bg);
    expect(t.unresolvedFill).toBe(t.bg);
    for (const f of [...t.kindFills, t.clusterFill])
      expect(f === t.bg || /^url\(#tone-[a-z-]+\)$/.test(f), f).toBe(true);
    expect(new Set(t.kindFills.slice(1)).size).toBeGreaterThanOrEqual(5); // enough distinct tones for the slots
  });
  it('every text and line color is at least 4.5:1 on the page (the owner dislikes pale tints on white)', () => {
    for (const [what, c] of Object.entries({
      text: t.text,
      muted: t.mutedText,
      nodeStroke: t.nodeStroke,
      edge: t.edge,
      clusterStroke: t.clusterStroke,
      unresolved: t.unresolvedStroke,
      accent: t.accent,
    }))
      expect(ratio(c, t.bg), `${what} ${c} on ${t.bg}`).toBeGreaterThanOrEqual(4.5);
  });
});

describe('style mapping', () => {
  it('maps the requested variant to the line themes only under the line style', () => {
    expect(styledTheme('light', 'line')).toBe('line-light');
    expect(styledTheme('dark', 'line')).toBe('line-dark');
    expect(styledTheme('line-dark', 'line')).toBe('line-dark');
    expect(styledTheme('light', 'classic')).toBe('light');
    expect(styledTheme('line-dark', 'classic')).toBe('dark');
    expect(baseTheme('line-light')).toBe('light');
  });
  it('rewrites the theme of graph, fs and custom jobs and leaves png jobs alone', () => {
    setRenderStyle('line');
    try {
      const g = styleJob({ kind: 'elk', opts: { theme: 'dark', rankdir: 'TB' } });
      expect(g.opts.theme).toBe('line-dark');
      const c = styleJob({ kind: 'custom', payload: { kind: 'swot', theme: 'light' } });
      expect((c.payload as { theme: string }).theme).toBe('line-light');
      const png = { kind: 'png', svg: '<svg/>' };
      expect(styleJob(png)).toBe(png);
    } finally {
      setRenderStyle('classic');
    }
    const job = { kind: 'elk', opts: { theme: 'dark' } };
    expect(styleJob(job as never)).toBe(job);
    expect(getRenderStyle()).toBe('classic');
  });
});

describe('config', () => {
  const load = (env: Record<string, string> = {}) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'line-style-')));
    return loadConfig({
      cwd: dir,
      env: { DIAGRAM_MCP_READ_ROOTS: dir, DIAGRAM_MCP_OUT_DIR: join(dir, 'out'), ...env },
    });
  };
  it('defaults to classic; the env variable selects line; junk and an empty value behave', () => {
    expect(load().style).toBe('classic');
    expect(load({ DIAGRAM_MCP_STYLE: 'line' }).style).toBe('line');
    expect(load({ DIAGRAM_MCP_STYLE: '' }).style).toBe('classic');
    expect(() => load({ DIAGRAM_MCP_STYLE: 'neon' })).toThrow(DiagramError);
  });
});

describe('every kit diagram in both line variants', () => {
  const cases: [string, string, unknown][] = [
    ...Object.entries(M6).map(([k, s]): [string, string, unknown] => [k, k, s]),
    ...Object.entries(M11).map(([k, s]): [string, string, unknown] => [
      k,
      k.replace(/-(grouped|stacked)$/, ''),
      s,
    ]),
  ];
  for (const [name, kind, spec] of cases)
    for (const theme of LINE)
      it(`${name} (${theme}): invariants, no classic tint, PNG`, async () => {
        const d = drawDiagram(kind, spec, theme);
        // the kit's own checks; the cross-group text check and unique box ids are only meaningful for charts
        if (name in M11) checkChart(d);
        else checkInvariants(d);
        // none of the classic tinted fills (pale blues, greens, pinks; navy, brown) may appear
        const tints = new Set(
          [
            ...THEMES.light.kindFills,
            ...THEMES.dark.kindFills,
            THEMES.dark.bg,
            THEMES.light.clusterFill,
          ].filter((c) => c !== '#ffffff'),
        );
        const fills = [...d.svg.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]!);
        expect(fills.filter((f) => tints.has(f))).toEqual([]);
        await renderPng(d.svg);
      });
});
