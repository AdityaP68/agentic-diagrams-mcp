/* eslint-disable @typescript-eslint/no-explicit-any */
// Lifecycle `panels`, carried into the lowered IR as `draw.panels` (contract section 3: LC1-LC5; tests T22-T25).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callTool } from '../helpers/draw.ts';
import { base, errorOf, type Lifecycle, openLifecycle } from '../helpers/lifecycle.ts';
import {
  accessFlow,
  clone,
  flow,
  outCount,
  readable,
  repo,
  transferPanels,
} from '../helpers/panels-for-lifecycle-and-graph.ts';
import {
  cp,
  everyField,
  innerOf,
  nestedHost,
  notes,
  panelBoxes,
  placementProblems,
  rootTag,
  table,
} from '../helpers/side-panels.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const golden = (name: string): string => readFileSync(join(repo, 'test/golden', name), 'utf8');
const withPanels = (spec: any, panels: unknown): any => ({ ...clone(spec), panels });
const stripIr = (ir: any): any => {
  const c = clone(ir);
  delete c.draw.panels;
  return c;
};

describe('T22: the transfer lifecycle with panels', () => {
  it('the fixture is transfer-readable plus a numbered rules panel and a keyvalue panel', () => {
    const s = transferPanels();
    const { panels, ...rest } = s;
    expect(rest).toStrictEqual(readable());
    expect(panels.map((p: any) => p.kind)).toEqual(['notes', 'keyvalue']);
    expect(panels[0]).toMatchObject({ numbered: true });
    expect(panels[0].items).toHaveLength(5);
    expect(panels[1].items).toHaveLength(4);
    expect(panels[1].items.every((i: any) => typeof i.color === 'string')).toBe(true);
    for (const p of panels) expect(p.side).toBeUndefined();
  });

  for (const theme of ['light', 'dark'] as const)
    it(`${theme}: panels on the right of a tall host, stats and checks`, async () => {
      const spec = transferPanels();
      const [d, plain] = [await lc.drawn(spec, { theme }), await lc.drawn(readable(), { theme })];
      const host = nestedHost(d.svg)!;
      expect(host, 'no <svg class="panels-host">').toBeTruthy();
      expect(host.height).toBeGreaterThan(host.width / 2);
      expect(host.inner).toBe(innerOf(plain.svg));
      expect(placementProblems(d.svg, spec.panels)).toEqual([]);
      for (const b of panelBoxes(d.svg)) expect(b.x).toBeCloseTo(host.width + 8, 1);
      expect(panelBoxes(d.svg).map((b) => b.kind)).toEqual(['notes', 'keyvalue']);
      // LC5
      const root = rootTag(d.svg);
      expect([d.sc.stats.width, d.sc.stats.height]).toEqual([root.width, root.height]);
      expect(d.sc.stats.panels).toBe(2);
      expect(Object.hasOwn(plain.sc.stats, 'panels')).toBe(false);
      for (const k of ['states', 'finals', 'choices', 'transitions', 'jumps', 'spine'])
        expect(d.sc.stats[k], k).toEqual(plain.sc.stats[k]);
      expect(Object.keys(d.sc.stats).sort()).toEqual(
        [...Object.keys(plain.sc.stats), 'panels'].sort(),
      );
      expect(d.sc.stats.pngWidth).toBe(root.width);
      expect(d.sc.stats.pngHeight).toBe(root.height);
      // LC4: nothing of the checks, spine, copies or jumps moves
      expect(d.sc.checks).toStrictEqual(plain.sc.checks);
      expect(d.sc.warnings).toEqual(plain.sc.warnings);
    }, 240_000);

  it('validate_diagram: the same result with and without panels, no text-cut', async () => {
    const a = await lc.validate(readable());
    const b = await lc.validate(transferPanels());
    expect(b.isError, JSON.stringify(b.structuredContent).slice(0, 300)).toBeFalsy();
    expect(b.structuredContent).toStrictEqual(a.structuredContent);
    const cut = await lc.validate(withPanels(base(), [notes(1, { items: ['W'.repeat(200)] })]));
    expect(JSON.stringify(cut.structuredContent)).not.toContain('text-cut');
    expect(cut.structuredContent.valid).toBe(true);
  }, 120_000);

  it('lifecycle draw.notes stays the bottom list: notes and a notes panel together', async () => {
    const spec = withPanels(readable(), [notes(2, { numbered: true })]);
    const d = await lc.drawn(spec);
    expect(d.ir.draw.notes).toEqual(readable().notes);
    expect(panelBoxes(d.svg)).toHaveLength(1);
  }, 240_000);

  it('truncatedLabels includes panel cuts, one per cut text', async () => {
    const a = await lc.drawn(withPanels(base(), [notes(2)]));
    const b = await lc.drawn(
      withPanels(base(), [notes(2, { title: 'W'.repeat(60), items: ['W'.repeat(200), 'ok'] })]),
    );
    expect(b.sc.stats.truncatedLabels - a.sc.stats.truncatedLabels).toBe(2);
  }, 240_000);

  it('a flow panel and a table panel are accepted like any panel', async () => {
    const d = await lc.drawn(withPanels(base(), [accessFlow(), table(2, 3)]));
    expect(d.sc.stats.panels).toBe(2);
    expect(panelBoxes(d.svg).map((b) => b.kind)).toEqual(['flow', 'table']);
  }, 240_000);
});

