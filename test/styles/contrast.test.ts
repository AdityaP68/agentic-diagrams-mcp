// The contrast gate: WCAG ratios, the four rules of checkStyle (text, line, cvd, size), the fixtures the spec names,
// and the GRANDFATHERED list. Contract: docs/knowledge/spec/style-registry.md ("Contrast gate").
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  GRANDFATHERED,
  checkGrandfathered,
  checkStyle,
  contrastRatio,
  entryOf,
} from '../../src/render/styles/contrast.ts';
import { getStyle, styleIds } from '../../src/render/styles/registry.ts';
import { StyleSpecSchema } from '../../src/render/styles/spec.ts';
import {
  probeSpec,
  ratio,
  reverseKeys,
  textPairs,
  VARIANTS,
  type Json,
} from '../helpers/styles.ts';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
const find = (fs: Json[], q: Partial<Record<'variant' | 'rule' | 'fg' | 'bg', string>>) =>
  fs.filter((f) => Object.entries(q).every(([k, v]) => f[k] === v));
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

describe('the fixtures themselves (independent arithmetic)', () => {
  it('the probe style is a valid StyleSpec and passes the text rule read in its strictest form', () => {
    const r = StyleSpecSchema.safeParse(probeSpec());
    expect(r.success, JSON.stringify(r.error?.issues?.slice(0, 3))).toBe(true);
    const s = probeSpec();
    for (const v of VARIANTS)
      for (const [fn, fc_, bn, bc] of textPairs(s.variants[v]))
        expect(ratio(fc_, bc), `${v} ${fn} on ${bn}`).toBeGreaterThanOrEqual(4.5);
  });
  it('the named pairs have the ratios the spec gives', () => {
    expect(ratio('#9a9084', '#f5f0e8')).toBeCloseTo(2.76, 1);
    expect(ratio('#ffffff', '#d9480f')).toBeCloseTo(4.3, 1);
    expect(ratio('#e03131', '#a5d8ff')).toBeCloseTo(2.98, 1);
    expect(ratio('#1e1e1e', '#a5d8ff')).toBeCloseTo(11.0, 0);
  });
});

describe('contrastRatio (WCAG 2.x)', () => {
  it('21 for black on white, 1 for equal colours, symmetric', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 9);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 9);
    for (const c of ['#000000', '#ffffff', '#808080', '#d9480f', '#a5d8ff'])
      expect(contrastRatio(c, c)).toBe(1);
  });
  it('reproduces the published and the named ratios', () => {
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
    expect(contrastRatio('#9a9084', '#f5f0e8')).toBeCloseTo(2.76, 1);
    expect(contrastRatio('#ffffff', '#d9480f')).toBeCloseTo(4.3, 1);
    expect(contrastRatio('#e03131', '#a5d8ff')).toBeCloseTo(2.98, 1);
    expect(contrastRatio('#1e1e1e', '#a5d8ff')).toBeCloseTo(11.0, 0);
  });
  it('equals (L1 + 0.05) / (L2 + 0.05) for any two colours, symmetric and at least 1 (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 0xffffff }),
        fc.integer({ min: 0, max: 0xffffff }),
        (a, b) => {
          const x = contrastRatio(hex(a), hex(b));
          expect(x).toBeCloseTo(ratio(hex(a), hex(b)), 9);
          expect(contrastRatio(hex(b), hex(a))).toBe(x);
          expect(x).toBeGreaterThanOrEqual(1);
          expect(x).toBeLessThanOrEqual(21 + 1e-9);
        },
      ),
    );
  });
});

