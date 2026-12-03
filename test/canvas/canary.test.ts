/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec text never reaches a check result (spec section 4: "No id, label, colour value, file name or other spec value
// appears in checks, warnings, stats or patch"): the CANARY spec of section 6 holds `zqx` in every id and `Zqx` plus the
// field name in every text field and fires the live rules. Run through both tools, full form and patch form, both themes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  allStrings,
  canary,
  canaryOps,
  codes,
  errorOf,
  okContent,
  oracle,
  openCanvas,
  plain,
  sortedFindings,
  sourceName,
  svgTexts,
  wellFormedChecks,
  type Canvas,
} from '../helpers/canvas.ts';

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

const CANARY_WORD = /zqx/i;
const noCanary = (v: unknown, what: string) => {
  for (const s of allStrings(v)) expect(s, what).not.toMatch(CANARY_WORD);
};

describe('CANARY through validate_diagram', () => {
  it('the spec-phase rules fire exactly as the rule table says, and no spec text is in the result', async () => {
    const spec = canary();
    const v = await cv.validate(spec);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
    const sc = v.structuredContent;
    expect(JSON.stringify(sc)).not.toMatch(CANARY_WORD);
    noCanary(sc.checks, 'checks');
    expect(wellFormedChecks(sc.checks, 100)).toEqual([]);
    expect(plain(sc.checks.items)).toEqual(sortedFindings(oracle(spec, 'light')));
    const c = new Set(codes(sc.checks));
    for (const code of [
      'canvas-overlap',
      'canvas-zone-overlap',
      'canvas-colour-unexplained',
      'canvas-legend-unused',
      'canvas-contrast',
      'canvas-line-contrast',
    ])
      expect(c.has(code), code).toBe(true);
    expect(sc.valid).toBe(false);
  });
  it('the overlap is reported by index only: boxes[1] related to boxes[0]', async () => {
    const v = { structuredContent: okContent(await cv.validate(canary())) };
    const it = v.structuredContent.checks.items.find((i: any) => i.code === 'canvas-overlap');
    expect(it.path).toBe('boxes[1]');
    expect(it.related).toEqual(['boxes[0]']);
  });
  it('the unexplained colours and the dashed style are reported by their paths, never by value', async () => {
    const v = { structuredContent: okContent(await cv.validate(canary())) };
    const paths = v.structuredContent.checks.items
      .filter((i: any) => i.code === 'canvas-colour-unexplained')
      .map((i: any) => i.path);
    expect(paths).toEqual(['boxes[0].color', 'boxes[1].color', 'edges[0].color', 'edges[1].style']);
  });
});

describe('CANARY through render_diagram, both themes', () => {
  for (const theme of ['light', 'dark'] as const)
    it(`${theme}: checks, warnings, stats and file names stay free of spec text`, async () => {
      const r = await cv.render(canary(), { preview: false, theme });
      expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 500)).toBeFalsy();
      const sc = r.structuredContent;
      noCanary(sc.checks, 'checks');
      noCanary(sc.stats, 'stats');
      for (const w of sc.warnings ?? []) expect(w).not.toMatch(CANARY_WORD);
      for (const f of sc.files) {
        expect(f.path.split('/').pop()).not.toMatch(CANARY_WORD);
        expect(f.path).not.toMatch(CANARY_WORD);
      }
      expect(wellFormedChecks(sc.checks, 10)).toEqual([]);
      expect(sc.checks.items.length).toBeGreaterThan(3);
      expect(sc.warnings ?? []).toContain(`${sc.checks.counts.error} check error(s): see checks`);
      expect(JSON.stringify(sc.checks)).not.toMatch(/#[0-9a-f]{6}/i); // no colour value either
      expect(JSON.stringify({ ...sc, files: undefined })).not.toMatch(CANARY_WORD);
    });
  it('the clipped body is reported by path (boxes[2].body) and counted, not quoted', async () => {
    const d = await cv.drawn(canary());
    expect(d.sc.checks.items.some((i: any) => i.path === 'boxes[2].body')).toBe(true);
    expect(d.sc.stats.truncatedLabels).toBeGreaterThanOrEqual(1);
  });
  it('the picture is drawn although there are check errors (the canary text is drawn, as text)', async () => {
    const d = await cv.drawn(canary());
    expect(d.svg.startsWith('<svg')).toBe(true);
    expect(d.png?.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(d.sc.stats).toMatchObject({ boxes: 3, edges: 2, rows: 2, columns: 2, zones: 2 });
    expect(svgTexts(d.svg).join('\n')).toContain('Zqx title');
  });
  it('the saved source name and the file stem hold no spec text; ids are not used for file names', async () => {
    const d = await cv.drawn(canary(), { name: 'canary-run' });
    for (const n of d.names) expect(n).toMatch(/^canary-run-canvas-[0-9a-f]{8,}\.(svg|png|json)$/);
  });
});

describe('CANARY as a patch', () => {
  // The base is the neutral twin of the canary: the same ids and structure, no canary text. The patch then sets every
  // element text field to its canary value (titles belong to no element id and cannot be patched).
  for (const theme of ['light', 'dark'] as const)
    it(`${theme}: set every text field; result checks, stats, patch and warnings stay free of spec text`, async () => {
      const neutral = await cv.drawn(canary('Plain'), { theme });
      noCanary(neutral.sc.checks, 'neutral checks');
      const r = await cv.patch(sourceName(neutral), canaryOps(), { theme });
      expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 500)).toBeFalsy();
      const sc = r.structuredContent;
      noCanary(sc.checks, 'checks');
      noCanary(sc.stats, 'stats');
      noCanary(sc.patch, 'patch');
      for (const w of sc.warnings ?? []) expect(w).not.toMatch(CANARY_WORD);
      for (const f of sc.files) expect(f.path).not.toMatch(CANARY_WORD);
      expect(sc.patch.applied).toBe(canaryOps().length);
      expect(Object.keys(sc.patch).sort()).toEqual(['applied', 'removedEdges']);
      expect(wellFormedChecks(sc.checks, 10)).toEqual([]);
      // the patched text is in the picture: the clipped body now fires
      expect(sc.checks.items.length).toBeGreaterThan(3);
    });
  it('a patch that only deletes the canary boxes and edges reports counts, never ids', async () => {
    const d = await cv.drawn(canary('Plain'));
    const r = await cv.patch(sourceName(d), [
      { op: 'delete', id: 'zqxb3' },
      { op: 'delete', id: 'zqxb2' },
    ]);
    expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 400)).toBeFalsy();
    const sc = r.structuredContent;
    expect(sc.patch).toEqual({ applied: 2, removedEdges: 2 });
    noCanary(sc.patch, 'patch');
    noCanary(sc.checks, 'checks');
    noCanary(sc.stats, 'stats');
  });
});

describe('CANARY ids in error results', () => {
  it('an op naming an unknown canary id is refused by index, without echoing the id or the fields', async () => {
    const d = await cv.drawn(canary('Plain'));
    const r = await cv.patch(sourceName(d), [
      { op: 'set', id: 'zqxnowhere', fields: { label: 'Zqx secret text' } },
    ]);
    expect(r.isError).toBe(true);
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    expect(errorOf(r).path).toBe('spec.ops[0].id');
    expect(JSON.stringify(r.structuredContent).toLowerCase()).not.toContain('zqxnowhere');
    expect(JSON.stringify(r.structuredContent).toLowerCase()).not.toContain('secret');
  });
});