describe('T23, LC2: no panels or panels: [] is today', () => {
  for (const theme of ['light', 'dark'] as const)
    it(`${theme}: SVG, saved IR, file names and PNG are the same with panels: [] and without the key`, async () => {
      const a = await lc.drawn(readable(), { theme });
      const b = await lc.drawn(withPanels(readable(), []), { theme });
      expect(b.svg).toBe(a.svg);
      expect(b.irText).toBe(a.irText);
      expect(b.names).toEqual(a.names);
      expect(b.png!.equals(a.png!)).toBe(true);
      expect(Object.hasOwn(b.sc.stats, 'panels')).toBe(false);
      expect(Object.keys(b.ir.draw)).not.toContain('panels');
      expect(b.svg).not.toContain('panels-host');
    }, 240_000);

  it('they are byte-identical to the readable goldens and to the file names recorded before this item', async () => {
    const light = await lc.drawn(readable(), { theme: 'light' });
    expect(light.svg).toBe(golden('lifecycle.transfer.readable.light.svg'));
    expect(light.irText).toBe(golden('lifecycle.transfer.readable.ir.json'));
    expect(light.names).toEqual([
      'lifecycle-f67629c227cc.json',
      'lifecycle-f67629c227cc.png',
      'lifecycle-f67629c227cc.svg',
    ]);
    const dark = await lc.drawn(readable(), { theme: 'dark' });
    expect(dark.names).toEqual([
      'lifecycle-8d5144df1ed6.json',
      'lifecycle-8d5144df1ed6.png',
      'lifecycle-8d5144df1ed6.svg',
    ]);
  }, 240_000);

  it('non-empty panels give other file names', async () => {
    const a = await lc.drawn(readable());
    const b = await lc.drawn(transferPanels());
    expect(b.names).not.toEqual(a.names);
  }, 240_000);
});

describe('T24, LC2, LC3: the lowered IR and the saved IR redraw', () => {
  it('draw.panels equals the spec panels, is the last key of draw, and nothing else in the IR moves', async () => {
    const spec = transferPanels();
    const d = await lc.drawn(spec);
    const plain = await lc.drawn(readable());
    expect(d.ir.draw.panels).toStrictEqual(spec.panels);
    expect(Object.keys(d.ir.draw).at(-1)).toBe('panels');
    expect(stripIr(d.ir)).toStrictEqual(plain.ir);
  }, 240_000);

  for (const theme of ['light', 'dark'] as const)
    it(`${theme}: the saved IR given to render_graph with the same options draws the same SVG bytes`, async () => {
      const d = await lc.drawn(transferPanels(), { theme });
      const g = await callTool(
        lc.server,
        'render_graph',
        { graph: d.ir, engine: 'elk', rankdir: 'TB', theme, format: 'both', preview: false },
        240_000,
      );
      expect(g.isError, JSON.stringify(g.structuredContent).slice(0, 300)).toBeFalsy();
      const svg = readFileSync(
        g.structuredContent.files.find((f: any) => f.kind === 'svg').path,
        'utf8',
      );
      expect(svg).toBe(d.svg);
      const png = readFileSync(g.structuredContent.files.find((f: any) => f.kind === 'png').path);
      expect(png.equals(d.png!)).toBe(true);
    }, 240_000);

  it('the saved IR passes validate_diagram kind graph', async () => {
    const d = await lc.drawn(transferPanels());
    const v = await callTool(lc.server, 'validate_diagram', { kind: 'graph', source: d.ir });
    expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 300)).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
  }, 120_000);
});