describe('checkStyle: the probe passes and the fixtures fail with their pair', () => {
  it('a complete style that meets every rule gives no failure', () => {
    expect(checkStyle(probeSpec())).toEqual([]);
  });
  it('items have the documented shape and echo the style id', () => {
    const f = checkStyle(probeSpec((s) => (s.variants.light.colour.muted = '#9a9084')));
    expect(f.length).toBeGreaterThan(0);
    for (const item of f as Json[]) {
      expect(item.style).toBe('probe');
      expect(VARIANTS).toContain(item.variant);
      expect(['text', 'line', 'cvd', 'size']).toContain(item.rule);
      expect(typeof item.fg).toBe('string');
      expect(typeof item.value).toBe('number');
      expect(typeof item.need).toBe('number');
      expect(item.value).toBeLessThan(item.need);
    }
    const text = f.find((x: Json) => x.rule === 'text') as Json;
    expect(Object.keys(text).sort()).toEqual([
      'bg',
      'fg',
      'need',
      'rule',
      'style',
      'value',
      'variant',
    ]);
  });

  it('text #9a9084 on fill #f5f0e8 fails with 2.76 (4.5 needed), named by token', () => {
    const f = checkStyle(
      probeSpec((s) => {
        s.variants.light.colour.muted = '#9a9084';
        s.variants.light.fills.kind[1] = '#f5f0e8';
      }),
    ) as Json[];
    const on = find(f, { bg: 'fills.kind.1' });
    expect(on).toHaveLength(1);
    expect(on[0]).toMatchObject({
      style: 'probe',
      variant: 'light',
      rule: 'text',
      fg: 'colour.muted',
      bg: 'fills.kind.1',
      need: 4.5,
    });
    expect(on[0].value).toBeCloseTo(2.76, 1);
    expect(f.every((x) => x.variant === 'light')).toBe(true);
  });
  it('onAccent #ffffff on accent #d9480f fails with 4.30 (4.5 needed); nothing else fails', () => {
    const f = checkStyle(probeSpec((s) => (s.variants.light.colour.accent = '#d9480f'))) as Json[];
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({
      variant: 'light',
      rule: 'text',
      fg: 'colour.onAccent',
      bg: 'colour.accent',
      need: 4.5,
    });
    expect(f[0].value).toBeCloseTo(4.3, 1);
  });
  it('text #e03131 on fill #a5d8ff fails with 2.98 (4.5 needed)', () => {
    const f = checkStyle(probeSpec((s) => (s.variants.light.colour.muted = '#e03131'))) as Json[];
    const on = find(f, { bg: 'fills.kind.1' });
    expect(on).toHaveLength(1);
    expect(on[0]).toMatchObject({
      variant: 'light',
      rule: 'text',
      fg: 'colour.muted',
      bg: 'fills.kind.1',
      need: 4.5,
    });
    expect(on[0].value).toBeCloseTo(2.98, 1);
  });
  it('type.edgeLabel.size 10 fails the size rule (12 needed); nothing else fails', () => {
    const f = checkStyle(probeSpec((s) => (s.variants.light.type.edgeLabel.size = 10))) as Json[];
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ variant: 'light', rule: 'size', need: 12, value: 10 });
    expect(f[0].fg).toContain('type.edgeLabel');
  });
  it('size 12 is enough; every type slot is checked, in both variants', () => {
    for (const slot of [
      'node',
      'nodeSmall',
      'edgeLabel',
      'group',
      'title',
      'takeaway',
      'legend',
      'tick',
    ])
      for (const v of VARIANTS) {
        expect(checkStyle(probeSpec((s) => (s.variants[v].type[slot].size = 12)))).toEqual([]);
        const f = checkStyle(probeSpec((s) => (s.variants[v].type[slot].size = 11.5))) as Json[];
        expect(f, `${v} ${slot}`).toHaveLength(1);
        expect(f[0]).toMatchObject({ variant: v, rule: 'size', value: 11.5, need: 12 });
        expect(f[0].fg).toContain(`type.${slot}`);
      }
  });
  it('ink #1e1e1e on fill #a5d8ff passes (about 11:1)', () => {
    const f = checkStyle(probeSpec((s) => (s.variants.light.colour.ink = '#1e1e1e'))) as Json[];
    expect(f).toEqual([]);
    expect(contrastRatio('#1e1e1e', '#a5d8ff')).toBeGreaterThan(10.9);
    expect(contrastRatio('#1e1e1e', '#a5d8ff')).toBeLessThan(11.1);
  });
  it('checks the dark variant too, and reports it as dark', () => {
    const f = checkStyle(
      probeSpec((s) => {
        s.variants.dark.colour.muted = '#9a9084'; // 6.7 on the black page, 2.7 on fills.kind.1
        s.variants.dark.type.legend.size = 11;
      }),
    ) as Json[];
    expect(f.every((x) => x.variant === 'dark')).toBe(true);
    expect(
      find(f, { variant: 'dark', rule: 'text', fg: 'colour.muted', bg: 'fills.kind.1' }),
    ).toHaveLength(1);
    expect(find(f, { variant: 'dark', rule: 'size' })).toHaveLength(1);
  });
});

