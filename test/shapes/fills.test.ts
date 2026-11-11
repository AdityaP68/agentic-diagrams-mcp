// Fills, tone marks, the colour-vision rule, the legend keys and the new style tokens (spec: docs/knowledge/spec/
// shapes-and-ends.md "Fills", "Colour-vision rule", "Contrast gate additions", "Legend", "Style tokens"). Expectations come
// from independent arithmetic in test/helpers/shapes.ts, never from the painter.
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RENDER_VERSION } from '../../src/render/index.ts';
import { GRANDFATHERED, checkStyle } from '../../src/render/styles/contrast.ts';
import {
  KIND_FILL_SLOT,
  fixedSlot,
  getStyle,
  specHash,
  stableFill,
  styleIds,
} from '../../src/render/styles/registry.ts';
import { StyleSpecSchema } from '../../src/render/styles/spec.ts';
import { legendEntryText, legendKeys, repo } from '../helpers/draw.ts';
import { KIND_CASES, collectKinds } from '../helpers/analyzer-kinds.ts';
import { ratio, type Json } from '../helpers/styles.ts';
import {
  COMBOS,
  END_LABEL,
  ENDS,
  ROLES,
  ROLE_SLOT,
  SHAPES,
  TONES,
  TONE_LABEL,
  TONE_MARK,
  bodyFills,
  bodyPolys,
  bboxOf,
  colourOnlyPairs,
  drawStyled,
  edge,
  expectedFill,
  expectedShapeDrawnKeys,
  expectedShapeLegend,
  fillAttr,
  failuresAbout,
  ir,
  labelFill,
  levelFill,
  levelText,
  node,
  nodeByLabel,
  probeSpecShapes,
  roleFill,
  shapeSheet,
  stripGroups,
  toneMark,
  tokensOf,
  type Role,
  type Tone,
} from '../helpers/shapes.ts';

const stable = (style: string, variant: string, kind?: string) =>
  stableFill(style, variant as 'light' | 'dark', kind);

// ---------- independent arithmetic guards ----------------------------------------------------------------------------

describe('the fill arithmetic of the helpers', () => {
  it('level fills are the ramp ends at i = 0 and i = 4 and rounded half up in between', () => {
    expect(levelFill(['#000000', '#ffffff'], 0)).toBe('#000000');
    expect(levelFill(['#000000', '#ffffff'], 4)).toBe('#ffffff');
    expect(levelFill(['#000000', '#ffffff'], 2)).toBe('#808080'); // 127.5 rounds up
    expect(levelFill(['#000000', '#ffffff'], 1)).toBe('#404040'); // 63.75
    expect(levelFill(['#ffffff', '#000000'], 2)).toBe('#808080'); // 127.5 again, from above
  });
  it('the role slots wrap over fills.kind like the spec says', () => {
    const t = { fills: { kind: ['n', 'a', 'b', 'c'] } } as Json;
    expect(roleFill(t, 'neutral')).toBe('n');
    expect(roleFill(t, 'person')).toBe('a'); // slot 1
    expect(roleFill(t, 'service')).toBe('c'); // slot 3
    expect(roleFill(t, 'workflow')).toBe('a'); // slot 4 -> 1 + 3 mod 3
    expect(roleFill(t, 'store')).toBe('c'); // slot 6 -> 1 + (5 mod 3) = 3
  });
});

// ---------- style tokens, the contrast gate, the version pin ---------------------------------------------------------

