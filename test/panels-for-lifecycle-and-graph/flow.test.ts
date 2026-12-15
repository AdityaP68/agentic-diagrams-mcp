/* eslint-disable @typescript-eslint/no-explicit-any */
// The `flow` panel kind in the sequence, comparison-matrix and process hosts (contract section 1: F1-F7; tests T3-T8).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { renderPng } from '../helpers/m6.ts';
import { textOf } from '../helpers/draw.ts';
import {
  CANVAS_COLOURS,
  KINDS,
  THEME_TABLE,
  attr,
  cp,
  errorOf,
  everyField,
  fitUnits,
  hostOf,
  nestedHost,
  notes,
  okContent,
  openTools,
  panelBoxes,
  placementProblems,
  said,
  table,
  titlesOf,
  textsOf,
  validate,
  withPanels,
  type Tools,
} from '../helpers/side-panels.ts';
import {
  accessFlow,
  arrowsOf,
  flow,
  glyphs,
  outCount,
  squash,
  stepsOf,
  SIX_KINDS,
} from '../helpers/panels-for-lifecycle-and-graph.ts';

let t: Tools;
beforeAll(async () => {
  t = await openTools();
}, 60_000);
afterAll(async () => t?.close());

const P = (kind: (typeof KINDS)[number], panels: unknown[]) => withPanels(hostOf(kind), panels);
const draw = (panels: unknown[], theme: 'light' | 'dark' = 'light', host = 'sequence') =>
  drawDiagram(host, P(host as any, panels), theme).svg;
const only = (svg: string) => {
  const boxes = panelBoxes(svg);
  expect(boxes).toHaveLength(1);
  return boxes[0]!;
};
const W19 = 'W'.repeat(19);
const W29 = 'W'.repeat(29);

describe('T3: a valid flow renders in sequence, comparison-matrix and process', () => {
  for (const kind of KINDS)
    for (const n of [2, 8])
      it(`${kind}: ${n} numbered steps with colours and notes`, async () => {
        const p = flow(n, { title: 'Chain', numbered: true });
        p.steps[0].note = 'first note';
        p.steps[0].color = 'blue';
        p.steps[n - 1].color = 'green';
        const spec = P(kind, [p]);
        const d = await t.drawn(kind, spec, { theme: 'light' });
        expect(d.sc.stats.panels).toBe(1);
        const box = only(d.svg);
        expect(box.kind).toBe('flow');
        expect(box.html).toContain('data-kind="flow"');
        expect(textsOf(box.html)).toContain('Chain');
        const steps = stepsOf(box);
        expect(steps).toHaveLength(n);
        steps.forEach((s, i) => {
          expect(squash(s.texts.join('')), `step ${i + 1}`).toContain(squash(`${i + 1}. Step`));
          expect(squash(s.texts.join(''))).toMatch(new RegExp(`^${i + 1}\\.`));
        });
        expect(squash(steps[0]!.texts.join(''))).toContain('firstnote');
        const edge = (THEME_TABLE as any).light.edge;
        expect(arrowsOf(box, edge)).toEqual({ heads: n - 1, shafts: n - 1 });
        expect(placementProblems(d.svg, [p])).toEqual([]);
      }, 120_000);

  for (const kind of KINDS)
    it(`${kind}: the section 1 example beside another panel counts both in stats.panels`, async () => {
      const d = await t.drawn(kind, P(kind, [accessFlow(), notes(2)]));
      expect(d.sc.stats.panels).toBe(2);
      expect(panelBoxes(d.svg).map((b) => b.kind)).toEqual(['flow', 'notes']);
      const v = okContent(await t.validate(kind, P(kind, [accessFlow()])));
      expect(v.valid).toBe(true);
      const own = okContent(await t.validate(kind, hostOf(kind)));
      expect(v.checks).toEqual(own.checks);
    }, 120_000);

  it('without numbered (and with numbered: false) no step carries a number', () => {
    for (const extra of [{}, { numbered: false }]) {
      const svg = draw([flow(3, extra)]);
      expect(stepsOf(only(svg)).map((s) => squash(s.texts.join('')))).toEqual([
        'Step1',
        'Step2',
        'Step3',
      ]);
    }
    expect(draw([flow(3)])).toBe(draw([flow(3, { numbered: false })]));
  });

  it('steps are drawn top-down in array order, never sorted', () => {
    const p = { kind: 'flow', steps: [{ text: 'zeta' }, { text: 'alpha' }, { text: 'mu' }] };
    const steps = stepsOf(only(draw([p])));
    expect(steps.map((s) => s.texts.join(''))).toEqual(['zeta', 'alpha', 'mu']);
    expect(steps[1]!.y).toBeGreaterThan(steps[0]!.y);
    expect(steps[2]!.y).toBeGreaterThan(steps[1]!.y);
  });

  it('property: 2..8 steps give that many step groups and one arrow fewer', () => {
    const word = fc.constantFrom('ask', 'check', 'approve', 'grant', 'close');
    const step = fc.record(
      { text: word, note: word, color: fc.constantFrom('blue', 'red', 'teal') },
      { requiredKeys: ['text'] },
    );
    const edge = (THEME_TABLE as any).light.edge;
    fc.assert(
      fc.property(fc.array(step, { minLength: 2, maxLength: 8 }), fc.boolean(), (steps, num) => {
        const box = only(draw([{ kind: 'flow', numbered: num, steps }]));
        expect(stepsOf(box)).toHaveLength(steps.length);
        expect(arrowsOf(box, edge).heads).toBe(steps.length - 1);
      }),
      { numRuns: 25 },
    );
  });
});