describe('checkStyle: every pair of every rule', () => {
  const LINE_FG: [string, (s: Json, c: string) => void][] = [
    ['colour.outline', (s, c) => (s.colour.outline = c)],
    ['colour.edge', (s, c) => (s.colour.edge = c)],
    ['colour.zoneStroke', (s, c) => (s.colour.zoneStroke = c)],
    ['colour.unresolvedStroke', (s, c) => (s.colour.unresolvedStroke = c)],
    ['colour.highlight', (s, c) => (s.colour.highlight = c)],
    ['colour.accent', (s, c) => (s.colour.accent = c)],
    ['kit.hlStroke', (s, c) => (s.kit.hlStroke = c)],
    ['kit.redStroke', (s, c) => (s.kit.redStroke = c)],
    ['series.colours.0', (s, c) => (s.series.colours[0] = c)],
    ['series.colours.1', (s, c) => (s.series.colours[1] = c)],
    ['ramp.0', (s, c) => (s.ramp[0] = c)],
    ['ramp.1', (s, c) => (s.ramp[1] = c)],
  ];
  it.each(LINE_FG)('line rule: %s must be 3:1 on colour.page', (fg, set) => {
    for (const v of VARIANTS) {
      const weak = v === 'light' ? '#eeeeee' : '#111111';
      const f = checkStyle(probeSpec((s) => set(s.variants[v], weak))) as Json[];
      const hit = find(f, { variant: v, rule: 'line', fg, bg: 'colour.page' });
      expect(hit, `${v} ${fg}`).toHaveLength(1);
      expect(hit[0].need).toBe(3);
      expect(hit[0].value).toBeLessThan(3);
    }
  });
  it('line rule: 3:1 is enough (just inside the boundary colour #949494 on white passes, #a0a0a0 fails)', () => {
    expect(ratio('#949494', '#ffffff')).toBeGreaterThan(3);
    const ok = checkStyle(probeSpec((s) => (s.variants.light.colour.edge = '#949494'))) as Json[];
    expect(find(ok, { rule: 'line' })).toEqual([]);
    const bad = checkStyle(probeSpec((s) => (s.variants.light.colour.edge = '#a0a0a0'))) as Json[];
    expect(find(bad, { rule: 'line', fg: 'colour.edge' })).toHaveLength(1);
  });

  const TEXT_FG: [string, (s: Json, c: string) => void][] = [
    ['colour.ink', (s, c) => (s.colour.ink = c)],
    ['colour.muted', (s, c) => (s.colour.muted = c)],
  ];
  it.each(TEXT_FG)('text rule: %s must be 4.5:1 on colour.page', (fg, set) => {
    for (const v of VARIANTS) {
      const weak = v === 'light' ? '#dddddd' : '#222222';
      const f = checkStyle(probeSpec((s) => set(s.variants[v], weak))) as Json[];
      const hit = find(f, { variant: v, rule: 'text', fg, bg: 'colour.page' });
      expect(hit, `${v} ${fg}`).toHaveLength(1);
      expect(hit[0].need).toBe(4.5);
    }
  });

  const TEXT_BG: [string, (s: Json, c: string) => void][] = [
    ['fills.kind.0', (s, c) => (s.fills.kind[0] = c)],
    ['fills.kind.1', (s, c) => (s.fills.kind[1] = c)],
    ['fills.kind.2', (s, c) => (s.fills.kind[2] = c)],
    ['colour.zoneFill', (s, c) => (s.colour.zoneFill = c)],
    ['colour.unresolvedFill', (s, c) => (s.colour.unresolvedFill = c)],
    ...['hl', 'dep', 'path', 'sorted', 'pivot', 'range', 'redFill', 'mutedFill', 'head'].map(
      (k): [string, (s: Json, c: string) => void] => [`kit.${k}`, (s, c) => (s.kit[k] = c)],
    ),
  ];
  it.each(TEXT_BG)('text rule: ink on %s must be 4.5:1', (bg, set) => {
    for (const v of VARIANTS) {
      // the colour of the ink itself: the worst possible fill
      const f = checkStyle(
        probeSpec((s) => set(s.variants[v], s.variants[v].colour.ink)),
      ) as Json[];
      const hit = find(f, { variant: v, rule: 'text', fg: 'colour.ink', bg });
      expect(hit, `${v} ${bg}`).toHaveLength(1);
      expect(hit[0].value).toBeCloseTo(1, 6);
    }
  });
  it('text rule: kit.blackText on kit.blackFill, onAccent on accent', () => {
    for (const v of VARIANTS) {
      const f = checkStyle(
        probeSpec((s) => (s.variants[v].kit.blackFill = s.variants[v].kit.blackText)),
      ) as Json[];
      expect(
        find(f, { variant: v, rule: 'text', fg: 'kit.blackText', bg: 'kit.blackFill' }),
        v,
      ).toHaveLength(1);
      const g = checkStyle(
        probeSpec((s) => (s.variants[v].colour.onAccent = s.variants[v].colour.accent)),
      ) as Json[];
      expect(
        find(g, { variant: v, rule: 'text', fg: 'colour.onAccent', bg: 'colour.accent' }),
        v,
      ).toHaveLength(1);
    }
  });

  describe('the text rule only judges pairs that are drawn', () => {
    const only = (set: (s: Json) => void) => checkStyle(probeSpec(set)) as Json[];
    it('kit.blackText is judged on kit.blackFill and on nothing else', () => {
      const f = only((s) => {
        for (const v of VARIANTS) s.variants[v].kit.blackText = s.variants[v].colour.page;
      });
      expect(f.filter((x) => x.fg === 'kit.blackText').map((x) => x.bg)).toEqual([
        'kit.blackFill',
        'kit.blackFill',
      ]);
    });
    it('colour.accentText is not judged yet (no painter draws it)', () => {
      const f = only((s) => {
        for (const v of VARIANTS) s.variants[v].colour.accentText = s.variants[v].colour.page;
      });
      expect(f).toEqual([]);
    });
    it('ink and muted are not judged on kit.blackFill or kit.bar; muted only on kit.mutedFill among the kit fills', () => {
      const f = only((s) => {
        for (const v of VARIANTS) {
          const t = s.variants[v];
          t.kit.blackFill = t.colour.ink;
          t.kit.bar = t.colour.ink;
          t.kit.hl = t.colour.muted;
        }
      });
      expect(
        f.filter(
          (x) =>
            (x.fg === 'colour.ink' || x.fg === 'colour.muted') &&
            (x.bg === 'kit.blackFill' || x.bg === 'kit.bar'),
        ),
      ).toEqual([]);
      expect(f.filter((x) => x.fg === 'colour.muted' && x.bg === 'kit.hl')).toEqual([]);
    });
    it('the heatmap ends carry no ink or muted text (the painter picks black or white)', () => {
      const f = only((s) => {
        for (const v of VARIANTS) {
          s.variants[v].ramp[1] = s.variants[v].colour.ink;
        }
      });
      expect(f.filter((x) => x.rule === 'text')).toEqual([]);
    });
  });

  describe('a tone fill is judged as its tone colour blended at its opacity over the page', () => {
    const tone = (over: Record<string, unknown> = {}) => ({
      mark: 'dots',
      colour: 'ink',
      opacity: 0.6,
      size: 6,
      rotate: 0,
      ...over,
    });
    it('ink tone at 0.6 over white is #666666: ink text on it is 3.66:1 and fails', () => {
      const f = checkStyle(
        probeSpec((s) => {
          s.variants.light.tones = { dots: tone() };
          s.variants.light.fills.kind[1] = 'tone:dots';
        }),
      ) as Json[];
      const hit = find(f, { variant: 'light', rule: 'text', fg: 'colour.ink', bg: 'fills.kind.1' });
      expect(hit).toHaveLength(1);
      expect(hit[0].value).toBeCloseTo(ratio('#000000', '#666666'), 1);
    });
    it('a faint tone (opacity 0.1) is nearly the page: ink passes', () => {
      const f = checkStyle(
        probeSpec((s) => {
          s.variants.light.tones = { dots: tone({ opacity: 0.1 }) };
          s.variants.light.fills.kind[1] = 'tone:dots';
          s.variants.light.kit.hl = 'tone:dots';
        }),
      ) as Json[];
      expect(find(f, { bg: 'fills.kind.1' })).toEqual([]);
      expect(find(f, { bg: 'kit.bar' })).toEqual([]);
    });
    it('an accent tone uses the variant accent colour', () => {
      const f = checkStyle(
        probeSpec((s) => {
          s.variants.light.tones = { acc: tone({ colour: 'accent', opacity: 1 }) };
          s.variants.light.fills.kind[1] = 'tone:acc';
        }),
      ) as Json[];
      const hit = find(f, { variant: 'light', rule: 'text', fg: 'colour.ink', bg: 'fills.kind.1' });
      expect(hit).toHaveLength(1);
      expect(hit[0].value).toBeCloseTo(ratio('#000000', '#1c4e80'), 1);
    });
    it('a kit entry that is a tone is judged the same way', () => {
      const f = checkStyle(
        probeSpec((s) => {
          s.variants.light.tones = { dots: tone({ opacity: 1 }) };
          s.variants.light.kit.hl = 'tone:dots';
        }),
      ) as Json[];
      expect(
        find(f, { variant: 'light', rule: 'text', fg: 'colour.ink', bg: 'kit.hl' }),
      ).toHaveLength(1);
    });
  });

  describe('cvd: fills.kind slots 1..n-1 pairwise, CIEDE2000 of at least 5 under protan, deutan and tritan', () => {
    const open = (kinds: string[], shapeBacked = false) =>
      probeSpec((s) => {
        s.shapeBacked = shapeBacked;
        s.variants.light.fills.kind = kinds;
      });
    it('well separated slots pass', () => {
      const f = checkStyle(open(['#ffffff', '#a5d8ff', '#5f9fd0'])) as Json[];
      expect(find(f, { rule: 'cvd' })).toEqual([]);
    });
    it('two slots with the same colour fail, naming both', () => {
      const f = checkStyle(open(['#ffffff', '#a5d8ff', '#a5d8ff'])) as Json[];
      const hits = find(f, { variant: 'light', rule: 'cvd' });
      expect(hits.length).toBeGreaterThanOrEqual(1);
      for (const h of hits) {
        expect(new Set([h.fg, h.bg])).toEqual(new Set(['fills.kind.1', 'fills.kind.2']));
        expect(h.need).toBe(5);
        expect(h.value).toBeLessThan(5);
      }
    });
    it('two colours that are nearly the same fail', () => {
      const f = checkStyle(open(['#ffffff', '#a5d8ff', '#a6d8ff'])) as Json[];
      expect(find(f, { rule: 'cvd' }).length).toBeGreaterThanOrEqual(1);
    });
    it('shapeBacked: true skips the rule for fills told apart by pattern', () => {
      const f = checkStyle(
        probeSpec((s) => {
          s.shapeBacked = true;
          s.variants.light.tones = {
            a: { mark: 'dots', colour: 'ink', opacity: 0.1, size: 6, rotate: 0 },
            b: { mark: 'hatch', colour: 'ink', opacity: 0.1, size: 6, rotate: 0 },
          };
          // the same blended colour, two marks: only the pattern tells them apart
          s.variants.light.fills.kind = ['#ffffff', 'tone:a', 'tone:b', '#a5d8ff'];
        }),
      ) as Json[];
      expect(find(f, { rule: 'cvd', variant: 'light' })).toEqual([]);
    });
    describe('shapeBacked: slots 1..n-1 must be apart as (mark, colour, size, rotate), or as colour vs tone', () => {
      const tone = (over: Record<string, unknown> = {}) => ({
        mark: 'dots',
        colour: 'ink',
        opacity: 0.1,
        size: 6,
        rotate: 0,
        ...over,
      });
      const withKinds = (tones: Record<string, unknown>, kinds: string[], backed = true) =>
        checkStyle(
          probeSpec((s) => {
            s.shapeBacked = backed;
            s.variants.light.tones = tones;
            s.variants.light.fills.kind = kinds;
          }),
        ) as Json[];
      it('two plain colours that are the same fail as cvd even when shapeBacked', () => {
        const f = withKinds({}, ['#ffffff', '#a5d8ff', '#a5d8ff']);
        expect(find(f, { rule: 'cvd', fg: 'fills.kind.1', bg: 'fills.kind.2' })).toHaveLength(1);
      });
      it('the same tone twice fails; tones that differ in any of the four fields pass', () => {
        const same = withKinds({ a: tone() }, ['#ffffff', 'tone:a', 'tone:a']);
        expect(find(same, { rule: 'cvd' })).toHaveLength(1);
        for (const over of [{ mark: 'hatch' }, { colour: 'accent' }, { size: 8 }, { rotate: 45 }]) {
          const f = withKinds({ a: tone(), b: tone(over) }, ['#ffffff', 'tone:a', 'tone:b']);
          expect(find(f, { rule: 'cvd' }), JSON.stringify(over)).toEqual([]);
        }
      });
      it('a tone against a plain colour is apart', () => {
        const f = withKinds({ a: tone({ opacity: 0.01 }) }, ['#ffffff', 'tone:a', '#ffffff']);
        expect(find(f, { rule: 'cvd' })).toEqual([]);
      });
      it('without shapeBacked the tone pairs are judged by colour (two marks, one colour fail)', () => {
        const f = withKinds(
          { a: tone(), b: tone({ mark: 'hatch' }) },
          ['#ffffff', 'tone:a', 'tone:b'],
          false,
        );
        expect(find(f, { rule: 'cvd' })).toHaveLength(1);
      });
      it('the line style with fills.kind[2] = fills.kind[1] fails the gate', () => {
        const spec = structuredClone(getStyle('line')) as unknown as Json;
        for (const v of VARIANTS) spec.variants[v].fills.kind[2] = spec.variants[v].fills.kind[1];
        const f = checkStyle(spec as never) as Json[];
        for (const v of VARIANTS)
          expect(
            find(f, { variant: v, rule: 'cvd', fg: 'fills.kind.1', bg: 'fills.kind.2' }),
            v,
          ).toHaveLength(1);
        expect(checkGrandfathered(spec as never).fresh.length).toBeGreaterThanOrEqual(2);
      });
    });
    it('slot 0 is the neutral fill and is not compared', () => {
      const f = checkStyle(open(['#a5d8ff', '#a5d8ff', '#5f9fd0'])) as Json[];
      expect(find(f, { rule: 'cvd' })).toEqual([]);
    });
    it('two slots only (one pair of 1..n-1 does not exist) never fail', () => {
      expect(find(checkStyle(open(['#a5d8ff', '#a5d8ff'])) as Json[], { rule: 'cvd' })).toEqual([]);
    });
    it('is checked in the dark variant too', () => {
      const f = checkStyle(
        probeSpec((s) => {
          s.shapeBacked = false;
          s.variants.dark.fills.kind = ['#000000', '#1c4e80', '#1c4e80'];
        }),
      ) as Json[];
      expect(find(f, { variant: 'dark', rule: 'cvd' }).length).toBeGreaterThanOrEqual(1);
      expect(find(f, { variant: 'light', rule: 'cvd' })).toEqual([]);
    });
  });
});