describe('StyleSpec tokens of the shapes-and-ends spec', () => {
  it('both built-ins carry node.fill, arrow, group.title, tile.stroke, fills.tone and no shape.group or shape.edgeCorner', () => {
    expect(styleIds()).toEqual(['classic', 'line']);
    for (const v of ['light', 'dark'] as const) {
      const c = tokensOf('classic', v);
      const l = tokensOf('line', v);
      expect([c.node.fill, c.arrow, c.group.title, c.tile.stroke]).toEqual([
        'solid',
        'filled',
        'inline',
        'page',
      ]);
      expect([l.node.fill, l.arrow, l.group.title, l.tile.stroke]).toEqual([
        'outline',
        'open',
        'band',
        'outline',
      ]);
      for (const t of [c, l]) {
        expect(Object.keys(t.shape)).toEqual(['node']);
        expect(['rect', 'pill']).toContain(t.shape.node);
        for (const k of ['good', 'warn', 'bad']) expect(t.fills.tone[k], k).toBeTruthy();
        expect(Object.keys(t.fills.tone).sort()).toEqual(['bad', 'good', 'warn']);
      }
      // classic tones are three different fills, line uses the page colour for all three (the mark carries it)
      expect(new Set(Object.values(c.fills.tone)).size).toBe(3);
      for (const k of ['good', 'warn', 'bad']) expect(l.fills.tone[k]).toBe(l.colour.page);
    }
  });

  it('the strict schema accepts a spec with the new tokens and rejects the removed and the unknown ones', () => {
    expect(StyleSpecSchema.safeParse(probeSpecShapes()).success).toBe(true);
    for (const [name, patch] of [
      ['shape.group is gone', (t: Json) => (t.shape.group = 'solid')],
      ['shape.edgeCorner is gone', (t: Json) => (t.shape.edgeCorner = 'round')],
      ['node.fill must be solid or outline', (t: Json) => (t.node.fill = 'dashed')],
      ['arrow must be filled or open', (t: Json) => (t.arrow = 'vee')],
      ['group.title must be inline or band', (t: Json) => (t.group.title = 'above')],
      ['tile.stroke must be page or outline', (t: Json) => (t.tile.stroke = 'none')],
      ['fills.tone needs good, warn and bad', (t: Json) => delete t.fills.tone.warn],
      ['fills.tone takes no other key', (t: Json) => (t.fills.tone.extra = '#ffffff')],
      ['fills.tone values are fills', (t: Json) => (t.fills.tone.good = 'green')],
      ['node takes no other key', (t: Json) => (t.node.radius = 1)],
    ] as [string, (t: Json) => void][])
      expect(
        StyleSpecSchema.safeParse(probeSpecShapes((s) => patch(s.variants.light))).success,
        name,
      ).toBe(false);
  });

  it('a spec without a token of the new set is rejected (every token is required)', () => {
    for (const k of ['node', 'arrow', 'group', 'tile'])
      expect(
        StyleSpecSchema.safeParse(probeSpecShapes((s) => delete s.variants.light[k])).success,
        k,
      ).toBe(false);
  });
});

