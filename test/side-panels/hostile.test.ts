/* eslint-disable @typescript-eslint/no-explicit-any */
// Side panels, H1 (and D9): panel text at its maximum length made of markup characters, `]]>`, `-->`, `<script>` or
// astral characters gives a well-formed SVG (resvg renders it), no `<script` element, no raw `&`, no lone surrogate and
// no panel text in an attribute value, in every kind and both themes. Rejected characters (H2) are in schema.test.ts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { PNG_SIG } from '../helpers/draw.ts';
import { renderPng } from '../helpers/m6.ts';
import {
  KIT,
  NASTY,
  RAW_AMP,
  THEMES,
  attrValues,
  hasLoneSurrogate,
  hostOf,
  hostilePanels,
  openTools,
  panelBoxes,
  textsOf,
  titlesOf,
  validate,
  withPanels,
  type Tools,
} from '../helpers/side-panels.ts';

/** Problems of a drawn SVG holding hostile panels made of `unit` (empty = kept). */
function hostileProblems(svg: string, unit: string): string[] {
  const bad: string[] = [];
  if (/<script/i.test(svg)) bad.push('a <script element');
  if (RAW_AMP.test(svg)) bad.push('a raw &');
  if (hasLoneSurrogate(svg)) bad.push('a lone surrogate');
  if (svg.includes(']]>')) bad.push('a raw ]]>');
  if (/<!--/.test(svg) || svg.includes('-->')) bad.push('a comment marker');
  const boxes = panelBoxes(svg);
  if (boxes.length !== 5) bad.push(`${boxes.length} panels drawn`);
  const long = unit.repeat(4);
  for (const v of attrValues(svg))
    if (v.includes(long)) bad.push(`panel text in an attribute: ${v.slice(0, 60)}`);
  const seen = boxes.flatMap((b) => [...textsOf(b.html), ...titlesOf(b.html)]).join('');
  if (!seen.includes(unit)) bad.push('the hostile text is not drawn at all');
  return bad;
}

describe('H1 preconditions', () => {
  for (const [name, unit] of NASTY)
    it(`${name}: the hostile panels are valid (at every cap, within the totals)`, () => {
      for (const kind of ['sequence', 'comparison-matrix', 'process'])
        expect(validate(kind, withPanels(hostOf(kind as any), hostilePanels(unit))).issues).toEqual(
          [],
        );
    });
});

describe('H1: kit kinds in-process', () => {
  for (const kind of KIT)
    for (const theme of THEMES)
      for (const [name, unit] of NASTY)
        it(`${kind} (${theme}), ${name}: well-formed SVG and a PNG through resvg`, async () => {
          const d = drawDiagram(kind, withPanels(hostOf(kind), hostilePanels(unit)), theme);
          expect(hostileProblems(d.svg, unit)).toEqual([]);
          const png = await renderPng(d.svg);
          expect([png.width, png.height]).toEqual([d.width, d.height]);
          expect(d.truncatedLabels, 'texts at their caps are cut').toBeGreaterThan(0);
        }, 60_000);
});

describe('H1: process over the tool (worker path), and every kind through render_diagram', () => {
  let t: Tools;
  beforeAll(async () => {
    t = await openTools();
  }, 60_000);
  afterAll(async () => t?.close());

  for (const theme of THEMES)
    for (const [name, unit] of NASTY)
      it(`process (${theme}), ${name}: well-formed SVG, a PNG, text out of stats and checks`, async () => {
        const d = await t.drawn('process', withPanels(hostOf('process'), hostilePanels(unit)), {
          theme,
        });
        expect(hostileProblems(d.svg, unit)).toEqual([]);
        await renderPng(d.svg);
        expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
        const meta = JSON.stringify({
          stats: d.sc.stats,
          checks: d.sc.checks,
          warnings: d.sc.warnings,
        });
        expect(meta).not.toContain(unit);
      }, 120_000);

  for (const kind of KIT)
    it(`${kind}: the tool draws the hostile panels too (light), PNG signature, no panel text in stats or checks`, async () => {
      const unit = '<script>';
      const d = await t.drawn(kind, withPanels(hostOf(kind), hostilePanels(unit)));
      expect(hostileProblems(d.svg, unit)).toEqual([]);
      expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
      expect(JSON.stringify({ stats: d.sc.stats, checks: d.sc.checks })).not.toContain('script');
    }, 120_000);
});