describe('checkStyle: order, purity, determinism', () => {
  const messy = () =>
    probeSpec((s) => {
      s.shapeBacked = false;
      for (const v of VARIANTS) {
        s.variants[v].colour.muted = '#9a9084';
        s.variants[v].colour.edge = v === 'light' ? '#eeeeee' : '#111111';
        s.variants[v].type.edgeLabel.size = 10;
        s.variants[v].type.tick.size = 9;
        s.variants[v].fills.kind = [s.variants[v].fills.kind[0], '#a5d8ff', '#a5d8ff', '#a6d8ff'];
      }
    });
  it('sorts by variant, rule, fg, bg (code units)', () => {
    const f = checkStyle(messy()) as Json[];
    expect(f.length).toBeGreaterThan(8);
    const key = (x: Json) => [x.variant, x.rule, x.fg, x.bg ?? ''];
    const sorted = [...f].sort((a, b) => {
      for (let i = 0; i < 4; i++) {
        const c = cmp(key(a)[i]!, key(b)[i]!);
        if (c) return c;
      }
      return 0;
    });
    expect(f).toEqual(sorted);
    expect(new Set(f.map((x) => x.variant))).toEqual(new Set(['dark', 'light']));
    expect(new Set(f.map((x) => x.rule))).toEqual(new Set(['text', 'line', 'cvd', 'size']));
  });
  it('twice gives deep-equal results, does not change its input, ignores key order', () => {
    const s = messy();
    const before = structuredClone(s);
    const a = checkStyle(s);
    expect(s).toEqual(before);
    expect(checkStyle(s)).toEqual(a);
    expect(checkStyle(reverseKeys(s))).toEqual(a);
  });
  it('mutating a returned list changes nothing later', () => {
    const s = messy();
    const a = checkStyle(s) as Json[];
    const copy = structuredClone(a);
    try {
      a.length = 0;
    } catch {
      /* frozen: also fine */
    }
    expect(checkStyle(s)).toEqual(copy);
  });
  it('does not look at GRANDFATHERED: a spec called classic with a failure still reports it', () => {
    const f = checkStyle(
      probeSpec((s) => ((s.id = 'classic'), (s.variants.light.type.tick.size = 9))),
    ) as Json[];
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ style: 'classic', rule: 'size' });
  });
});

