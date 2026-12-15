/* eslint-disable @typescript-eslint/no-explicit-any */
// Hostile input and the dark theme across the new panel hosts (contract section 4: H1; tests T26 and T28).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { renderIn, small } from '../helpers/draw.ts';
import { base, openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';
import { renderPng } from '../helpers/m6.ts';
import {
  CANVAS_COLOURS,
  NASTY,
  RAW_AMP,
  REJECTED,
  attrValues,
  fitUnits,
  hasLoneSurrogate,
  hostilePanels,
  hostOf,
  openTools,
  panelBoxes,
  panelsGroup,
  procSmall,
  said,
  textsOf,
  validate,
  withPanels,
  type Tools,
} from '../helpers/side-panels.ts';
import {
  accessFlow,
  outCount,
  stepsOf,
  withDrawPanels,
} from '../helpers/panels-for-lifecycle-and-graph.ts';

let t: Tools;
let lc: Lifecycle;
beforeAll(async () => {
  [t, lc] = await Promise.all([openTools(), openLifecycle()]);
}, 60_000);
afterAll(async () => {
  await t?.close();
  await lc?.close();
});

const COLOURS = ['blue', 'green', 'red', 'orange', 'purple', 'teal', 'grey'] as const;
/** A flow with every text at its cap, made of `unit`. */
const hostileFlow = (unit: string): any => ({
  kind: 'flow',
  title: fitUnits(unit, 60),
  numbered: true,
  steps: Array.from({ length: 8 }, (_, i) => ({
    text: fitUnits(unit, 60),
    note: fitUnits(unit, 120),
    color: COLOURS[i % COLOURS.length],
  })),
});
/** The five kinds at their caps and the flow: six panels. */
const allSix = (unit: string): any[] => [...hostilePanels(unit), hostileFlow(unit)];

/** H1 on a drawn SVG: panel markup only (the engines write their own comments). */
function expectSafe(svg: string, unit: string, label: string): void {
  expect(svg, label).not.toMatch(/<script/i);
  expect(hasLoneSurrogate(svg), `${label}: lone surrogate`).toBe(false);
  const panels = panelsGroup(svg);
  expect(panels, `${label}: no panels`).toBeTruthy();
  for (const bad of [']]>', '-->', '<!--'])
    expect(panels!.html, `${label}: ${bad}`).not.toContain(bad);
  expect(RAW_AMP.test(panels!.html), `${label}: raw &`).toBe(false);
  // panel text never appears in an attribute value
  for (const v of attrValues(panels!.html))
    expect(
      v.includes('<script') || v.includes(']]>'),
      `${label}: attribute ${v.slice(0, 40)}`,
    ).toBe(false);
  expect(panelBoxes(svg), label).toHaveLength(6);
  expect(textsOf(panels!.html).length, label).toBeGreaterThan(0);
  void unit;
}

describe('T26: the markup characters and astral text at every cap', () => {
  for (const [name, unit] of NASTY)
    for (const theme of ['light', 'dark'] as const) {
      it(`${name}, ${theme}: flow in sequence and comparison-matrix`, async () => {
        for (const kind of ['sequence', 'comparison-matrix'] as const) {
          const svg = drawDiagram(kind, withPanels(hostOf(kind), allSix(unit)), theme).svg;
          expectSafe(svg, unit, kind);
          expect(svg).not.toMatch(/\]\]>|-->|<!--/);
          await renderPng(svg);
        }
      }, 120_000);

      it(`${name}, ${theme}: flow in process and lifecycle panels`, async () => {
        const proc = await t.drawn('process', withPanels(procSmall(), allSix(unit)), { theme });
        expectSafe(proc.svg, unit, 'process');
        expect(proc.png).toBeDefined();
        const life = await lc.drawn(withPanels(base(), allSix(unit)), { theme });
        expectSafe(life.svg, unit, 'lifecycle');
        expect(life.png).toBeDefined();
        expect(life.sc.stats.panels).toBe(6);
        // the saved IR keeps the text as given (a file, not markup)
        expect(life.ir.draw.panels[5].steps[0].text).toBe(fitUnits(unit, 60));
      }, 240_000);

      it(`${name}, ${theme}: Graph IR panels through both engines`, async () => {
        for (const engine of ['elk', 'graphviz'] as const) {
          const d = await renderIn(withDrawPanels(allSix(unit)), { engine, theme });
          expectSafe(d.svg, unit, engine);
          expect(d.png, engine).toBeDefined();
          await renderPng(d.svg);
        }
      }, 240_000);
    }
});