describe('F4, T7: the drawing', () => {
  const edgeOf = (theme: 'light' | 'dark') => (THEME_TABLE as any)[theme].edge;

  for (const theme of ['light', 'dark'] as const)
    it(`${theme}: frame rx 8, step rects rx 4 at the full inner width, shapes for arrows`, async () => {
      const svg = draw([accessFlow()], theme);
      const box = only(svg);
      expect(box.html.match(/\brx="8"/g)).toHaveLength(1);
      const steps = stepsOf(box);
      expect(steps).toHaveLength(4);
      for (const s of steps) {
        expect(attr(s.rectTag, 'rx')).toBe('4');
        expect(s.w).toBeCloseTo(box.w - 24, 1);
        expect(s.x).toBeCloseTo(12, 1);
      }
      expect(arrowsOf(box, edgeOf(theme))).toEqual({ heads: 3, shafts: 3 });
      expect(glyphs(textsOf(box.html).join(''))).toEqual([]);
      await renderPng(svg);
    });

  it('the gap between consecutive steps is the 20 px arrow', () => {
    const steps = stepsOf(only(draw([accessFlow()])));
    for (let i = 1; i < steps.length; i++)
      expect(steps[i]!.y - (steps[i - 1]!.y + steps[i - 1]!.h)).toBeCloseTo(20, 1);
  });

  for (const theme of ['light', 'dark'] as const)
    it(`${theme}: fill, stroke and text colours from the swatch, or theme bg and nodeStroke`, () => {
      const th = (THEME_TABLE as any)[theme];
      const box = only(draw([accessFlow()], theme));
      const [plain, blue, noted, green] = stepsOf(box);
      const low = (s?: string) => s?.toLowerCase();
      for (const s of [plain!, noted!]) {
        expect(low(attr(s.rectTag, 'fill'))).toBe(low(th.bg));
        expect(low(attr(s.rectTag, 'stroke'))).toBe(low(th.nodeStroke));
      }
      for (const [s, c] of [
        [blue!, 'blue'],
        [green!, 'green'],
      ] as const) {
        const sw = (CANVAS_COLOURS as any)[c][theme];
        expect(low(attr(s.rectTag, 'fill'))).toBe(low(sw.fill));
        expect(low(attr(s.rectTag, 'stroke'))).toBe(low(sw.stroke));
        for (const tag of s.textTags) expect(low(attr(tag, 'fill'))).toBe(low(sw.text));
      }
      // an uncoloured note is muted
      expect(low(attr(noted!.textTags.at(-1)!, 'fill'))).toBe(low(th.mutedText));
      expect(low(attr(noted!.textTags[0]!, 'fill'))).not.toBe(low(th.mutedText));
      for (const s of [plain!, blue!, noted!, green!])
        for (const tag of s.textTags) expect(attr(tag, 'font-size')).toBe('13');
    });

  it('F7: the chain is vertical on a bottom panel too', () => {
    const p = flow(4, { side: 'bottom' });
    const svg = draw([p]);
    expect(placementProblems(svg, [p])).toEqual([]);
    const steps = stepsOf(only(svg));
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i]!.x).toBeCloseTo(steps[0]!.x, 1);
      expect(steps[i]!.y).toBeGreaterThan(steps[i - 1]!.y + steps[i - 1]!.h);
    }
  });

  it('the host drawing is untouched (nested whole)', () => {
    const plain = drawDiagram('sequence', hostOf('sequence'), 'light').svg;
    const h = nestedHost(draw([accessFlow()]))!;
    expect(plain).toContain(h.inner);
  });
});

