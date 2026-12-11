/* eslint-disable @typescript-eslint/no-explicit-any */
// Side panels, section 6 (A1-A3) and S1a/S1b: existing goldens of the three kinds are unchanged, `panels: []` draws the
// same bytes as no `panels`, the same spec draws the same bytes twice (also with reordered keys), and array order is
// drawing order. Kit kinds in-process; the process kind over the tool (its own worker path).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import {
  KIT,
  THEMES,
  accessRules,
  everyField,
  innerOf,
  modelExample,
  mxTall,
  mxWide,
  nestedHost,
  notes,
  openTools,
  panelBoxes,
  procSmall,
  purchase,
  reordered,
  repo,
  seqTall,
  seqWide,
  withPanels,
  type Tools,
} from '../helpers/side-panels.ts';

const golden = (name: string): string => readFileSync(join(repo, 'test/golden', name), 'utf8');
const fixture = (rel: string): any => JSON.parse(readFileSync(join(repo, rel), 'utf8'));

describe('A1: existing goldens are byte-identical (kit kinds, no panels)', () => {
  const cases: [string, string, () => any, 'light' | 'dark'][] = [
    [
      'sequence',
      'sequence.card-authorization.light.svg',
      () => fixture('test/fixtures/sequence/card-authorization.json'),
      'light',
    ],
    ['comparison-matrix', 'comparison-matrix.access-rules.light.svg', accessRules, 'light'],
    [
      'comparison-matrix',
      'comparison-matrix.access-map.light.svg',
      () => fixture('test/fixtures/comparison-matrix/access-map.json'),
      'light',
    ],
  ];
  it.each(cases)('%s: %s', (kind, name, spec, theme) => {
    expect(drawDiagram(kind, spec(), theme).svg).toBe(golden(name));
  });
});

describe('A2 / S1a: panels: [] draws the same bytes as no panels (kit kinds)', () => {
  const hosts: [string, () => any][] = [
    ['sequence', seqTall],
    ['sequence', seqWide],
    ['sequence', () => fixture('test/fixtures/sequence/card-authorization.json')],
    ['comparison-matrix', mxWide],
    ['comparison-matrix', mxTall],
    ['comparison-matrix', accessRules],
  ];
  for (const theme of THEMES)
    it.each(hosts)(`%s (${theme})`, (kind, spec) => {
      const a = drawDiagram(kind, spec(), theme);
      const b = drawDiagram(kind, withPanels(spec(), []), theme);
      expect(b.svg).toBe(a.svg);
      expect([b.width, b.height, b.drawn, b.truncatedLabels]).toEqual([
        a.width,
        a.height,
        a.drawn,
        a.truncatedLabels,
      ]);
    });
});

describe('S1b: panels never change the host drawing', () => {
  for (const kind of KIT)
    it(`${kind}: the nested host is the no-panels drawing, for any panels and sides`, () => {
      const hosts =
        kind === 'sequence' ? [seqTall(), seqWide()] : [mxWide(), mxTall(), accessRules()];
      for (const host of hosts)
        for (const panels of [
          [notes(1)],
          modelExample(),
          everyField().map((p: any) => ({ ...p, side: 'bottom' })),
        ]) {
          const plain = drawDiagram(kind, host, 'light');
          const d = drawDiagram(kind, withPanels(host, panels), 'light');
          expect(nestedHost(d.svg)?.inner).toBe(innerOf(plain.svg));
        }
    });
  it('a plain matrix with panels keeps its plain drawing (panels do not switch on the rich mode)', () => {
    const plain = drawDiagram('comparison-matrix', mxWide(), 'light');
    const d = drawDiagram(
      'comparison-matrix',
      withPanels(mxWide(), [{ kind: 'legend', items: [{ label: 'x', color: 'red' }] }]),
      'light',
    );
    expect(nestedHost(d.svg)?.inner).toBe(innerOf(plain.svg));
  });
});