describe('contrast gate additions', () => {
  it('the probe with the new tokens passes the gate', () => {
    expect(checkStyle(probeSpecShapes())).toEqual([]);
  });
  it('built-ins have no failure about a tone pair (the gate runs on them and nothing is grandfathered for them)', () => {
    for (const id of styleIds()) {
      const f = checkStyle(getStyle(id) as Json) as Json[];
      expect(failuresAbout(f, 'tone', 'fills.tone'), id).toEqual([]);
    }
    for (const [k, v] of GRANDFATHERED) expect(`${k} ${v.join(' ')}`).not.toMatch(/tone/);
  });
  it.each(['good', 'warn', 'bad'])(
    'ink and muted on fills.tone.%s are judged for text (4.5), both variants',
    (tone) => {
      for (const variant of ['light', 'dark'] as const) {
        // the grey of this variant that ink and muted read worst on: neither can reach 4.5 on it
        const t = probeSpecShapes().variants[variant];
        let grey = '#808080';
        let best = Infinity;
        for (let g = 0; g <= 255; g++) {
          const c = `#${g.toString(16).padStart(2, '0').repeat(3)}`;
          const worst = Math.max(ratio(t.colour.ink, c), ratio(t.colour.muted, c));
          if (worst < best) [grey, best] = [c, worst];
        }
        expect(best, `${variant}: a grey that both texts fail on exists`).toBeLessThan(4.5);
        const f = checkStyle(
          probeSpecShapes((s) => (s.variants[variant].fills.tone[tone] = grey)),
        ) as Json[];
        for (const fg of ['colour.ink', 'colour.muted']) {
          const hit = f.filter(
            (x) =>
              x.variant === variant &&
              x.rule === 'text' &&
              x.fg === fg &&
              x.bg === `fills.tone.${tone}`,
          );
          expect(hit.length, `${variant} ${fg} on ${tone}`).toBe(1);
          expect(hit[0].need).toBe(4.5);
          expect(hit[0].value).toBeCloseTo(ratio(t.colour[fg.slice(7)], grey), 2);
        }
      }
    },
  );
  it('the text on each of the five level fills is judged: fg tone.level-i.text, bg tone.level-i', () => {
    for (const variant of ['light', 'dark'] as const) {
      const base = probeSpecShapes().variants[variant];
      // ink equal to page and a ramp of that same colour: neither text colour can be told from any level fill
      const same = base.colour.page;
      const f = checkStyle(
        probeSpecShapes((s) => {
          s.variants[variant].colour.ink = same;
          s.variants[variant].ramp = [same, same];
        }),
      ) as Json[];
      for (let i = 0; i < 5; i++) {
        const hit = f.filter(
          (x) =>
            x.variant === variant &&
            x.rule === 'text' &&
            x.fg === `tone.level-${i}.text` &&
            x.bg === `tone.level-${i}`,
        );
        expect(hit.length, `${variant} level ${i}`).toBe(1);
        expect(hit[0].value).toBeCloseTo(1, 5);
        expect(hit[0].need).toBe(4.5);
      }
    }
  });
  it('a readable ramp gives no level failure, and ties go to ink (the helper rule)', () => {
    for (const c of COMBOS) {
      const t = tokensOf(c.style, c.variant);
      for (let i = 0; i < 5; i++) {
        const text = levelText(t, i);
        expect([t.colour.ink, t.colour.page]).toContain(text);
        expect(
          ratio(text, levelFill(t.ramp, i)),
          `${c.style} ${c.variant} level ${i}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(failuresAbout(checkStyle(probeSpecShapes()) as Json[], 'tone.level')).toEqual([]);
  });
  it('the tone mark is judged: ink against page', () => {
    for (const variant of ['light', 'dark'] as const) {
      const f = checkStyle(
        probeSpecShapes((s) => (s.variants[variant].colour.ink = s.variants[variant].colour.page)),
      ) as Json[];
      expect(
        f.filter((x) => x.variant === variant && x.fg === 'colour.ink' && x.bg === 'colour.page')
          .length,
      ).toBeGreaterThan(0);
    }
  });
  it('tone fills are not judged by the colour-vision rule (the mark backs them)', () => {
    // line style: three equal tone fills would fail a cvd separation if they were judged
    const f = checkStyle(
      probeSpecShapes((s) => {
        s.shapeBacked = false;
        for (const v of ['light', 'dark'])
          for (const k of ['good', 'warn', 'bad'])
            s.variants[v].fills.tone[k] = s.variants[v].fills.kind[1];
      }),
    ) as Json[];
    expect(f.filter((x) => x.rule === 'cvd' && /tone/.test(`${x.fg}${x.bg ?? ''}`))).toEqual([]);
  });
});

describe('RENDER_VERSION and the pinned spec hashes', () => {
  const pins = (): Record<string, Record<string, string>> =>
    JSON.parse(readFileSync(join(repo, 'test/golden/style-spec-hashes.json'), 'utf8'));
  it('RENDER_VERSION is 2', () => {
    expect(RENDER_VERSION).toBe(2);
  });
  it('entry "1" is unchanged and entry "2" holds the new hashes of both built-ins', () => {
    const p = pins();
    expect(p['1']).toEqual({
      classic: '04193c9c87d8a0c6757aee979f9f118e64396bb3c7698551e2dad1a663b3360e',
      line: 'b0017907ea856cf563b6e5d224550696e05685aff93b61c3052283e55343c628',
    });
    expect(Object.keys(p)).toEqual(['1', '2']);
    expect(Object.keys(p['2']!)).toEqual(['classic', 'line']);
    for (const id of styleIds()) {
      expect(p['2']![id]).toBe(specHash(getStyle(id) as Json));
      expect(p['2']![id], `${id} changed with the new tokens`).not.toBe(p['1']![id]);
    }
  });
});

// ---------- fills in pictures -----------------------------------------------------------------------------------------

describe.each(COMBOS)(
  'the shape sheet: fills and tone marks ($style, $variant)',
  ({ style, variant }) => {
    const t = tokensOf(style, variant);
    let svg = '';
    const draw = async () => {
      if (!svg) svg = (await drawStyled(style, shapeSheet(), { theme: variant })).svg;
      return svg;
    };

    it('every tone node has the fill of its tone and the text colour of the spec', async () => {
      const s = await draw();
      for (const tone of TONES.filter((x) => x !== 'neutral')) {
        const html = nodeByLabel(s, `tone ${tone}`);
        const want = expectedFill(t, style, variant, { kind: 'tone', tone }, stable);
        const fills = bodyFills(html);
        expect(fills[0], `${tone} body fill`).toBe(want);
        const text = labelFill(html, `tone ${tone}`);
        if (tone.startsWith('level-'))
          expect(text, `${tone} text`).toBe(levelText(t, Number(tone.slice(6))));
        else {
          expect(text, `${tone} text`).toBe(t.colour.ink);
        }
        // a hex fill is readable under its text
        if (/^#[0-9a-f]{6}$/.test(want))
          expect(ratio(text!, want), tone).toBeGreaterThanOrEqual(4.5);
      }
    }, 60_000);

    it('every role node has the fill of its slot, roles of one slot share it', async () => {
      const s = await draw();
      const bySlot = new Map<number, Set<string>>();
      for (const role of ROLES) {
        const html = nodeByLabel(s, `role ${role}`);
        const want = expectedFill(t, style, variant, { kind: 'role', role }, stable);
        expect(bodyFills(html)[0], role).toBe(want);
        const slot = ROLE_SLOT[role];
        bySlot.set(slot, (bySlot.get(slot) ?? new Set()).add(bodyFills(html)[0]!));
      }
      for (const [slot, fills] of bySlot) expect(fills.size, `slot ${slot}`).toBe(1);
    }, 60_000);

    it('a kind without tone or role has its stable fill (same kind, same fill)', async () => {
      const s = await draw();
      for (const shape of SHAPES) {
        const html = nodeByLabel(s, shape);
        expect(bodyFills(html)[0], shape).toBe(fillAttr(stable(style, variant, 'shape')));
      }
    }, 60_000);

    it('the effective shape of a role: person gives person, store a cylinder, messaging a queue', async () => {
      const s = await draw();
      const geometry = (label: string) => bodyPolys(nodeByLabel(s, label));
      const hasCurves = (label: string) => bodyPolys(nodeByLabel(s, label)).flat().length > 8;
      expect(bboxOf(geometry('role person')).w).toBeGreaterThan(0);
      // the same shape drawn through draw.shape gives the same outline family (same element tags)
      const tagsOf = (label: string) =>
        [...nodeByLabel(s, label).matchAll(/<(rect|circle|ellipse|path|polygon)\b/g)]
          .map((m) => m[1])
          .join(',');
      expect(tagsOf('role person')).toBe(tagsOf('person'));
      expect(tagsOf('role store')).toBe(tagsOf('cylinder'));
      expect(tagsOf('role messaging')).toBe(tagsOf('queue'));
      expect(hasCurves('role store')).toBe(true);
    }, 60_000);

    it('the tone mark: a radius-8 circle on the top-left corner, page fill, outline stroke, an 11 px letter', async () => {
      const s = await draw();
      for (const tone of TONES.filter((x) => x !== 'neutral') as Exclude<Tone, 'neutral'>[]) {
        const html = nodeByLabel(s, `tone ${tone}`);
        const mark = toneMark(html);
        expect(mark, tone).toBeDefined();
        expect(mark!.tone).toBe(tone);
        expect(mark!.text).toBe(TONE_MARK[tone]);
        const circle = /<circle\b([^>]*)>/.exec(mark!.html)?.[1] ?? '';
        const num = (k: string) => Number(new RegExp(`\\b${k}="([^"]*)"`).exec(circle)?.[1]);
        expect(num('r')).toBe(8);
        const bb = bboxOf(bodyPolys(html));
        expect(Math.abs(num('cx') - bb.minX), `${tone} cx`).toBeLessThanOrEqual(1);
        expect(Math.abs(num('cy') - bb.minY), `${tone} cy`).toBeLessThanOrEqual(1);
        expect(circle).toContain(`fill="${t.colour.page}"`);
        expect(circle).toContain(`stroke="${t.colour.outline}"`);
        const text = /<text\b([^>]*)>/.exec(mark!.html)?.[1] ?? '';
        expect(text).toMatch(/font-size="11(\.0+)?"/);
        expect(text).toContain(`fill="${t.colour.ink}"`);
      }
    }, 60_000);

    it('no mark on a neutral tone, a role, a plain node, and every mark is an enum value', async () => {
      const neutral = await drawStyled(
        style,
        ir([node('n', { label: 'N', draw: { tone: 'neutral' } })]),
        {
          theme: variant,
        },
      );
      expect(toneMark(nodeByLabel(neutral.svg, 'N'))).toBeUndefined();
      expect(bodyFills(nodeByLabel(neutral.svg, 'N'))[0]).toBe(
        expectedFill(t, style, variant, { tone: 'neutral' }, stable),
      );
      const s = await draw();
      expect(toneMark(nodeByLabel(s, 'role store'))).toBeUndefined();
      expect(toneMark(nodeByLabel(s, 'box'))).toBeUndefined();
      const marks = [...s.matchAll(/\bdata-tone="([^"]*)"/g)].map((m) => m[1]);
      expect(marks.sort()).toEqual(TONES.filter((x) => x !== 'neutral').sort());
    }, 60_000);

    it('colour never carries meaning alone: with the marks no pair needs colour to be told apart, without them some do', async () => {
      const s = await draw();
      expect(colourOnlyPairs(s)).toEqual([]);
      const bare = stripGroups(s, ['draw_tone']);
      expect(toneMark(nodeByLabel(bare, 'tone good'))).toBeUndefined();
      const pairs = colourOnlyPairs(bare);
      if (style === 'line') {
        // good, warn and bad share one colour in the line style: only the letter tells them apart
        expect(pairs).toEqual(
          expect.arrayContaining([
            ['tone good', 'tone warn'],
            ['tone good', 'tone bad'],
            ['tone warn', 'tone bad'],
          ]),
        );
      } else expect(pairs.length).toBeGreaterThan(0);
    }, 60_000);

    it('the fills do not depend on what else is drawn or in which order', async () => {
      const sheet = shapeSheet();
      const reversed = { ...sheet, nodes: [...sheet.nodes].reverse() };
      const a = await draw();
      const b = (await drawStyled(style, reversed, { theme: variant })).svg;
      for (const label of ['tone good', 'tone level-3', 'role store', 'role service', 'diamond']) {
        expect(bodyFills(nodeByLabel(b, label)), label).toEqual(bodyFills(nodeByLabel(a, label)));
      }
    }, 120_000);
  },
);

