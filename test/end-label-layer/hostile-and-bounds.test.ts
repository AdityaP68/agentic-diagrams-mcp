/* eslint-disable @typescript-eslint/no-explicit-any */
// Hostile labels, work bounds and determinism of the end label layer (spec: docs/knowledge/spec/end-label-layer.md
// sections 4 and 5, tests T9, T10 and T11).
import { XMLValidator } from 'fast-xml-parser';
import { describe, expect, it } from 'vitest';
import { PNG_SIG, cp, hostileCodePoints } from '../helpers/draw.ts';
import {
  ENGINES,
  boxProblems,
  draw,
  fkEdge,
  hub,
  labelProblems,
  labelsOf,
  layersOf,
  parallel,
  sheet,
} from '../helpers/end-label-layer.ts';
import { renderPng } from '../helpers/m6.ts';

/** Sixteen hostile end labels: every one keeps a visible letter so none cleans to nothing. */
const HOSTILE: string[] = [
  `a${cp(0x01)}b`,
  `a${cp(0x1f)}b`,
  `a${cp(0x7f)}b`,
  `a${cp(0x202e)}b`,
  `a${cp(0x2066)}b`,
  `a${cp(0x200b)}b`,
  `a${cp(0xfeff)}b`,
  `a${cp(0x2028)}b${cp(0x2029)}c`,
  ']]>',
  '-->',
  '<script>',
  '&amp;&',
  '"q" \'s\'',
  'W'.repeat(24),
  'W'.repeat(24),
  '<![CDATA[x]]>',
];

describe.each(ENGINES)('T9: hostile end labels (%s)', (engine) => {
  const graph = () => {
    const g = hub();
    g.edges.forEach((e: any, i: number) => {
      e.draw.endLabels = { head: HOSTILE[2 * i], tail: HOSTILE[2 * i + 1] };
    });
    return g;
  };

  it('the SVG is well-formed, escaped and free of control and bidi characters; every label is drawn', async () => {
    const d = await draw(graph(), engine, { format: 'both' });
    expect(XMLValidator.validate(d.svg)).toBe(true);
    expect(hostileCodePoints(d.svg, true)).toEqual([]);
    expect(d.svg).not.toContain('<script');
    expect(d.svg).not.toContain(']]>');
    expect(d.svg).not.toContain('<![CDATA[');
    expect(d.svg).not.toContain('-->');
    const labels = labelsOf(d.svg);
    expect(labels).toHaveLength(16);
    for (const l of labels) {
      expect(l.text.length, `${l.end} label is drawn with text`).toBeGreaterThan(0);
      expect(Array.from(l.text).length).toBeLessThanOrEqual(24);
      expect(Number.isFinite(l.x) && Number.isFinite(l.y)).toBe(true);
      expect(hostileCodePoints(l.text, true)).toEqual([]);
    }
    // the two 24 x W labels are never cut or shrunk by the placement
    expect(labels.filter((l) => l.text === 'W'.repeat(24))).toHaveLength(2);
    // wide labels may carry a mark; the marks are still true
    expect(labelProblems(d.svg)).toEqual([]);
    for (const l of labels) expect([undefined, 'box', 'label']).toContain(l.crowded);
    // a PNG is written and resvg (the strict XML reader) accepts the SVG
    expect(d.png).toBeDefined();
    expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    await renderPng(d.svg);
    expect(layersOf(d.svg)).toHaveLength(1);
  }, 180_000);

  it('hostile texts on the sheet, a loop and parallel edges also render and keep their count', async () => {
    const g = parallel(3);
    g.edges.push(fkEdge('a', 'a', 9, {}, { head: HOSTILE[8], tail: HOSTILE[13] }));
    g.edges.forEach((e: any, i: number) => {
      if (i < 3) e.draw.endLabels = { head: HOSTILE[i], tail: HOSTILE[10 + i] };
    });
    const d = await draw(g, engine, { format: 'both' });
    expect(XMLValidator.validate(d.svg)).toBe(true);
    expect(labelsOf(d.svg)).toHaveLength(8);
    expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    await renderPng(d.svg);
  }, 180_000);

  it('the hostile picture is deterministic', async () => {
    const [a, b] = [await draw(graph(), engine), await draw(graph(), engine)];
    expect(b.svg).toBe(a.svg);
  }, 180_000);
});

describe('T10: bounds', () => {
  it('300 parallel edges a->b with both labels (ELK): rendered in time, all 600 labels, none unchecked, same bytes twice', async () => {
    const g = parallel(300);
    const t0 = Date.now();
    const a = await draw(g, 'elk', { format: 'both' });
    const first = Date.now() - t0;
    const b = await draw(parallel(300), 'elk', { format: 'both' });
    expect(first).toBeLessThan(120_000);
    expect(a.result.stats.durationMs).toBeLessThan(120_000);
    const labels = labelsOf(a.svg);
    expect(labels).toHaveLength(600);
    expect(labels.filter((l) => l.crowded === 'unchecked')).toEqual([]);
    for (const l of labels) expect([undefined, 'box', 'label']).toContain(l.crowded);
    expect(b.svg).toBe(a.svg);
    expect(Buffer.compare(b.png!, a.png!)).toBe(0);
    expect(labelProblems(a.svg)).toEqual([]);
    expect(layersOf(a.svg)).toHaveLength(1);
  }, 400_000);
});

describe.each(ENGINES)('T11: determinism and theme independence (%s)', (engine) => {
  it.each([
    { name: 'hub', make: () => hub() },
    { name: 'sheet', make: () => sheet() },
  ])(
    '$name twice: identical SVG and PNG bytes',
    async ({ make }) => {
      const [a, b] = [
        await draw(make(), engine, { format: 'both' }),
        await draw(make(), engine, { format: 'both' }),
      ];
      expect(b.svg).toBe(a.svg);
      expect(Buffer.compare(b.png!, a.png!)).toBe(0);
    },
    180_000,
  );

  it.each([
    { name: 'hub', make: () => hub() },
    { name: 'sheet', make: () => sheet() },
  ])(
    '$name light vs dark: same x, y and data-crowded; only colours differ',
    async ({ make }) => {
      const light = await draw(make(), engine, { theme: 'light' });
      const dark = await draw(make(), engine, { theme: 'dark' });
      const pos = (svg: string) => labelsOf(svg).map((l) => [l.end, l.text, l.x, l.y, l.crowded]);
      expect(pos(dark.svg)).toEqual(pos(light.svg));
      expect(labelsOf(light.svg).length).toBeGreaterThan(0);
      expect(dark.svg).not.toBe(light.svg);
    },
    180_000,
  );
});

describe('T11: ELK classic vs line', () => {
  it.each([
    { name: 'hub', make: () => hub() },
    { name: 'sheet', make: () => sheet() },
  ])(
    '$name: each picture passes the box checks (font sizes differ)',
    async ({ make }) => {
      const classic = await draw(make(), 'elk', {}, 'classic');
      const line = await draw(make(), 'elk', {}, 'line');
      expect(labelsOf(classic.svg).length).toBeGreaterThan(0);
      expect(labelsOf(line.svg)).toHaveLength(labelsOf(classic.svg).length);
      expect(boxProblems(classic.svg)).toEqual([]);
      expect(boxProblems(line.svg)).toEqual([]);
      expect(labelProblems(line.svg)).toEqual([]);
    },
    180_000,
  );
});
