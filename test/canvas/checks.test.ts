/* eslint-disable @typescript-eslint/no-explicit-any */
// The live check codes of spec section 5 owned by canvas-core, each with the positive and the negative fixture of the
// spec's fixture table (section 6). Spec-phase codes run through validate_diagram AND render_diagram; layout-phase codes
// through render_diagram only. Expected findings of the property test come from the independent oracle of the helper.
// canvas-label-overlap belongs to the routing sub-item and is not covered here.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HINTS,
  NAMED,
  base,
  baseNoColours,
  codes,
  countsOf,
  edit,
  itemsOf,
  line,
  lineNoMiddle,
  openCanvas,
  oracle,
  plain,
  plus,
  sortedFindings,
  twelveColours,
  wellFormedChecks,
  www,
  wwwCut,
  type Canvas,
} from '../helpers/canvas.ts';

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

/** validate_diagram that must accept the spec; returns its structured result. */
async function check(spec: unknown): Promise<any> {
  const v = await cv.validate(spec);
  if (v.isError)
    throw new Error(
      `validate_diagram refused: ${JSON.stringify(v.structuredContent).slice(0, 500)}`,
    );
  return v.structuredContent;
}
/** render_diagram that must accept the spec (the picture is drawn even with check errors); returns the result. */
async function rendered(spec: unknown, extra: Record<string, unknown> = {}): Promise<any> {
  const r = await cv.render(spec, { preview: false, format: 'svg', ...extra });
  if (r.isError)
    throw new Error(
      `render_diagram refused: ${JSON.stringify(r.structuredContent ?? r).slice(0, 500)}`,
    );
  return r.structuredContent;
}
/** The single item of `code` (exactly one expected) with its path and related. */
const one = (checks: any, code: string): any => {
  const items = itemsOf(checks, code);
  expect(items, `${code} items`).toHaveLength(1);
  return items[0];
};

describe('BASE: zero findings in both tools and both themes', () => {
  it('validate_diagram: valid, counts 0/0/0', async () => {
    const r = await check(base());
    expect(r.valid).toBe(true);
    expect(r.checks).toEqual({ counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 });
  });
  for (const theme of ['light', 'dark'] as const)
    it(`render_diagram ${theme}: no items, stats.crossings 0, truncatedLabels 0`, async () => {
      const r = await rendered(base(), { theme });
      expect(r.checks).toEqual({ counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 });
      expect(r.stats.crossings).toBe(0);
      expect(r.stats.truncatedLabels).toBe(0);
      expect(r.warnings ?? []).toEqual([]);
    });
});

describe('item format', () => {
  it('every item carries code, severity, hint, path (and related only when the rule has one), hints are the fixed table', async () => {
    const s = edit(base(), (c) => {
      c.boxes.push({ id: 'x', row: 'agent', col: 'd1', label: 'Collides' });
      c.boxes[3].color = 'red';
      c.edges[1].style = 'dashed';
    });
    const r = await check(s);
    expect(r.checks.items.length).toBeGreaterThanOrEqual(3);
    expect(wellFormedChecks(r.checks, 100)).toEqual([]);
    expect(r.checks.counts).toEqual(countsOf(r.checks.items));
  });
});