describe('fill order: unresolved, muted, tone, role, kind', () => {
  const style = 'classic';
  const variant = 'light';
  const t = tokensOf(style, variant);
  const fillOf = async (n: Record<string, unknown>) => {
    const d = await drawStyled(
      style,
      ir(
        [
          node('x', { label: 'X', kind: 'class', ...n }),
          node('y', { label: 'Y', kind: 'function' }),
        ],
        [edge('x', 'y')],
      ),
      { theme: variant },
    );
    return { html: nodeByLabel(d.svg, 'X'), svg: d.svg };
  };
  it('unresolved beats muted, tone and role; the tone mark is still drawn', async () => {
    const { html } = await fillOf({
      unresolved: true,
      reason: 'not analyzed',
      draw: { tone: 'good', role: 'store', emphasis: 'muted' },
    });
    expect(bodyFills(html)[0]).toBe(expectedFill(t, style, variant, { unresolved: true }, stable));
    expect(toneMark(html)?.text).toBe('+');
  }, 60_000);
  it('muted beats tone and role (page fill); the mark is still drawn', async () => {
    const { html } = await fillOf({ draw: { tone: 'bad', role: 'service', emphasis: 'muted' } });
    expect(bodyFills(html)[0]).toBe(expectedFill(t, style, variant, { emphasis: 'muted' }, stable));
    expect(toneMark(html)?.text).toBe('x');
  }, 60_000);
  it('tone beats role; role beats kind', async () => {
    const both = await fillOf({ draw: { tone: 'warn', role: 'service' } });
    expect(bodyFills(both.html)[0]).toBe(fillAttrOf(t.fills.tone.warn));
    const role = await fillOf({ draw: { role: 'service' } });
    expect(bodyFills(role.html)[0]).toBe(roleFill(t, 'service'));
    const kind = await fillOf({ draw: { subtitle: 's' } });
    expect(bodyFills(kind.html)[0]).toBe(fillAttr(stable(style, variant, 'class')));
  }, 120_000);
  it('neutral tone is fills.kind[0]', async () => {
    const { html } = await fillOf({ draw: { tone: 'neutral', role: 'service' } });
    expect(bodyFills(html)[0]).toBe(t.fills.kind[0]);
  }, 60_000);
});
const fillAttrOf = (f: string) => (f.startsWith('tone:') ? `url(#tone-${f.slice(5)})` : f);

