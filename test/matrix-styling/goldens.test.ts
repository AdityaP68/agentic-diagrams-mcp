/* eslint-disable @typescript-eslint/no-explicit-any */
// The new goldens of plan section 5 and the access-map acceptance fixture (spec section 5, ACCESS-MAP). The goldens
// stay red until created with `npm run snapshots:update -- --reason "matrix styling: ..."`; the fixture is task 4.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { expectGolden } from '../helpers/golden.ts';
import { renderPng } from '../helpers/m6.ts';
import {
  KIND,
  NO_FINDINGS,
  THEMES,
  distinctPairs,
  layoutProblems,
  loadChecks,
  loadLayout,
  okContent,
  openMatrix,
  parsed,
  styled,
} from '../helpers/matrix-styling.ts';

const ACCESS = join(
  resolve(import.meta.dirname, '../..'),
  'test/fixtures/comparison-matrix/access-map.json',
);
const accessMap = (): any => {
  expect(
    existsSync(ACCESS),
    'missing test/fixtures/comparison-matrix/access-map.json (task 4)',
  ).toBe(true);
  return JSON.parse(readFileSync(ACCESS, 'utf8'));
};

describe('matrix styling goldens', () => {
  for (const theme of THEMES)
    it(`STYLED (${theme})`, async () => {
      // the golden must hold the rich picture, never today's plain one
      expect(validateCustomDiagram(KIND, styled()).valid).toBe(true);
      const d = drawDiagram(KIND, styled(), theme);
      await renderPng(d.svg);
      expectGolden(`comparison-matrix.styled.${theme}.svg`, d.svg);
    });

  it('access map (light)', async () => {
    const d = drawDiagram(KIND, accessMap(), 'light');
    await renderPng(d.svg);
    expectGolden('comparison-matrix.access-map.light.svg', d.svg);
  });
});

describe('access-map acceptance', () => {
  it('has the shape of brief 14: roles in groups, systems in column groups, six values, pairs', () => {
    const s = accessMap();
    expect(validateCustomDiagram(KIND, s).valid).toBe(true);
    expect(s.rows.length).toBeGreaterThanOrEqual(14);
    expect(new Set(s.rows.map((r: any) => r.group).filter(Boolean)).size).toBeGreaterThanOrEqual(5);
    expect(s.columns.length).toBeGreaterThanOrEqual(12);
    expect(s.columnGroups.length).toBeGreaterThanOrEqual(3);
    const keys = s.values.map((v: any) => v.key);
    for (const k of ['V', 'M', 'C', 'J', 'X', 'S']) expect(keys).toContain(k);
    expect(distinctPairs(s)).toBeGreaterThanOrEqual(8);
  });

  it('has zero findings and keeps the layout rules', async () => {
    const p = parsed(accessMap());
    expect((await loadChecks())(p)).toEqual([]);
    const layoutMatrix = await loadLayout();
    for (const theme of THEMES)
      expect(layoutProblems(p, layoutMatrix(p, theme), theme)).toEqual([]);
  });

  it('draws in one render_diagram call', async () => {
    const spec = accessMap();
    const srv = await openMatrix();
    try {
      const r = await srv.drawn(spec, { preview: true });
      expect(r.sc.checks).toStrictEqual(NO_FINDINGS);
      expect(r.sc.stats.drawn).toBe(spec.rows.length * spec.columns.length + distinctPairs(spec));
      expect(r.png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(okContent(await srv.validate(spec)).valid).toBe(true);
    } finally {
      await srv.close();
    }
  }, 120_000);
});