describe('canvas-overlap (error, boxes[j], related the lowest earlier box that shares a cell)', () => {
  it('positive: BASE, and a box in the free cell (cust, d1), have no item', async () => {
    expect(codes((await check(base())).checks)).not.toContain('canvas-overlap');
    const s = edit(base(), (c) =>
      c.boxes.push({ id: 'free', row: 'cust', col: 'd1', label: 'Free cell' }),
    );
    expect(codes((await check(s)).checks)).not.toContain('canvas-overlap');
  });
  it('negative: BASE + box x at (agent, d1): one error at boxes[4], related boxes[2], valid false, picture still written', async () => {
    const s = edit(base(), (c) =>
      c.boxes.push({ id: 'x', row: 'agent', col: 'd1', label: 'Collides' }),
    );
    const v = await check(s);
    const it = one(v.checks, 'canvas-overlap');
    expect(it).toMatchObject({
      code: 'canvas-overlap',
      severity: 'error',
      path: 'boxes[4]',
      related: ['boxes[2]'],
      hint: HINTS['canvas-overlap'],
    });
    expect(v.valid).toBe(false);
    const d = await cv.drawn(s);
    expect(one(d.sc.checks, 'canvas-overlap').path).toBe('boxes[4]');
    expect(d.svg.startsWith('<svg')).toBe(true);
    expect(d.png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(d.sc.warnings).toContain('1 check error(s): see checks');
    expect(d.sc.stats.boxes).toBe(5);
  });
  it('negative: BASE + box w at (cust, d0) with colSpan 2: one error at boxes[4], related boxes[0]', async () => {
    const s = edit(base(), (c) =>
      c.boxes.push({ id: 'w', row: 'cust', col: 'd0', colSpan: 2, label: 'Wide' }),
    );
    const it = one((await check(s)).checks, 'canvas-overlap');
    expect(it).toMatchObject({ path: 'boxes[4]', related: ['boxes[0]'] });
  });
  it('spans count: a rowSpan 2 box over a column covers the cell of the box below it', async () => {
    const s = edit(base(), (c) => (c.boxes[0].rowSpan = 2)); // ask now covers (agent, d0) where `check` sits
    const items = itemsOf((await check(s)).checks, 'canvas-overlap');
    expect(plain(items)).toEqual([
      { code: 'canvas-overlap', severity: 'error', path: 'boxes[1]', related: ['boxes[0]'] },
    ]);
  });
  it('three boxes in one cell: boxes[1] and boxes[2] each get one item, related the lowest earlier box (boxes[0])', async () => {
    const s = edit(base(), (c) => {
      c.boxes.push(
        { id: 'p', row: 'cust', col: 'd0', label: 'P' },
        { id: 'q', row: 'cust', col: 'd0', label: 'Q' },
      );
    });
    const items = itemsOf((await check(s)).checks, 'canvas-overlap');
    expect(plain(items)).toEqual([
      { code: 'canvas-overlap', severity: 'error', path: 'boxes[4]', related: ['boxes[0]'] },
      { code: 'canvas-overlap', severity: 'error', path: 'boxes[5]', related: ['boxes[0]'] },
    ]);
  });
  it('the same through render_diagram', async () => {
    const s = edit(base(), (c) =>
      c.boxes.push({ id: 'x', row: 'agent', col: 'd1', label: 'Collides' }),
    );
    expect(one((await rendered(s)).checks, 'canvas-overlap').related).toEqual(['boxes[2]']);
  });
});

describe('canvas-zone-overlap (warn, zones[j], related the lowest earlier zone)', () => {
  const z = (id: string, rows: [string, string], cols: [string, string]) => ({ id, rows, cols });
  const withZones = (...zs: any[]) => edit(base(), (c) => (c.zones = zs));
  it('positive: nested zones, and disjoint zones, have no item', async () => {
    const nested = withZones(
      z('z1', ['cust', 'agent'], ['d0', 'd0']),
      z('z2', ['agent', 'agent'], ['d0', 'd0']),
    );
    expect(codes((await check(nested)).checks)).not.toContain('canvas-zone-overlap');
    const disjoint = withZones(
      z('z1', ['cust', 'agent'], ['d0', 'd0']),
      z('z2', ['agent', 'agent'], ['d1', 'end']),
    );
    expect(codes((await check(disjoint)).checks)).not.toContain('canvas-zone-overlap');
  });
  it('negative: z1 rows cust..agent cols d0..d0, z2 rows agent..agent cols d0..d1: one warn at zones[1], related zones[0]', async () => {
    const s = withZones(
      z('z1', ['cust', 'agent'], ['d0', 'd0']),
      z('z2', ['agent', 'agent'], ['d0', 'd1']),
    );
    const v = await check(s);
    expect(one(v.checks, 'canvas-zone-overlap')).toMatchObject({
      severity: 'warn',
      path: 'zones[1]',
      related: ['zones[0]'],
      hint: HINTS['canvas-zone-overlap'],
    });
    expect(v.valid).toBe(true); // a warning does not make the spec invalid
    expect(one((await rendered(s)).checks, 'canvas-zone-overlap').path).toBe('zones[1]');
  });
  it('a later zone meets an earlier one that does not contain it: related is the lowest such earlier zone', async () => {
    const s = withZones(
      z('z1', ['cust', 'cust'], ['end', 'end']), // far away
      z('z2', ['cust', 'agent'], ['d0', 'd0']),
      z('z3', ['agent', 'agent'], ['d0', 'd1']), // partly overlaps z2; does not meet z1
    );
    const items = itemsOf((await check(s)).checks, 'canvas-zone-overlap');
    expect(plain(items)).toEqual([
      { code: 'canvas-zone-overlap', severity: 'warn', path: 'zones[2]', related: ['zones[1]'] },
    ]);
  });
  it('two identical zones contain each other: no item', async () => {
    const s = withZones(
      z('z1', ['cust', 'agent'], ['d0', 'd1']),
      z('z2', ['cust', 'agent'], ['d0', 'd1']),
    );
    expect(codes((await check(s)).checks)).not.toContain('canvas-zone-overlap');
  });
});

describe('canvas-legend-missing (warn, legend, one item; then no canvas-colour-unexplained items)', () => {
  it('positive: BASE, and BASE without legend and without every colour, have no item', async () => {
    expect(codes((await check(base())).checks)).not.toContain('canvas-legend-missing');
    expect((await check(baseNoColours())).checks.total).toBe(0);
  });
  it('negative: BASE without legend: exactly one warn at legend and no canvas-colour-unexplained item', async () => {
    const s = edit(base(), (c) => delete c.legend);
    const v = await check(s);
    expect(one(v.checks, 'canvas-legend-missing')).toMatchObject({
      severity: 'warn',
      path: 'legend',
      hint: HINTS['canvas-legend-missing'],
    });
    expect(itemsOf(v.checks, 'canvas-colour-unexplained')).toEqual([]);
    expect(v.checks.total).toBe(1);
  });
  it('an empty legend array counts as absent', async () => {
    const s = edit(base(), (c) => (c.legend = []));
    const v = await check(s);
    expect(itemsOf(v.checks, 'canvas-legend-missing')).toHaveLength(1);
    expect(itemsOf(v.checks, 'canvas-colour-unexplained')).toEqual([]);
  });
  it('a line style alone (no colours) without a legend also fires it; a solid style does not', async () => {
    const dashed = edit(baseNoColours(), (c) => (c.edges[1].style = 'dashed'));
    expect(itemsOf((await check(dashed)).checks, 'canvas-legend-missing')).toHaveLength(1);
    const solid = edit(baseNoColours(), (c) => (c.edges[1].style = 'solid'));
    expect((await check(solid)).checks.total).toBe(0);
  });
  it('rows and zones do not count as colour values', async () => {
    const s = edit(baseNoColours(), (c) => {
      c.rows[0].color = 'blue';
      c.zones = [{ id: 'z1', rows: ['cust', 'agent'], cols: ['d0', 'd0'], color: 'teal' }];
    });
    expect((await check(s)).checks.total).toBe(0);
  });
  it('the same through render_diagram', async () => {
    const r = await rendered(edit(base(), (c) => delete c.legend));
    expect(one(r.checks, 'canvas-legend-missing').path).toBe('legend');
  });
});

describe('canvas-colour-unexplained (warn, one item per distinct value at its first use)', () => {
  it('positive: BASE has no item', async () => {
    expect(codes((await check(base())).checks)).not.toContain('canvas-colour-unexplained');
  });
  it('BASE with told.color red: one warn at boxes[3].color', async () => {
    const s = edit(base(), (c) => (c.boxes[3].color = 'red'));
    const v = await check(s);
    expect(one(v.checks, 'canvas-colour-unexplained')).toMatchObject({
      severity: 'warn',
      path: 'boxes[3].color',
      hint: HINTS['canvas-colour-unexplained'],
    });
    expect(v.valid).toBe(true);
  });
  it('ask and told both red: one warn, at boxes[0].color (the first use)', async () => {
    const s = edit(base(), (c) => {
      c.boxes[0].color = 'red';
      c.boxes[3].color = 'red';
    });
    expect(plain(itemsOf((await check(s)).checks, 'canvas-colour-unexplained'))).toEqual([
      { code: 'canvas-colour-unexplained', severity: 'warn', path: 'boxes[0].color' },
    ]);
  });
  it('BASE with e2.style dashed: one warn at edges[1].style', async () => {
    const s = edit(base(), (c) => (c.edges[1].style = 'dashed'));
    expect(plain(itemsOf((await check(s)).checks, 'canvas-colour-unexplained'))).toEqual([
      { code: 'canvas-colour-unexplained', severity: 'warn', path: 'edges[1].style' },
    ]);
  });
  it('boxes come before edges: a colour used by an edge first in the array order but by a box later is reported at the box', async () => {
    const s = edit(base(), (c) => {
      c.edges[0].color = 'red';
      c.boxes[3].color = 'red';
    });
    expect(plain(itemsOf((await check(s)).checks, 'canvas-colour-unexplained'))).toEqual([
      { code: 'canvas-colour-unexplained', severity: 'warn', path: 'boxes[3].color' },
    ]);
  });
  it('an edge colour not in the legend is reported at edges[i].color; hex values compare lowercased', async () => {
    const s = edit(base(), (c) => {
      c.edges[2].color = '#AA00AA';
      c.edges[0].color = '#aa00aa';
    });
    expect(plain(itemsOf((await check(s)).checks, 'canvas-colour-unexplained'))).toEqual([
      { code: 'canvas-colour-unexplained', severity: 'warn', path: 'edges[0].color' },
    ]);
    const known = edit(base(), (c) => {
      c.boxes[0].color = '#ABCDEF';
      c.legend.push({ id: 'l9', label: 'Mine', color: '#abcdef' });
    });
    expect(codes((await check(known)).checks)).not.toContain('canvas-colour-unexplained');
  });
  it('a solid edge style is not a style value', async () => {
    const s = edit(base(), (c) => (c.edges[1].style = 'solid'));
    expect(codes((await check(s)).checks)).not.toContain('canvas-colour-unexplained');
  });
  it('a legend entry with the style makes it explained', async () => {
    const s = edit(base(), (c) => {
      c.edges[1].style = 'dashed';
      c.legend.push({ id: 'l3', label: 'Maybe', style: 'dashed' });
    });
    expect(codes((await check(s)).checks)).not.toContain('canvas-colour-unexplained');
  });
  it('the same through render_diagram', async () => {
    const r = await rendered(edit(base(), (c) => (c.boxes[3].color = 'red')));
    expect(one(r.checks, 'canvas-colour-unexplained').path).toBe('boxes[3].color');
  });
});

describe('canvas-legend-unused (info, legend[i])', () => {
  it('positive: BASE has no item', async () => {
    expect(codes((await check(base())).checks)).not.toContain('canvas-legend-unused');
  });
  it('BASE + legend purple "People": one info at legend[2]; valid stays true', async () => {
    const s = edit(base(), (c) => c.legend.push({ id: 'l3', color: 'purple', label: 'People' }));
    const v = await check(s);
    expect(one(v.checks, 'canvas-legend-unused')).toMatchObject({
      severity: 'info',
      path: 'legend[2]',
      hint: HINTS['canvas-legend-unused'],
    });
    expect(v.valid).toBe(true);
  });
  it('a style entry is unused when no edge has that style, used when one does; strong likewise for boxes', async () => {
    const s = edit(base(), (c) => {
      c.legend.push(
        { id: 'l3', label: 'Dashed', style: 'dashed' },
        { id: 'l4', label: 'Dotted', style: 'dotted' },
        { id: 'l5', label: 'Strong', strong: true },
      );
      c.edges[1].style = 'dashed';
    });
    expect(
      plain(itemsOf((await check(s)).checks, 'canvas-legend-unused')).map((f) => f.path),
    ).toEqual(['legend[3]', 'legend[4]']);
    const used = edit(s, (c) => (c.boxes[0].strong = true));
    expect(
      plain(itemsOf((await check(used)).checks, 'canvas-legend-unused')).map((f) => f.path),
    ).toEqual(['legend[3]']);
  });
  it('an entry with several fields is unused only when none of them is used', async () => {
    const s = edit(base(), (c) =>
      c.legend.push({ id: 'l3', label: 'Mixed', color: 'purple', style: 'dotted' }),
    );
    expect(itemsOf((await check(s)).checks, 'canvas-legend-unused')).toHaveLength(1);
    const half = edit(s, (c) => (c.boxes[0].color = 'purple'));
    expect(itemsOf((await check(half)).checks, 'canvas-legend-unused')).toEqual([]);
  });
  it('a legend entry whose colour is used only by an edge is used', async () => {
    const s = edit(base(), (c) => {
      c.legend.push({ id: 'l3', label: 'Edge colour', color: 'blue' });
      c.edges[2].color = 'blue';
    });
    expect(codes((await check(s)).checks)).not.toContain('canvas-legend-unused');
  });
  it('C7: a box without shape counts as rounded: a legend shape rounded is used by BASE (ask has no shape) and by an explicit rounded box', async () => {
    const s = edit(base(), (c) =>
      c.legend.push({ id: 'l3', label: 'Plain boxes', shape: 'rounded' }),
    );
    expect(codes((await check(s)).checks)).not.toContain('canvas-legend-unused');
    const explicit = edit(s, (c) => {
      for (const b of c.boxes) b.shape = b.shape ?? 'box';
      c.boxes[0].shape = 'rounded';
    });
    expect(codes((await check(explicit)).checks)).not.toContain('canvas-legend-unused');
  });
  it('C7 negative: legend shape rounded when every box has another shape is unused; a shape no box has is unused', async () => {
    const s = edit(base(), (c) => {
      c.legend.push({ id: 'l3', label: 'Plain boxes', shape: 'rounded' });
      c.legend.push({ id: 'l4', label: 'Rings', shape: 'circle' });
      for (const b of c.boxes) b.shape = b.shape ?? 'box';
    });
    expect(
      plain(itemsOf((await check(s)).checks, 'canvas-legend-unused')).map((f) => f.path),
    ).toEqual(['legend[2]', 'legend[3]']);
  });
  it('the same through render_diagram', async () => {
    const r = await rendered(
      edit(base(), (c) => c.legend.push({ id: 'l3', color: 'purple', label: 'People' })),
    );
    expect(one(r.checks, 'canvas-legend-unused').path).toBe('legend[2]');
  });
});

describe('canvas-contrast (error) and canvas-line-contrast (warn), both at edges[i].color', () => {
  it('positive: BASE with e1.color each named colour in turn, both themes: neither code fires', async () => {
    for (const name of NAMED) {
      const s = edit(base(), (c) => {
        c.edges[0].color = name;
        c.legend.push({ id: 'l3', label: name, color: name });
      });
      const v = await check(s);
      expect(codes(v.checks), name).not.toContain('canvas-contrast');
      expect(codes(v.checks), name).not.toContain('canvas-line-contrast');
      for (const theme of ['light', 'dark'] as const) {
        const r = await rendered(s, { theme });
        expect(codes(r.checks), `${name} ${theme}`).not.toContain('canvas-contrast');
        expect(codes(r.checks), `${name} ${theme}`).not.toContain('canvas-line-contrast');
      }
    }
  }, 120_000);
  it('positive: e1.color #b91c1c, light: no contrast item', async () => {
    const s = edit(base(), (c) => (c.edges[0].color = '#b91c1c'));
    const v = await check(s);
    expect(codes(v.checks)).not.toContain('canvas-contrast');
    expect(codes(v.checks)).not.toContain('canvas-line-contrast');
    expect(codes((await rendered(s, { theme: 'light' })).checks)).not.toContain('canvas-contrast');
  });
  it('negative: e1.color #ffff66, light: one error canvas-contrast and one warn canvas-line-contrast at edges[0].color (both tools)', async () => {
    const s = edit(base(), (c) => (c.edges[0].color = '#ffff66'));
    for (const checks of [
      (await check(s)).checks,
      (await rendered(s, { theme: 'light' })).checks,
    ]) {
      expect(one(checks, 'canvas-contrast')).toMatchObject({
        severity: 'error',
        path: 'edges[0].color',
        hint: HINTS['canvas-contrast'],
      });
      expect(one(checks, 'canvas-line-contrast')).toMatchObject({
        severity: 'warn',
        path: 'edges[0].color',
        hint: HINTS['canvas-line-contrast'],
      });
    }
    expect((await check(s)).valid).toBe(false);
  });
  it('e3.color #ffff66 (no label), light: only the warn, at edges[2].color', async () => {
    const s = edit(base(), (c) => (c.edges[2].color = '#ffff66'));
    const v = await check(s);
    expect(itemsOf(v.checks, 'canvas-contrast')).toEqual([]);
    expect(plain(itemsOf(v.checks, 'canvas-line-contrast'))).toEqual([
      { code: 'canvas-line-contrast', severity: 'warn', path: 'edges[2].color' },
    ]);
  });
  it('e1.color #b91c1c, dark (render only): error and warn at edges[0].color', async () => {
    const s = edit(base(), (c) => (c.edges[0].color = '#b91c1c'));
    const r = await rendered(s, { theme: 'dark' });
    expect(one(r.checks, 'canvas-contrast').path).toBe('edges[0].color');
    expect(one(r.checks, 'canvas-line-contrast').path).toBe('edges[0].color');
  });
  it('the thresholds are 4.5:1 for a labelled edge and 3:1 for the line: #767676 passes both, #777777 fails the label only, on white', async () => {
    const mk = (hex: string) => edit(base(), (c) => (c.edges[0].color = hex));
    const pass = await check(mk('#767676'));
    expect(codes(pass.checks)).not.toContain('canvas-contrast');
    expect(codes(pass.checks)).not.toContain('canvas-line-contrast');
    const fail = await check(mk('#777777'));
    expect(itemsOf(fail.checks, 'canvas-contrast')).toHaveLength(1);
    expect(itemsOf(fail.checks, 'canvas-line-contrast')).toEqual([]);
    const faint = await check(mk('#8a8a8a'));
    expect(itemsOf(faint.checks, 'canvas-line-contrast')).toEqual([]);
  });
  it('box colours are never reported: black or white text always contrasts, whatever the hex fill', async () => {
    for (const hex of ['#ffff66', '#000000', '#777777', '#808080', '#ffffff']) {
      const s = edit(base(), (c) => {
        c.boxes[0].color = hex;
        c.legend.push({ id: 'l3', label: 'Mine', color: hex });
      });
      const v = await check(s);
      expect(codes(v.checks), hex).not.toContain('canvas-contrast');
      expect(codes(v.checks), hex).not.toContain('canvas-line-contrast');
    }
  });
});

describe('canvas-text-clipped (warn, layout phase, one item per field)', () => {
  const clipped = (checks: any) => plain(itemsOf(checks, 'canvas-text-clipped')).map((f) => f.path);
  it('positive: BASE has no item and stats.truncatedLabels 0', async () => {
    const r = await rendered(base());
    expect(clipped(r.checks)).toEqual([]);
    expect(r.stats.truncatedLabels).toBe(0);
  });
  it('pay.body = WWW(60): one warn at boxes[2].body', async () => {
    const s = edit(base(), (c) => (c.boxes[2].body = www(60)));
    const r = await rendered(s);
    expect(one(r.checks, 'canvas-text-clipped')).toMatchObject({
      severity: 'warn',
      path: 'boxes[2].body',
      hint: HINTS['canvas-text-clipped'],
    });
    expect(r.stats.truncatedLabels).toBe(1);
  });
  it('pay.label = WWW(16) cut to 80: warn at boxes[2].label', async () => {
    const r = await rendered(edit(base(), (c) => (c.boxes[2].label = wwwCut(16, 80))));
    expect(clipped(r.checks)).toEqual(['boxes[2].label']);
  });
  it('e1.label = WWW(16) cut to 80: warn at edges[0].label', async () => {
    const r = await rendered(edit(base(), (c) => (c.edges[0].label = wwwCut(16, 80))));
    expect(clipped(r.checks)).toEqual(['edges[0].label']);
  });
  it('rows[0].label = 40 characters W: warn at rows[0].label', async () => {
    const r = await rendered(edit(base(), (c) => (c.rows[0].label = 'W'.repeat(40))));
    expect(clipped(r.checks)).toEqual(['rows[0].label']);
  });
  it('a column label that needs more than 2 lines: warn at columns[i].label', async () => {
    const r = await rendered(edit(base(), (c) => (c.columns[1].label = 'W'.repeat(40))));
    expect(clipped(r.checks)).toEqual(['columns[1].label']);
  });
  it('all four at once: four items and stats.truncatedLabels 4; the picture is still drawn', async () => {
    const s = edit(base(), (c) => {
      c.boxes[2].body = www(60);
      c.boxes[2].label = wwwCut(16, 80);
      c.edges[0].label = wwwCut(16, 80);
      c.rows[0].label = 'W'.repeat(40);
    });
    const r = await rendered(s);
    expect(clipped(r.checks)).toEqual([
      'boxes[2].body',
      'boxes[2].label',
      'edges[0].label',
      'rows[0].label',
    ]);
    expect(r.stats.truncatedLabels).toBe(4);
    expect(r.warnings.length).toBeGreaterThan(0);
    expect(r.checks.counts.warn).toBe(4);
  });
  it('C11: 1 box, 1 row, 1 column with all four texts clipped give 4 canvas-text-clipped items and no checks-incomplete', async () => {
    const s = {
      title: 'Tiny',
      rows: [{ id: 'r', label: 'W'.repeat(40) }],
      columns: [{ id: 'c', label: 'W'.repeat(40) }],
      boxes: [{ id: 'b', row: 'r', col: 'c', label: wwwCut(16, 80), body: www(60) }],
    };
    const r = await rendered(s);
    expect(clipped(r.checks)).toEqual([
      'boxes[0].body',
      'boxes[0].label',
      'columns[0].label',
      'rows[0].label',
    ]);
    expect(itemsOf(r.checks, 'checks-incomplete')).toEqual([]);
    expect(r.stats.truncatedLabels).toBe(4);
  });
  it('validate_diagram on the same specs: no item (layout phase only)', async () => {
    const s = edit(base(), (c) => {
      c.boxes[2].body = www(60);
      c.boxes[2].label = wwwCut(16, 80);
      c.edges[0].label = wwwCut(16, 80);
      c.rows[0].label = 'W'.repeat(40);
    });
    const v = await check(s);
    expect(v.checks).toEqual({ counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 });
    expect(v.valid).toBe(true);
  });
  it('text within its cap is never cut: a short box body, a two-line label and a short edge label give no item', async () => {
    const s = edit(base(), (c) => {
      c.boxes[2].body = www(6);
      c.boxes[2].label = 'Pay the customer back today';
      c.edges[0].label = 'request with a short note';
    });
    expect(clipped((await rendered(s)).checks)).toEqual([]);
  });
});

describe('canvas-arrow-through-box (error, layout phase, only route straight can cause it)', () => {
  it('positive: LINE (auto) avoids b; LINE with route straight and b deleted', async () => {
    const auto = await rendered(line());
    expect(itemsOf(auto.checks, 'canvas-arrow-through-box')).toEqual([]);
    const straight = edit(lineNoMiddle(), (c) => (c.edges[0].route = 'straight'));
    expect(itemsOf((await rendered(straight)).checks, 'canvas-arrow-through-box')).toEqual([]);
  });
  it('negative: LINE with x.route straight: one error at edges[0], related boxes[1]; picture drawn; one error warning', async () => {
    const s = edit(line(), (c) => (c.edges[0].route = 'straight'));
    const d = await cv.drawn(s);
    expect(one(d.sc.checks, 'canvas-arrow-through-box')).toMatchObject({
      severity: 'error',
      path: 'edges[0]',
      related: ['boxes[1]'],
      hint: HINTS['canvas-arrow-through-box'],
    });
    expect(d.sc.warnings).toContain('1 check error(s): see checks');
    expect(d.svg.startsWith('<svg')).toBe(true);
    // layout phase only: validate_diagram does not report it
    const v = await check(s);
    expect(itemsOf(v.checks, 'canvas-arrow-through-box')).toEqual([]);
    expect(v.valid).toBe(true);
  });
  it('a straight edge beside the boxes (different rows, nothing between) is not reported', async () => {
    const r = await rendered(edit(base(), (c) => (c.edges[0].route = 'straight')));
    expect(itemsOf(r.checks, 'canvas-arrow-through-box')).toEqual([]);
  });
});

describe('canvas-crossings (warn, layout phase, path edges, one item above max(3, floor(edges / 5)))', () => {
  it('positive: PLUS(3) has stats.crossings 3 and no item', async () => {
    const r = await rendered(plus(3));
    expect(r.stats.crossings).toBe(3);
    expect(itemsOf(r.checks, 'canvas-crossings')).toEqual([]);
  });
  it('positive: PLUS(4) with only the v_p edges has stats.crossings 0', async () => {
    const r = await rendered(plus(4, { onlyV: true }));
    expect(r.stats.crossings).toBe(0);
    expect(itemsOf(r.checks, 'canvas-crossings')).toEqual([]);
  });
  it('negative: PLUS(4): stats.crossings 4, one warn at edges; validate does not report it', async () => {
    const r = await rendered(plus(4));
    expect(r.stats.crossings).toBe(4);
    expect(one(r.checks, 'canvas-crossings')).toMatchObject({
      severity: 'warn',
      path: 'edges',
      hint: HINTS['canvas-crossings'],
    });
    const v = await check(plus(4));
    expect(itemsOf(v.checks, 'canvas-crossings')).toEqual([]);
  });
  it('PLUS(6): 12 edges and 6 crossings is above max(3, floor(12 / 5)) = 3', async () => {
    const r = await rendered(plus(6));
    expect(r.stats.crossings).toBe(6);
    expect(itemsOf(r.checks, 'canvas-crossings')).toHaveLength(1);
  }, 120_000);
});

describe('the render cut (10 items) and the validate cap (100 items)', () => {
  it('validate_diagram on 12 boxes with their own hex colours and a grey legend: 12 unexplained items plus one unused, nothing cut', async () => {
    const v = await check(twelveColours());
    expect(itemsOf(v.checks, 'canvas-colour-unexplained')).toHaveLength(12);
    expect(itemsOf(v.checks, 'canvas-legend-unused')).toHaveLength(1);
    expect(v.checks.items).toHaveLength(13);
    expect(v.checks.total).toBe(13);
    expect(wellFormedChecks(v.checks, 100)).toEqual([]);
  });
  it('render_diagram on the same: items length 10, all warn, sorted by path with numeric indexes, total 13, counts.warn 12', async () => {
    const r = await rendered(twelveColours());
    expect(r.checks.items).toHaveLength(10);
    expect(r.checks.items.every((i: any) => i.severity === 'warn')).toBe(true);
    expect(r.checks.items.map((i: any) => i.path)).toEqual(
      Array.from({ length: 10 }, (_, i) => `boxes[${i}].color`),
    );
    expect(r.checks.total).toBe(13);
    expect(r.checks.counts).toEqual({ error: 0, warn: 12, info: 1 });
    expect(wellFormedChecks(r.checks, 10)).toEqual([]);
  });
  it('the validate cap of 100: 120 boxes with their own colours and no legend give counts above the items', async () => {
    const s = twelveColours();
    s.rows = Array.from({ length: 12 }, (_, i) => ({ id: `row${i}` }));
    s.columns = Array.from({ length: 10 }, (_, i) => ({ id: `col${i}` }));
    s.boxes = Array.from({ length: 120 }, (_, i) => ({
      id: `b${i}`,
      row: `row${Math.floor(i / 10)}`,
      col: `col${i % 10}`,
      label: `B${i}`,
      color: '#000000',
    }));
    s.boxes.forEach((b: any, i: number) => (b.color = `#${(0x100000 + i * 7919).toString(16)}`));
    s.legend = [{ id: 'lg', label: 'Other', color: 'grey' }];
    const v = await check(s);
    expect(v.checks.items).toHaveLength(100);
    expect(v.checks.total).toBe(121);
    expect(v.checks.counts).toEqual({ error: 0, warn: 120, info: 1 });
    expect(wellFormedChecks(v.checks, 100)).toEqual([]);
  });
});

describe('spec-phase codes against the independent oracle (property)', () => {
  const pool = [undefined, 'red', 'blue', 'yellow', '#112233', '#AABBCC', '#aabbcc'];
  const edgePool = [
    undefined,
    'red',
    'blue',
    '#ffff66',
    '#b91c1c',
    '#767676',
    '#777777',
    '#949494',
    '#8a8a8a',
    '#FF0000',
  ];
  const stylePool = [undefined, 'solid', 'dashed', 'dotted', 'thick'];
  const boxArb = fc.record({
    row: fc.integer({ min: 0, max: 1 }),
    col: fc.integer({ min: 0, max: 2 }),
    rowSpan: fc.constantFrom(undefined, 1, 2),
    colSpan: fc.constantFrom(undefined, 1, 2, 3),
    color: fc.constantFrom(...pool),
    strong: fc.constantFrom(undefined, true, false),
  });
  const edgeArb = fc.record({
    from: fc.nat(5),
    to: fc.nat(5),
    color: fc.constantFrom(...edgePool),
    style: fc.constantFrom(...stylePool),
    label: fc.constantFrom(undefined, 'go'),
  });
  const zoneArb = fc.record({
    r0: fc.integer({ min: 0, max: 1 }),
    r1: fc.integer({ min: 0, max: 1 }),
    c0: fc.integer({ min: 0, max: 2 }),
    c1: fc.integer({ min: 0, max: 2 }),
  });
  const legendArb = fc.record({
    color: fc.constantFrom(undefined, 'red', 'blue', 'green', '#112233', '#aabbcc', '#FF0000'),
    style: fc.constantFrom(undefined, 'dashed', 'dotted', 'thick'),
    strong: fc.constantFrom(undefined, true),
  });
  const specArb = fc
    .record({
      boxes: fc.array(boxArb, { minLength: 1, maxLength: 6 }),
      edges: fc.array(edgeArb, { maxLength: 5 }),
      zones: fc.array(zoneArb, { maxLength: 3 }),
      legend: fc.array(legendArb, { maxLength: 3 }),
    })
    .map((g) => {
      const rows = ['r0', 'r1'];
      const cols = ['c0', 'c1', 'c2'];
      const boxes = g.boxes.map((b, i) => {
        const o: any = {
          id: `b${i}`,
          row: rows[b.row],
          col: cols[b.col],
          label: `Box ${i}`,
        };
        const rs = Math.min(b.rowSpan ?? 1, 2 - b.row);
        const cs = Math.min(b.colSpan ?? 1, 3 - b.col);
        if (b.rowSpan !== undefined) o.rowSpan = rs;
        if (b.colSpan !== undefined) o.colSpan = cs;
        if (b.color !== undefined) o.color = b.color;
        if (b.strong !== undefined) o.strong = b.strong;
        return o;
      });
      const edges = g.edges.map((e, i) => {
        const o: any = {
          id: `e${i}`,
          from: boxes[e.from % boxes.length].id,
          to: boxes[e.to % boxes.length].id,
        };
        if (e.color !== undefined) o.color = e.color;
        if (e.style !== undefined) o.style = e.style;
        if (e.label !== undefined) o.label = e.label;
        return o;
      });
      const zones = g.zones.map((z, i) => ({
        id: `z${i}`,
        rows: [rows[Math.min(z.r0, z.r1)], rows[Math.max(z.r0, z.r1)]],
        cols: [cols[Math.min(z.c0, z.c1)], cols[Math.max(z.c0, z.c1)]],
      }));
      const legend = g.legend
        .filter((l) => l.color !== undefined || l.style !== undefined || l.strong !== undefined)
        .map((l, i) => {
          const o: any = { id: `l${i}`, label: `Entry ${i}` };
          if (l.color !== undefined) o.color = l.color;
          if (l.style !== undefined) o.style = l.style;
          if (l.strong !== undefined) o.strong = l.strong;
          return o;
        });
      const spec: any = {
        title: 'Generated',
        rows: rows.map((id) => ({ id })),
        columns: cols.map((id) => ({ id })),
        boxes,
        edges,
      };
      if (zones.length) spec.zones = zones;
      if (legend.length) spec.legend = legend;
      return spec;
    });

  it('validate_diagram reports exactly the findings the rule table demands, sorted, with related', async () => {
    await fc.assert(
      fc.asyncProperty(specArb, async (spec) => {
        const v = await cv.validate(spec);
        expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 300)).toBeFalsy();
        const expected = sortedFindings(oracle(spec, 'light'));
        expect(plain(v.structuredContent.checks.items)).toEqual(expected);
        expect(v.structuredContent.checks.total).toBe(expected.length);
        expect(v.structuredContent.checks.counts).toEqual(countsOf(expected));
        expect(v.structuredContent.valid).toBe(expected.every((f) => f.severity !== 'error'));
      }),
      { numRuns: 60 },
    );
  }, 120_000);
});