describe('stable kind fills in draw mode, order-based fills without it', () => {
  const style = 'classic';
  const variant = 'light';
  const pic = (kinds: string[], draw: boolean) =>
    ir(
      kinds.map((k, i) => node(`n${i}`, { label: `K ${k}`, kind: k })),
      kinds.slice(1).map((_, i) => edge(`n${i}`, `n${i + 1}`)),
      draw ? { draw: { title: 'T' } } : {},
    );
  const fillOfKind = (svg: string, k: string) => bodyFills(nodeByLabel(svg, `K ${k}`))[0];
  it('draw mode: the same kind has the same fill in pictures with different kind sets', async () => {
    const a = (await drawStyled(style, pic(['class', 'function'], true), { theme: variant })).svg;
    const b = (
      await drawStyled(style, pic(['function', 'file', 'interface', 'zzz-kind'], true), {
        theme: variant,
      })
    ).svg;
    const c = (await drawStyled(style, pic(['function'], true), { theme: variant })).svg;
    for (const svg of [a, b, c])
      expect(fillOfKind(svg, 'function')).toBe(fillAttr(stable(style, variant, 'function')));
    expect(fillOfKind(a, 'class')).toBe(fillAttr(stable(style, variant, 'class')));
    expect(fillOfKind(b, 'zzz-kind')).toBe(fillAttr(stable(style, variant, 'zzz-kind')));
  }, 120_000);
  it('without draw: the order of the sorted kinds of the picture decides, as before', async () => {
    const pair = (await drawStyled(style, pic(['b', 'a'], false), { theme: variant })).svg;
    const aAlone = (await drawStyled(style, pic(['a'], false), { theme: variant })).svg;
    const bAlone = (await drawStyled(style, pic(['b'], false), { theme: variant })).svg;
    expect(fillOfKind(pair, 'a')).toBe(fillOfKind(aAlone, 'a'));
    expect(fillOfKind(bAlone, 'b')).toBe(fillOfKind(aAlone, 'a')); // both are first of their picture
    expect(fillOfKind(pair, 'b')).not.toBe(fillOfKind(bAlone, 'b')); // second of two is not first
  }, 120_000);
  it('draw mode does not depend on input order or on other kinds (property)', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(
          fc.constantFrom(
            'file',
            'class',
            'function',
            'interface',
            'type',
            'module',
            'service',
            'zz',
          ),
          {
            minLength: 2,
            maxLength: 5,
          },
        ),
        async (kinds) => {
          const a = (await drawStyled(style, pic(kinds, true), { theme: variant })).svg;
          const b = (await drawStyled(style, pic([...kinds].reverse(), true), { theme: variant }))
            .svg;
          for (const k of kinds) {
            expect(fillOfKind(a, k)).toBe(fillAttr(stable(style, variant, k)));
            expect(fillOfKind(b, k)).toBe(fillOfKind(a, k));
          }
        },
      ),
      { numRuns: 6 },
    );
  }, 240_000);
});