describe('F5: sizes', () => {
  it('width is clamped to [200, 420]', () => {
    expect(only(draw([{ kind: 'flow', steps: [{ text: 'a' }, { text: 'b' }] }])).w).toBeCloseTo(
      200,
      1,
    );
    const wide = {
      kind: 'flow',
      steps: [{ text: 'a', note: 'W'.repeat(120) }, { text: 'b' }],
    };
    expect(only(draw([wide])).w).toBeCloseTo(420, 1);
  });

  it('a step is lines x 17 + 16 high; each further step adds its height and a 20 px arrow', () => {
    const p = { kind: 'flow', steps: [{ text: 'one' }, { text: 'two', note: 'a note' }] };
    const [a, b] = stepsOf(only(draw([p])));
    expect(a!.h).toBeCloseTo(17 + 16, 1);
    expect(b!.h).toBeCloseTo(34 + 16, 1);
    const two = only(draw([flow(2)])).h;
    const three = only(draw([flow(3)])).h;
    expect(three - two).toBeCloseTo(33 + 20, 1);
  });

  it('text of two lines and a note of two lines make a 4-line step, nothing cut', () => {
    const p = {
      kind: 'flow',
      steps: [{ text: `${W19} ${W19}`, note: `${W29} ${W29}` }, { text: 'b' }],
    };
    const svg = draw([p]);
    expect(stepsOf(only(svg))[0]!.h).toBeCloseTo(4 * 17 + 16, 1);
    expect(titlesOf(only(svg).html)).toEqual([]);
  });
});

describe('T6: cut step text and note', () => {
  const text = `${W19} ${W19} ${W19}`;
  const note = `${W29} ${W29} ${W29}`;
  const cutting = () => ({ kind: 'flow', steps: [{ text, note }, { text: 'short' }] });
  const fitting = () => ({
    kind: 'flow',
    steps: [{ text: `${W19} ${W19}`, note: `${W29} ${W29}` }, { text: 'short' }],
  });

  it('cut with an ellipsis, at most 2 lines each, the full text in a <title> tooltip', () => {
    const box = only(draw([cutting()]));
    const tips = titlesOf(box.html).join('\n');
    expect(tips).toContain(text);
    expect(tips).toContain(note);
    expect(titlesOf(box.html)).toHaveLength(2);
    expect(textOf(box.html)).toContain(cp(0x2026));
    expect(stepsOf(box)[0]!.h).toBeCloseTo(4 * 17 + 16, 1);
  });

  for (const kind of KINDS)
    it(`${kind}: one truncatedLabels each and a text-cut warning at the step path`, async () => {
      const fit = await t.drawn(kind, P(kind, [fitting()]));
      const cut = await t.drawn(kind, P(kind, [cutting()]));
      expect(cut.sc.stats.truncatedLabels - fit.sc.stats.truncatedLabels).toBe(2);
      const paths = async (p: unknown) => {
        const v = okContent(await t.validate(kind, P(kind, [p])));
        expect(v.valid).toBe(true);
        return (v.checks.items as any[])
          .filter((i) => i.code === 'text-cut')
          .map((i) => {
            expect(i.severity).toBe('warn');
            return i.path;
          })
          .sort();
      };
      expect(await paths(fitting())).toEqual([]);
      expect(await paths(cutting())).toEqual([
        'panels[0].steps[0].note',
        'panels[0].steps[0].text',
      ]);
    }, 180_000);
});