describe('T25, LC1: errors', () => {
  const cases: [string, unknown, string, string][] = [
    ['panels not an array', { a: 1 }, 'panels', 'array'],
    ['7 panels', Array.from({ length: 7 }, () => notes(1)), 'panels', '6'],
    ['unknown kind', [notes(1), { kind: 'chart', items: ['a'] }], 'panels[1].kind', 'flow'],
    ['flow with one step', [flow(1)], 'panels[0].steps', 'at least 2'],
    [
      'table with a short row',
      [{ ...table(3, 2), rows: [['a', 'b', 'c'], ['a']] }],
      'panels[0].rows[1]',
      'one cell per column (3)',
    ],
    [
      'hostile title',
      [notes(1, { title: `a${cp(0x202e)}b` })],
      'panels[0].title',
      'must not contain control, bidi',
    ],
    ['unknown key', [{ ...notes(1), x: 1 }], 'panels[0].x', 'x'],
    [
      '80 items exceeded',
      [flow(8), flow(8), flow(8), flow(8), table(1, 24), table(1, 24)],
      'panels',
      '80 items',
    ],
  ];
  const at = (issues: any[], path: string) =>
    issues.find((i) => i.path === path || (path.endsWith('.x') && i.path === path.slice(0, -2)));

  it.each(cases)(
    '%s: render_diagram at spec.<path>, nothing written',
    async (_n, panels, path, word) => {
      const before = outCount(lc.server.out);
      const r = await lc.render(withPanels(base(), panels), { preview: false });
      expect(r.isError, 'accepted').toBe(true);
      expect(errorOf(r).code).toBe('INVALID_INPUT');
      const issues = errorOf(r).issues.map((i: any) => ({
        ...i,
        path: i.path.replace(/^spec\./, ''),
      }));
      const hit = at(issues, path);
      expect(hit, JSON.stringify(issues).slice(0, 400)).toBeTruthy();
      expect(JSON.stringify(hit)).toContain(word);
      expect(errorOf(r).issues.every((i: any) => i.path.startsWith('spec.'))).toBe(true);
      expect(outCount(lc.server.out)).toBe(before);
    },
    120_000,
  );

  it.each(cases)(
    '%s: validate_diagram at <path>',
    async (_n, panels, path, word) => {
      const r = await lc.validate(withPanels(base(), panels));
      const issues = r.isError ? errorOf(r).issues : r.structuredContent.issues;
      if (!r.isError) expect(r.structuredContent.valid).toBe(false);
      const hit = at(issues, path);
      expect(hit, JSON.stringify(issues).slice(0, 400)).toBeTruthy();
      expect(JSON.stringify(hit)).toContain(word);
    },
    120_000,
  );

  it('an unknown top-level key lists panels among the allowed keys, last', async () => {
    const r = await lc.render({ ...base(), panelz: [] }, { preview: false });
    expect(r.isError).toBe(true);
    const hit = errorOf(r).issues.find((i: any) => /panelz$/.test(i.path));
    expect(hit).toBeTruthy();
    const listed = String(hit.hint)
      .replace(/^unknown field; allowed here: /, '')
      .split(', ');
    expect(listed).toContain('panels');
    expect(listed.at(-1)).toBe('panels');
  }, 120_000);

  it('lifecycle accepts every one of the six panel kinds', async () => {
    const r = await lc.validate(withPanels(base(), [...everyField(), accessFlow()]));
    expect(r.isError, JSON.stringify(r.structuredContent).slice(0, 300)).toBeFalsy();
    expect(r.structuredContent.valid).toBe(true);
  }, 120_000);

  it('the raw guard: a step or item that is not a plain object is refused at its path', async () => {
    for (const [panels, path] of [
      [['notes'], 'panels[0]'],
      [[{ kind: 'flow', steps: [{ text: 'a' }, 'b'] }], 'panels[0].steps[1]'],
      [[{ kind: 'keyvalue', items: [[]] }], 'panels[0].items[0]'],
    ] as [unknown[], string][]) {
      const r = await lc.validate(withPanels(base(), panels));
      const issues = r.isError ? errorOf(r).issues : r.structuredContent.issues;
      expect(
        issues.some((i: any) => i.path === path),
        JSON.stringify(issues).slice(0, 300),
      ).toBe(true);
    }
  }, 120_000);

  it('__proto__, constructor and prototype keys in a panel are unknown keys', async () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const spec = JSON.parse(JSON.stringify(base()));
      spec.panels = [JSON.parse(`{"kind":"notes","items":["a"],"${key}":{}}`)];
      const r = await lc.validate(spec);
      const issues = r.isError ? errorOf(r).issues : r.structuredContent.issues;
      expect(issues?.length, key).toBeGreaterThan(0);
      expect(JSON.stringify(issues)).toContain(key);
    }
  }, 120_000);
});

describe('H3: lifecycle determinism', () => {
  it('the same spec twice (and with reordered keys) gives the same bytes and names', async () => {
    const reorder = (v: any): any =>
      Array.isArray(v)
        ? v.map(reorder)
        : v && typeof v === 'object'
          ? Object.fromEntries(
              Object.entries(v)
                .reverse()
                .map(([k, x]) => [k, reorder(x)]),
            )
          : v;
    const a = await lc.drawn(transferPanels());
    for (const spec of [transferPanels(), reorder(transferPanels())]) {
      const b = await lc.drawn(spec);
      expect(b.svg).toBe(a.svg);
      expect(b.png!.equals(a.png!)).toBe(true);
      expect(b.names).toEqual(a.names);
    }
  }, 480_000);
});