describe('KIND_FILL_SLOT covers the kinds of the analyzers', () => {
  // Each analyzer runs on its fixture (test/helpers/analyzer-kinds.ts) and the node kinds it really produces are
  // compared with an explicit list, so a new kind (also one set through a variable) fails here. Every listed kind has a
  // fixed slot; two kinds of one analyzer share a slot only when its set has more than 6 kinds, and a larger set spreads
  // over all six slots.
  it.each(KIND_CASES.map((c) => [c.tool, c] as const))(
    '%s: the produced kinds are the listed kinds, each has a fixed slot, slots are spread',
    async (_tool, c) => {
      expect(await collectKinds(c), `${c.tool}: node kinds produced`).toEqual([...c.kinds].sort());
      const kinds = [...c.kinds].sort();
      expect(
        kinds.filter((k) => fixedSlot(k) === undefined),
        `${c.tool}: kinds without a fixed slot`,
      ).toEqual([]);
      const bySlot = new Map<number, string[]>();
      for (const k of kinds) {
        const slot = fixedSlot(k)!;
        bySlot.set(slot, [...(bySlot.get(slot) ?? []), k]);
      }
      const shared = [...bySlot.values()].filter((l) => l.length > 1).map((l) => l.join(' and '));
      if (kinds.length <= 6) expect(shared, `${c.tool} kinds ${kinds.join(',')}`).toEqual([]);
      else expect(bySlot.size, `${c.tool}: slots used`).toBe(6);
    },
    240_000,
  );
  it('the kinds of graph transforms have fixed slots too', () => {
    for (const k of ['folder', 'mixed']) expect(KIND_FILL_SLOT.has(k), k).toBe(true);
  });
  it('the slots stay inside every style (1 to n - 1) and are stable fills of both styles', () => {
    for (const [kind, slot] of KIND_FILL_SLOT)
      for (const c of COMBOS) {
        const fills = tokensOf(c.style, c.variant).fills.kind as string[];
        expect(slot, kind).toBeGreaterThanOrEqual(1);
        expect(slot, kind).toBeLessThan(fills.length);
        expect(stable(c.style, c.variant, kind), kind).toBe(fills[slot]);
      }
  });
});

