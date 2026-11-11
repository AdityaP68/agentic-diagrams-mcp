/* eslint-disable @typescript-eslint/no-explicit-any */
// `Theme.line` is gone: a theme no longer says which style it belongs to, painters read tokens. What stays: the four
// theme names, the kept exports (THEMES, toneDefs, styledTheme, baseTheme) and what they return, and the mapping
// from a requested variant to a theme under a style. The tokens of the registry describe the same four themes.
// Contract: docs/knowledge/spec/style-registry.md ("StyleSpec", "Rendering is unchanged"); plan section 6, steps 2, 5, 6.
import { describe, expect, it } from 'vitest';
import { getRenderStyle, setRenderStyle, styleJob } from '../../src/render/style.ts';
import { resolveTokens } from '../../src/render/styles/registry.ts';
import {
  THEMES,
  baseTheme,
  styledTheme,
  toneDefs,
  type ThemeName,
} from '../../src/render/theme.ts';

const NAMES: ThemeName[] = ['light', 'dark', 'line-light', 'line-dark'];
const styleOf = (n: ThemeName): 'classic' | 'line' => (n.startsWith('line') ? 'line' : 'classic');
const variantOf = (n: ThemeName): 'light' | 'dark' => (n.endsWith('dark') ? 'dark' : 'light');
const tone = (f: string) => f.replace(/^url\(#tone-(.+)\)$/, 'tone:$1');

describe('Theme.line is removed', () => {
  it('the four themes are still the four names', () => {
    expect(Object.keys(THEMES).sort()).toEqual(['dark', 'light', 'line-dark', 'line-light']);
  });
  it.each(NAMES)('%s has no `line` flag', (name) => {
    expect(Object.hasOwn(THEMES[name], 'line')).toBe(false);
    expect((THEMES[name] as any).line).toBeUndefined();
  });
});

describe('kept exports behave as before', () => {
  it('styledTheme and baseTheme map a variant under a style', () => {
    expect(styledTheme('light', 'line')).toBe('line-light');
    expect(styledTheme('dark', 'line')).toBe('line-dark');
    expect(styledTheme('line-dark', 'line')).toBe('line-dark');
    expect(styledTheme('line-light', 'line')).toBe('line-light');
    expect(styledTheme('light', 'classic')).toBe('light');
    expect(styledTheme('line-dark', 'classic')).toBe('dark');
    expect(styledTheme('line-light', 'classic')).toBe('light');
    for (const n of NAMES) expect(baseTheme(n)).toBe(variantOf(n));
  });
  it('toneDefs: pattern definitions for the line themes when a tone is used, nothing for classic or when none is', () => {
    const body = '<rect fill="url(#tone-dots)"/><rect fill="url(#tone-accent-hatch)"/>';
    for (const n of ['line-light', 'line-dark'] as const) {
      const d = toneDefs(THEMES[n], body);
      expect(d.startsWith('<defs>') && d.endsWith('</defs>'), n).toBe(true);
      expect(d).toContain('id="tone-dots"');
      expect(d).toContain('id="tone-accent-hatch"');
      expect(d).not.toContain('id="tone-cross"');
      expect(toneDefs(THEMES[n], '<rect fill="#ffffff"/>')).toBe('');
    }
    for (const n of ['light', 'dark'] as const) expect(toneDefs(THEMES[n], body), n).toBe('');
  });
  it('toneDefs: the order of the tone keys does not change one byte (one fixed written order)', () => {
    for (const n of ['line-light', 'line-dark'] as const) {
      const t = THEMES[n];
      const names = Object.keys(t.tokens.tones);
      expect(names.length).toBeGreaterThan(2);
      const body = names.map((x) => `<rect fill="url(#tone-${x})"/>`).join('');
      const withOrder = (order: string[]) => ({
        ...t,
        tokens: {
          ...t.tokens,
          tones: Object.fromEntries(order.map((k) => [k, t.tokens.tones[k]!])),
        },
      });
      const base = toneDefs(t, body);
      expect(toneDefs(withOrder([...names].reverse()), body), n).toBe(base);
      expect(toneDefs(withOrder([...names].sort().reverse()), body), n).toBe(base);
      // the written order is the pinned one (the goldens), whatever the key order
      expect([...base.matchAll(/id="tone-([a-z-]+)"/g)].map((m) => m[1])).toEqual([
        'dots',
        'hatch',
        'cross',
        'accent-hatch',
        'accent-dots',
        'dense',
      ]);
    }
  });
  it('the line themes draw their tones in the theme ink and accent', () => {
    const body = '<rect fill="url(#tone-dots)"/><rect fill="url(#tone-accent-dots)"/>';
    expect(toneDefs(THEMES['line-light'], body)).toContain(THEMES['line-light'].text);
    expect(toneDefs(THEMES['line-dark'], body)).toContain(THEMES['line-dark'].accent);
    expect(toneDefs(THEMES['line-light'], body)).not.toBe(toneDefs(THEMES['line-dark'], body));
  });
  it('styleJob maps the theme of a job under the line style and leaves the job alone under classic', () => {
    expect(getRenderStyle()).toBe('classic');
    const job = { kind: 'elk', opts: { theme: 'dark', rankdir: 'TB' } };
    expect(styleJob(job as never)).toBe(job);
    setRenderStyle('line');
    try {
      expect(getRenderStyle()).toBe('line');
      expect((styleJob(job as never) as any).opts.theme).toBe('line-dark');
      const custom = { kind: 'custom', payload: { kind: 'swot', theme: 'light' } };
      expect((styleJob(custom as never) as any).payload.theme).toBe('line-light');
      const png = { kind: 'png', svg: '<svg/>' };
      expect(styleJob(png as never)).toBe(png);
      expect(job.opts.theme).toBe('dark'); // the input is a copy, never changed
    } finally {
      setRenderStyle('classic');
    }
  });
});

describe('the registry describes the same four themes', () => {
  // Assumed mapping of Theme fields to tokens: bg=page, text=ink, mutedText=muted, nodeStroke=outline, edge=edge,
  // clusterFill=zoneFill, clusterStroke=zoneStroke, unresolvedFill/Stroke, accent, kindFills=fills.kind.
  it.each(NAMES)('%s: colours equal the tokens of (%s style, variant)', (name) => {
    const t: any = resolveTokens(styleOf(name), variantOf(name));
    const th = THEMES[name];
    expect(th.bg).toBe(t.colour.page);
    expect(th.text).toBe(t.colour.ink);
    expect(th.mutedText).toBe(t.colour.muted);
    expect(th.nodeStroke).toBe(t.colour.outline);
    expect(th.edge).toBe(t.colour.edge);
    expect(tone(th.clusterFill)).toBe(t.colour.zoneFill);
    expect(th.clusterStroke).toBe(t.colour.zoneStroke);
    expect(tone(th.unresolvedFill)).toBe(t.colour.unresolvedFill);
    expect(th.unresolvedStroke).toBe(t.colour.unresolvedStroke);
    expect(th.accent).toBe(t.colour.accent);
    expect(th.kindFills.map(tone)).toEqual(t.fills.kind);
  });
  it('the line themes are the ones with pill nodes, dotted groups and round corners; the classic ones are not', () => {
    for (const n of NAMES) {
      const t: any = resolveTokens(styleOf(n), variantOf(n));
      const isLine = n.startsWith('line');
      expect(t.shape.node, n).toBe(isLine ? 'pill' : 'rect');
      expect(t.node.fill, n).toBe(isLine ? 'outline' : 'solid');
      expect(t.group.title, n).toBe(isLine ? 'band' : 'inline');
      expect(t.radius.edgeCorner > 0, n).toBe(isLine);
    }
  });
});