const step = (fn: (p: any) => void): any => {
  const p = flow(3, { title: 'Chain' });
  fn(p);
  return p;
};
const BAD: [string, any, string | RegExp, string][] = [
  ['no steps key', step((p) => delete p.steps), 'panels[0].steps', ''],
  ['steps not an array', step((p) => (p.steps = 'a')), 'panels[0].steps', ''],
  ['0 steps', flow(0), 'panels[0].steps', 'at least 2'],
  ['1 step', flow(1), 'panels[0].steps', 'at least 2'],
  ['9 steps', flow(9), 'panels[0].steps', 'at most 8'],
  [
    'unknown key in a step',
    step((p) => (p.steps[1].bogus = 1)),
    /^panels\[0\]\.steps\[1\](\.bogus)?$/,
    'bogus',
  ],
  ['items on a flow', step((p) => (p.items = ['a'])), /^panels\[0\](\.items)?$/, 'items'],
  ['step without text', step((p) => delete p.steps[0].text), 'panels[0].steps[0].text', ''],
  [
    'hostile step text',
    step((p) => (p.steps[0].text = `a${cp(0x202e)}b`)),
    'panels[0].steps[0].text',
    'must not contain control, bidi',
  ],
  [
    'hostile note',
    step((p) => (p.steps[2].note = `a${cp(0x200b)}b`)),
    'panels[0].steps[2].note',
    'must not contain control, bidi',
  ],
  [
    'hostile title',
    step((p) => (p.title = `a${cp(0x07)}b`)),
    'panels[0].title',
    'must not contain control, bidi',
  ],
  ['blank text', step((p) => (p.steps[0].text = '   ')), 'panels[0].steps[0].text', 'blank'],
  ['empty text', step((p) => (p.steps[0].text = '')), 'panels[0].steps[0].text', 'at least 1'],
  ['blank note', step((p) => (p.steps[0].note = '  ')), 'panels[0].steps[0].note', 'blank'],
  ['hex colour', step((p) => (p.steps[0].color = '#f00')), 'panels[0].steps[0].color', 'blue'],
  [
    'note of 121 code units',
    step((p) => (p.steps[1].note = 'x'.repeat(121))),
    'panels[0].steps[1].note',
    '120',
  ],
  [
    'text of 61 code units',
    step((p) => (p.steps[1].text = 'x'.repeat(61))),
    'panels[0].steps[1].text',
    '60',
  ],
  ['title of 61', step((p) => (p.title = 'x'.repeat(61))), 'panels[0].title', '60'],
  ['numbered not boolean', step((p) => (p.numbered = 'yes')), 'panels[0].numbered', ''],
  ['side top', step((p) => (p.side = 'top')), 'panels[0].side', 'bottom'],
  ['step a string', step((p) => (p.steps[0] = 'ask')), /^panels\[0\]\.steps\[0\]$/, ''],
  ['step null', step((p) => (p.steps[0] = null)), /^panels\[0\]\.steps\[0\]$/, ''],
  ['step an array', step((p) => (p.steps[0] = ['a'])), /^panels\[0\]\.steps\[0\]$/, ''],
];

const issueAt = (issues: any[], path: string | RegExp) =>
  issues.find((i) => (typeof path === 'string' ? i.path === path : path.test(i.path)));

describe('T4: F3 errors', () => {
  it('the control flows are valid: 2 and 8 steps, text 60, note 120, title 60', () => {
    for (const kind of KINDS)
      for (const p of [
        flow(2),
        flow(8),
        step((p) => {
          p.title = 'x'.repeat(60);
          p.steps[0] = { text: 'x'.repeat(60), note: 'y'.repeat(120), color: 'grey' };
        }),
      ])
        expect(validate(kind, P(kind, [p])).issues).toEqual([]);
  });

  it.each(BAD)('%s: an issue at the F3 path in every host', (_n, p, path, word) => {
    for (const kind of KINDS) {
      const v = validate(kind, P(kind, [p]));
      expect(v.valid, `${kind} accepted`).toBe(false);
      const hit = issueAt(v.issues, path);
      expect(hit, `${kind}: ${JSON.stringify(v.issues).slice(0, 400)}`).toBeTruthy();
      expect(`${hit.path} ${said(hit)}`).toContain(word);
      // the path must be a flow-specific one, not "unknown kind"
      expect(v.issues.map((i) => i.path)).not.toContain('panels[0].kind');
    }
  });

  for (const kind of KINDS)
    it(`${kind}: render_diagram refuses each with INVALID_INPUT at spec.<path>, nothing written`, async () => {
      await t.render(kind, hostOf(kind), { preview: false });
      const before = outCount(t.server.out);
      for (const [name, p, path, word] of BAD) {
        const r = await t.render(kind, P(kind, [p]), { preview: false });
        expect(r.isError, `${name} accepted`).toBe(true);
        expect(errorOf(r).code, name).toBe('INVALID_INPUT');
        const issues = errorOf(r).issues.map((i: any) => ({
          ...i,
          path: i.path.replace(/^spec\./, ''),
        }));
        const hit = issueAt(issues, path);
        expect(hit, `${name}: ${JSON.stringify(issues).slice(0, 300)}`).toBeTruthy();
        expect(`${hit.path} ${said(hit)}`, name).toContain(word);
      }
      expect(outCount(t.server.out)).toBe(before);
    }, 240_000);

  it('a step that is not a plain object (class instance, inherited keys) is refused at its path', () => {
    class Step {
      text = 'ask';
    }
    for (const bad of [new Step(), Object.create({ text: 'ask' }) as unknown]) {
      const spec = P('sequence', [{ kind: 'flow', steps: [bad, { text: 'b' }] }]);
      const v = validateCustomDiagram('sequence', spec) as any;
      expect(v.valid).toBe(false);
      expect(v.issues.map((i: any) => i.path)).toContain('panels[0].steps[0]');
    }
  });

  for (const key of ['__proto__', 'constructor', 'prototype'])
    it(`a ${key} key in a step is an unknown key`, () => {
      const s = JSON.parse(`{"text":"ask","${key}":{"note":"x"}}`);
      const v = validateCustomDiagram(
        'sequence',
        P('sequence', [{ kind: 'flow', steps: [{ text: 'b' }] }]),
      ) as any;
      expect(v.valid).toBe(false);
      const spec = withPanels(hostOf('sequence'), []);
      spec.panels = [{ kind: 'flow', steps: [{ text: 'b' }, s] }];
      const w = validateCustomDiagram('sequence', spec) as any;
      expect(w.valid).toBe(false);
      expect(JSON.stringify(w.issues)).toContain(key);
      expect(w.issues.some((i: any) => i.path.startsWith('panels[0].steps[1]'))).toBe(true);
    });
});