// ---------- legend keys of tone, role and end -------------------------------------------------------------------------

describe('legend keys for tone, role and end', () => {
  const draw = (g: unknown) => drawStyled('classic', g, { theme: 'light' });
  it('the shape sheet: tone keys in Tone order, role keys one per slot, then the kind entry rules', async () => {
    const g = shapeSheet();
    const d = await draw(g);
    const want = expectedShapeDrawnKeys(g);
    expect(legendKeys(d.svg)).toEqual(want.keys);
    const keys = legendKeys(d.svg);
    for (const tone of TONES.filter((x) => x !== 'neutral') as Exclude<Tone, 'neutral'>[]) {
      if (!keys.includes(`tone:${tone}`)) continue;
      expect(legendEntryText(d.svg, `tone:${tone}`)).toContain(TONE_LABEL[tone]);
    }
    const { roleLabels } = expectedShapeLegend(g);
    for (const [key, label] of roleLabels) {
      if (keys.includes(key)) expect(legendEntryText(d.svg, key)).toContain(label);
    }
  }, 60_000);

  it('order: unresolved, step, tone, role, end, kind (small enough to show all)', async () => {
    const g = ir(
      [
        node('a', { label: 'A', kind: 'class', draw: { tone: 'good' } }),
        node('b', { label: 'B', kind: 'class', draw: { role: 'store' } }),
        node('c', { label: 'C', kind: 'function' }),
        node('d', { label: 'D', kind: 'class' }),
        node('u', { label: 'U', kind: 'class', unresolved: true, reason: 'not analyzed' }),
      ],
      [
        edge('a', 'b', { draw: { step: 1, head: 'triangle-hollow' } }),
        edge('b', 'c', { draw: { tail: 'crow-one-many' } }),
        edge('c', 'u', { unresolved: true, reason: 'not analyzed' }),
      ],
    );
    const d = await draw(g);
    const keys = legendKeys(d.svg);
    expect(keys).toEqual(expectedShapeDrawnKeys(g).keys);
    const rank = (k: string) =>
      ['unresolved', 'style', 'emphasis', 'step', 'tone', 'role', 'end', 'kind'].indexOf(
        k.split(':')[0]!,
      );
    expect(keys.map(rank)).toEqual([...keys.map(rank)].sort((x, y) => x - y));
    expect(keys).toContain('tone:good');
    expect(keys).toContain('role:store');
    expect(keys).toContain('end:triangle-hollow');
    expect(keys).toContain('end:crow-one-many');
  }, 60_000);

  it('roles that share a fill share one entry, named together in Role order', async () => {
    const g = ir([
      node('a', { label: 'A', draw: { role: 'service' } }),
      node('b', { label: 'B', draw: { role: 'system' } }),
      node('c', { label: 'C', draw: { role: 'edge' } }),
      node('d', { label: 'D', draw: { role: 'frontend' } }),
    ]);
    const d = await draw(g);
    const keys = legendKeys(d.svg).filter((k) => k.startsWith('role:'));
    expect(keys).toEqual(['role:frontend', 'role:service']);
    expect(legendEntryText(d.svg, 'role:frontend')).toContain('frontend, edge');
    expect(legendEntryText(d.svg, 'role:service')).toContain('service, system');
  }, 60_000);

  it('a role of an untoned, resolved, non-muted node only; muted, unresolved and toned nodes add none', async () => {
    const g = ir([
      node('a', { label: 'A', draw: { role: 'store', tone: 'good' } }),
      node('b', { label: 'B', draw: { role: 'person', emphasis: 'muted' } }),
      node('c', {
        label: 'C',
        unresolved: true,
        reason: 'not analyzed',
        draw: { role: 'service' },
      }),
      node('d', { label: 'D', draw: { role: 'workflow' } }),
    ]);
    const keys = legendKeys((await draw(g)).svg);
    expect(keys.filter((k) => k.startsWith('role:'))).toEqual(['role:workflow']);
    expect(keys).toContain('tone:good');
  }, 60_000);

  it('kind entries count only nodes whose fill shows their kind', async () => {
    const g = ir([
      node('a', { label: 'A', kind: 'class' }),
      node('b', { label: 'B', kind: 'function', draw: { role: 'store' } }),
      node('c', { label: 'C', kind: 'interface', draw: { tone: 'warn' } }),
    ]);
    const keys = legendKeys((await draw(g)).svg);
    // one kind remains visible: fewer than two kinds, so no kind entries at all
    expect(keys.filter((k) => k.startsWith('kind:'))).toEqual([]);
    const g2 = ir([...g.nodes, node('d', { label: 'D', kind: 'type' })]);
    expect(legendKeys((await draw(g2)).svg).filter((k) => k.startsWith('kind:')).length).toBe(2);
  }, 120_000);

  it('the 12 entry cap applies to the whole list, unresolved is never folded (property)', async () => {
    const arb = fc.record({
      tones: fc.subarray([...TONES.filter((x) => x !== 'neutral')], { minLength: 0, maxLength: 8 }),
      roles: fc.subarray([...ROLES], { minLength: 0, maxLength: 10 }),
      ends: fc.subarray([...ENDS], { minLength: 0, maxLength: 11 }),
      unresolved: fc.boolean(),
    });
    await fc.assert(
      fc.asyncProperty(arb, async ({ tones, roles, ends, unresolved }) => {
        const nodes: unknown[] = [
          ...tones.map((tn, i) => node(`t${i}`, { label: `T${i}`, draw: { tone: tn } })),
          ...roles.map((r, i) => node(`r${i}`, { label: `R${i}`, draw: { role: r as Role } })),
          node('p', { label: 'P', kind: 'file' }),
          node('q', { label: 'Q', kind: 'class' }),
          ...(unresolved
            ? [node('u', { label: 'U', unresolved: true, reason: 'not analyzed' })]
            : []),
        ];
        const edges = ends.map((e, i) => edge('p', 'q', { id: `e${i}`, draw: { head: e } }));
        const g = ir(nodes, edges);
        const d = await draw(g);
        const want = expectedShapeDrawnKeys(g);
        expect(legendKeys(d.svg)).toEqual(
          unresolved && !want.keys.includes('unresolved')
            ? ['unresolved', ...want.keys]
            : want.keys,
        );
        if (want.more > 0) expect(legendEntryText(d.svg, 'more')).toContain(String(want.more));
        if (unresolved) expect(legendKeys(d.svg)).toContain('unresolved');
        expect(legendKeys(d.svg).filter((k) => k !== 'more').length).toBeLessThanOrEqual(12);
      }),
      { numRuns: 8 },
    );
  }, 240_000);

  it('end entries carry fixed words only', async () => {
    const g = ir(
      [node('a', { label: 'A' }), node('b', { label: 'B' })],
      (Object.keys(END_LABEL) as (keyof typeof END_LABEL)[])
        .slice(0, 4)
        .map((e, i) => edge('a', 'b', { id: `e${i}`, draw: { head: e } })),
    );
    const d = await draw(g);
    for (const e of Object.keys(END_LABEL).slice(0, 4))
      expect(legendEntryText(d.svg, `end:${e}`)).toContain(END_LABEL[e as keyof typeof END_LABEL]);
  }, 60_000);
});