describe('A3: determinism and order (kit kinds)', () => {
  for (const kind of KIT)
    for (const theme of THEMES) {
      const host = kind === 'sequence' ? seqTall() : mxWide();
      it(`${kind} (${theme}): same spec twice and with reordered keys, identical bytes`, () => {
        const spec = withPanels(host, everyField());
        const a = drawDiagram(kind, spec, theme);
        expect(drawDiagram(kind, spec, theme).svg).toBe(a.svg);
        expect(drawDiagram(kind, reordered(spec), theme).svg).toBe(a.svg);
      });
      it(`${kind} (${theme}): reversing the panels reverses their drawing order (nothing is sorted)`, () => {
        const panels = everyField();
        const a = drawDiagram(kind, withPanels(host, panels), theme);
        const b = drawDiagram(kind, withPanels(host, [...panels].reverse()), theme);
        expect(panelBoxes(a.svg).map((p) => p.kind)).toEqual(panels.map((p) => p.kind));
        expect(panelBoxes(b.svg).map((p) => p.kind)).toEqual(
          [...panels].reverse().map((p) => p.kind),
        );
        expect(b.svg).not.toBe(a.svg);
      });
    }
  it('items keep their array order (a reversed notes list reverses its text)', () => {
    const items = ['zulu', 'alpha', 'mike'];
    const a = panelBoxes(
      drawDiagram('sequence', withPanels(seqTall(), [{ kind: 'notes', items }]), 'light').svg,
    )[0]!;
    expect([...a.html.matchAll(/>(zulu|alpha|mike)</g)].map((m) => m[1])).toEqual(items);
  });
});

describe('process over the tool: A1, A2, S1b, A3', () => {
  let t: Tools;
  beforeAll(async () => {
    t = await openTools();
  }, 60_000);
  afterAll(async () => t?.close());

  for (const theme of THEMES)
    it(`A1: process.purchase.${theme}.svg unchanged`, async () => {
      const d = await t.drawn('process', purchase(), { theme });
      expect(d.svg).toBe(golden(`process.purchase.${theme}.svg`));
    }, 120_000);

  for (const theme of THEMES)
    for (const [name, spec] of [
      ['PURCHASE', purchase],
      ['small', procSmall],
    ] as const)
      it(`A2: ${name} (${theme}) panels: [] draws the same SVG as no panels`, async () => {
        const a = await t.drawn('process', spec(), { theme });
        const b = await t.drawn('process', withPanels(spec(), []), { theme });
        expect(b.svg).toBe(a.svg);
        expect(b.sc.stats.width).toBe(a.sc.stats.width);
        expect(b.sc.checks).toEqual(a.sc.checks);
      }, 120_000);

  it('S1b: the process host is nested untouched and its checks are the same with panels', async () => {
    const a = await t.drawn('process', purchase());
    const b = await t.drawn('process', withPanels(purchase(), everyField()));
    expect(nestedHost(b.svg)?.inner).toBe(innerOf(a.svg));
    expect(b.sc.checks).toEqual(a.sc.checks);
    expect(panelBoxes(b.svg).map((p) => p.kind)).toEqual(everyField().map((p) => p.kind));
  }, 120_000);

  it('A3: same process with panels twice and with reordered keys: identical SVG and PNG; reversed panels reverse', async () => {
    const spec = withPanels(procSmall(), everyField());
    const a = await t.drawn('process', spec);
    for (const b of [await t.drawn('process', spec), await t.drawn('process', reordered(spec))]) {
      expect(b.svg).toBe(a.svg);
      expect(b.png!.equals(a.png!)).toBe(true);
    }
    const r = await t.drawn('process', withPanels(procSmall(), [...everyField()].reverse()));
    expect(panelBoxes(r.svg).map((p) => p.kind)).toEqual(
      [...everyField()].reverse().map((p) => p.kind),
    );
  }, 120_000);
});