describe('GRANDFATHERED', () => {
  const ENTRY = /^(light|dark) (text|line|cvd|size) \S+ \S+ \d+(\.\d{1,2})?$/;
  it('only classic and line may have entries', () => {
    for (const key of GRANDFATHERED.keys()) expect(['classic', 'line']).toContain(key);
    expect(GRANDFATHERED.has('probe')).toBe(false);
    for (const k of ['__proto__', 'constructor', 'toString', 'board'])
      expect(GRANDFATHERED.has(k)).toBe(false);
  });
  it('an entry names one pair and the value measured: "<variant> <rule> <fg> <bg> <value>"; no wildcards, no repeats', () => {
    for (const [id, list] of GRANDFATHERED) {
      const keys = list.map((e) => e.slice(0, e.lastIndexOf(' ')));
      expect(new Set(keys).size, `${id} repeats`).toBe(list.length);
      for (const e of list) {
        expect(e, `${id}: ${e}`).toMatch(ENTRY);
        expect(e, `${id}: ${e}`).not.toMatch(/[*?]/);
      }
    }
  });
  it('no entry judges accentText (not drawn) or blackText on anything but blackFill', () => {
    for (const [id, list] of GRANDFATHERED)
      for (const e of list) {
        const [, , fg, bg] = e.split(' ');
        expect(fg, `${id}: ${e}`).not.toBe('colour.accentText');
        if (fg === 'kit.blackText') expect(bg, `${id}: ${e}`).toBe('kit.blackFill');
        if (fg === 'colour.ink' || fg === 'colour.muted')
          expect(['kit.blackFill', 'kit.bar'], `${id}: ${e}`).not.toContain(bg);
      }
  });
  it.each(styleIds())(
    '%s: every failure is listed, none is worse than its entry (0.01), and no entry is stale',
    (id) => {
      const spec = getStyle(id);
      expect(spec).toBeDefined();
      const r = checkGrandfathered(spec as never);
      expect(
        r.fresh.map(entryOf),
        'new failures: fix the token or (classic and line only) grandfather the pair',
      ).toEqual([]);
      expect(r.worse.map(entryOf), 'a listed pair got worse than the value in its entry').toEqual(
        [],
      );
      expect(
        r.stale,
        'stale exemptions: the pair passes now, remove it from GRANDFATHERED',
      ).toEqual([]);
    },
  );

  describe('the gate has teeth (a scratch copy of classic, light)', () => {
    const scratch = (set: (t: Json) => void) => {
      const spec = structuredClone(getStyle('classic')) as unknown as Json;
      set(spec.variants.light);
      return checkGrandfathered(spec as never);
    };
    const bad = (r: ReturnType<typeof checkGrandfathered>) => [...r.fresh, ...r.worse];
    it('the untouched copy is clean', () => {
      expect(bad(scratch(() => {}))).toEqual([]);
    });
    it('series.colours[4] = #ffff00 makes that pair worse than its entry', () => {
      const r = bad(scratch((t) => (t.series.colours[4] = '#ffff00')));
      expect(r.map((f) => f.fg)).toContain('series.colours.4');
    });
    it('a series colour that passes today and becomes #ffff00 is a new failure', () => {
      const r = bad(scratch((t) => (t.series.colours[0] = '#ffff00')));
      expect(r.map((f) => `${f.fg} ${f.bg}`)).toContain('series.colours.0 colour.page');
    });
    it('zoneStroke = #ffffff makes the zone outline pair worse', () => {
      const r = bad(scratch((t) => (t.colour.zoneStroke = '#ffffff')));
      expect(r.map((f) => f.fg)).toContain('colour.zoneStroke');
    });
    it('ramp[1] = #ffffff (the page colour) is a new failure against the page', () => {
      const r = bad(scratch((t) => (t.ramp[1] = '#ffffff')));
      expect(r.map((f) => `${f.fg} ${f.bg}`)).toContain('ramp.1 colour.page');
    });
    it('a pair that improves but still fails is allowed; one that passes leaves a stale entry', () => {
      const better = scratch((t) => (t.colour.zoneStroke = '#999999'));
      expect(bad(better)).toEqual([]);
      const gone = scratch((t) => (t.colour.zoneStroke = '#000000'));
      expect(gone.stale.some((e) => e.includes('colour.zoneStroke'))).toBe(true);
    });
    it('the 0.01 tolerance: just inside passes, just outside fails', () => {
      const spec = structuredClone(getStyle('classic')) as unknown as Json;
      const f = checkStyle(spec as never).find((x) => x.rule === 'size' && x.variant === 'light')!;
      const entry = `light size ${f.fg} - 11.01`;
      expect(checkGrandfathered(spec as never, [entry]).worse).toEqual([]); // 11 >= 11.01 - 0.01
      const tight = `light size ${f.fg} - 11.02`;
      expect(checkGrandfathered(spec as never, [tight]).worse).toHaveLength(1);
    });
  });
  it('is read-only for callers', () => {
    const list = GRANDFATHERED.get('classic') as string[] | undefined;
    const before = structuredClone(list);
    try {
      list?.push('light text colour.ink colour.page 21');
    } catch {
      /* frozen: also fine */
    }
    try {
      (GRANDFATHERED as Map<string, string[]>).set('board', ['x']);
    } catch {
      /* read-only: also fine */
    }
    expect(GRANDFATHERED.get('classic')).toEqual(before);
    expect(GRANDFATHERED.has('board')).toBe(false);
  });
});