describe('T26: rejected characters in a flow are INVALID_INPUT in every host', () => {
  const fields: [string, (p: any, v: string) => void][] = [
    ['panels[0].title', (p, v) => (p.title = v)],
    ['panels[0].steps[0].text', (p, v) => (p.steps[0].text = v)],
    ['panels[0].steps[1].note', (p, v) => (p.steps[1].note = v)],
  ];
  const flowWith = (set: (p: any, v: string) => void, v: string): any => {
    const p = accessFlow();
    set(p, `a${v}b`);
    return p;
  };
  for (const [name, ch] of REJECTED)
    it(`${name}: refused at the field in sequence, matrix, process, lifecycle and the IR`, () => {
      for (const [path, set] of fields) {
        const panels = [flowWith(set, ch)];
        for (const kind of ['sequence', 'comparison-matrix', 'process'] as const) {
          const v = validate(kind, withPanels(hostOf(kind), panels));
          expect(v.valid, `${kind} ${path}`).toBe(false);
          expect(
            v.issues.some((i) => i.path === path),
            `${kind} ${path}`,
          ).toBe(true);
        }
        const l = validate('lifecycle', withPanels(base(), panels));
        expect(
          l.issues.some((i) => i.path === path),
          `lifecycle ${path}`,
        ).toBe(true);
        const g = GraphSchema.safeParse(withDrawPanels(panels));
        expect(g.success, `IR ${path}`).toBe(false);
        if (!g.success)
          expect(g.error.issues.map((i) => i.path.join('.'))).toContain(
            `draw.${path.replace(/\[(\d+)\]/g, '.$1')}`,
          );
      }
    });

  it('a refused hostile panel writes nothing (tools)', async () => {
    const bad = [flowWith(fields[1]![1], REJECTED[0]![1])];
    const count = () => outCount(t.server.out) + outCount(lc.server.out);
    const before = count();
    for (const r of [
      await t.render('sequence', withPanels(hostOf('sequence'), bad), { preview: false }),
      await t.render('process', withPanels(procSmall(), bad), { preview: false }),
      await lc.render(withPanels(base(), bad), { preview: false }),
    ])
      expect(r.isError).toBe(true);
    expect(count()).toBe(before);
  }, 120_000);

  it('prototype keys in a flow panel are unknown keys in every host', () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const panel = JSON.parse(`{"kind":"flow","steps":[{"text":"a"},{"text":"b"}],"${key}":{}}`);
      for (const spec of [withPanels(hostOf('sequence'), [panel]), withPanels(base(), [panel])]) {
        const kind = spec.participants ? 'sequence' : 'lifecycle';
        const v = validate(kind, spec);
        expect(v.valid, `${kind} ${key}`).toBe(false);
        expect(v.issues.map(said).join(' ')).toContain(key);
      }
      expect(GraphSchema.safeParse(small({ draw: { panels: [panel] } })).success, key).toBe(false);
    }
  });
});

describe('T28: dark theme, same structure and dark swatches', () => {
  const geometry = (svg: string) =>
    panelBoxes(svg).map((b) => ({
      kind: b.kind,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      steps: stepsOf(b).map((s) => [s.x, s.y, s.w, s.h]),
    }));
  const swatches = (svg: string) => {
    const flowBox = panelBoxes(svg).find((b) => b.kind === 'flow')!;
    const steps = stepsOf(flowBox);
    return { blue: steps[1]!.rectTag, green: steps[3]!.rectTag };
  };
  const low = (s: string | undefined) => (s ?? '').toLowerCase();
  const fillOf = (tag: string) => low(/\sfill="([^"]*)"/.exec(tag)?.[1]);

  const expectDark = (light: string, dark: string, label: string): void => {
    expect(geometry(dark), label).toEqual(geometry(light));
    const d = swatches(dark);
    expect(fillOf(d.blue), label).toBe(low(CANVAS_COLOURS.blue.dark.fill));
    expect(fillOf(d.green), label).toBe(low(CANVAS_COLOURS.green.dark.fill));
    expect(fillOf(swatches(light).blue), label).toBe(low(CANVAS_COLOURS.blue.light.fill));
    expect(fillOf(d.blue)).not.toBe(fillOf(swatches(light).blue));
  };

  it('a flow in the kit hosts', () => {
    for (const kind of ['sequence', 'comparison-matrix'] as const) {
      const spec = withPanels(hostOf(kind), [accessFlow()]);
      expectDark(drawDiagram(kind, spec, 'light').svg, drawDiagram(kind, spec, 'dark').svg, kind);
    }
  });

  it('lifecycle panels (a flow beside the host)', async () => {
    const spec = withPanels(base(), [accessFlow()]);
    const [l, d] = [
      await lc.drawn(spec, { theme: 'light' }),
      await lc.drawn(spec, { theme: 'dark' }),
    ];
    expectDark(l.svg, d.svg, 'lifecycle');
  }, 240_000);

  it('Graph IR panels, both engines', async () => {
    for (const engine of ['elk', 'graphviz'] as const) {
      const raw = withDrawPanels([accessFlow()], { legend: 'none' });
      const [l, d] = [
        await renderIn(raw, { engine, theme: 'light' }),
        await renderIn(raw, { engine, theme: 'dark' }),
      ];
      expectDark(l.svg, d.svg, engine);
    }
  }, 240_000);

  it('a process flow panel', async () => {
    const spec = withPanels(procSmall(), [accessFlow()]);
    const [l, d] = [
      await t.drawn('process', spec, { theme: 'light' }),
      await t.drawn('process', spec, { theme: 'dark' }),
    ];
    expectDark(l.svg, d.svg, 'process');
  }, 240_000);
});