describe('T5: the E3 message lists all six kinds', () => {
  for (const kind of KINDS)
    it(`${kind}: an unknown kind`, () => {
      for (const bad of ['chart', 'Flow', 'flows', '', 7]) {
        const v = validate(kind, P(kind, [{ kind: bad, items: ['a'] }]));
        const hit = issueAt(v.issues, 'panels[0].kind');
        expect(hit, JSON.stringify(v.issues)).toBeTruthy();
        for (const name of SIX_KINDS) expect(said(hit)).toContain(name);
      }
    });
});

describe('T8: totals', () => {
  const flows = (n: number) => Array.from({ length: n }, () => flow(8));

  it('4 flows x 8 steps + 2 tables of 24 rows = 82 items: over 80', () => {
    const v = validate('sequence', P('sequence', [...flows(4), table(1, 24), table(1, 24)]));
    const hit = issueAt(v.issues, 'panels');
    expect(hit, JSON.stringify(v.issues).slice(0, 300)).toBeTruthy();
    expect(said(hit)).toContain('80 items');
  });
  it('exactly 80 items is accepted (each step counts 1)', () => {
    const v = validate('sequence', P('sequence', [...flows(4), table(1, 24), table(1, 22)]));
    expect(v.issues).toEqual([]);
    const over = validate('sequence', P('sequence', [...flows(4), table(1, 24), table(1, 23)]));
    expect(issueAt(over.issues, 'panels')).toBeTruthy();
  });

  /** 4 flows of 31 steps in all, exactly `16380 + extra` bytes of text and note. */
  const bytes = (extra: number): any[] => {
    const euro = cp(0x20ac);
    const full = { text: euro.repeat(60), note: euro.repeat(120) }; // 540 bytes
    const p = flows(4).map((f) => ({ ...f, steps: f.steps.map(() => ({ ...full })) }));
    p[3].steps.length = 7;
    p[3].steps[6] = { text: euro.repeat(60), note: 'a'.repeat(extra) };
    return p;
  };
  it('16,384 bytes of step text and note are accepted, 16,385 refused', () => {
    // 30 full steps = 16,200 bytes; the last step is 180 bytes of text + the note
    expect(validate('sequence', P('sequence', bytes(4))).issues).toEqual([]);
    const v = validate('sequence', P('sequence', bytes(5)));
    const hit = issueAt(v.issues, 'panels');
    expect(hit, JSON.stringify(v.issues).slice(0, 300)).toBeTruthy();
    expect(said(hit)).toContain('16384 bytes');
  });
  it('7 panels with flows among them: at most 6', () => {
    const v = validate('sequence', P('sequence', [...everyField(), flow(2), flow(2)]));
    expect(said(issueAt(v.issues, 'panels'))).toContain('6');
  });
});

describe('H3: flow determinism', () => {
  for (const kind of ['sequence', 'comparison-matrix'] as const)
    it(`${kind}: the same spec twice gives the same SVG bytes and a PNG of the same size`, async () => {
      const spec = P(kind, [accessFlow(), flow(8, { title: fitUnits('long title ', 60) })]);
      const a = drawDiagram(kind, spec, 'light').svg;
      expect(drawDiagram(kind, spec, 'light').svg).toBe(a);
      expect(await renderPng(a)).toEqual(await renderPng(a));
    }, 120_000);
});
