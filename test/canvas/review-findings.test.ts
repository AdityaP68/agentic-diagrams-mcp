/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the review findings of 30a (docs/knowledge/spec/authoring-canvas.md section 10): F1 text inside
// the shape outline, F2 every cut reported, F3 layout timeout, F4 no prototype keys in patches, F5 ports on round
// outlines, F6 integer coordinates and the straight loop, F8 keys from the input in error paths.
// F7 (no silent fallback route) belongs to the routing sub-item and is not tested here.
import fc from 'fast-check';
import { existsSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  base,
  clone,
  codes,
  cp,
  edit,
  errorOf,
  itemsOf,
  nonIntegers,
  openCanvas,
  plain,
  sourceName,
  www,
  wwwCut,
  type Canvas,
  type Rendered,
} from '../helpers/canvas.ts';

// the module paths sit in variables so that the typecheck does not depend on their exports
const CANVAS = '../../src/diagrams/canvas.ts';
const PATCH = '../../src/diagrams/canvas-patch.ts';
const LAYOUT = '../../src/render/canvas/layout.ts';
const load = async (p: string) => (await import(/* @vite-ignore */ p)) as any;

async function layoutOf(raw: unknown, theme: 'light' | 'dark' = 'light') {
  const { parseCanvas } = await load(CANVAS);
  const parsed = parseCanvas(clone(raw));
  if (!parsed.ok)
    throw new Error(`parseCanvas refused: ${JSON.stringify(parsed.issues).slice(0, 300)}`);
  const { layoutCanvas } = await load(LAYOUT);
  return { spec: parsed.spec, layout: layoutCanvas(parsed.spec, { theme }) };
}
const byId = (list: any[], id: string): any => list.find((x) => x.id === id);

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

let baseOnce: Promise<Rendered> | undefined;
const getBase = (): Promise<Rendered> => (baseOnce ??= cv.drawn(base()));
const outCount = (out: string): number =>
  existsSync(out) ? readdirSync(out, { recursive: true }).length : 0;
const rendered = async (spec: unknown, extra: Record<string, unknown> = {}): Promise<any> => {
  const r = await cv.render(spec, { preview: false, format: 'svg', ...extra });
  if (r.isError)
    throw new Error(
      `render_diagram refused: ${JSON.stringify(r.structuredContent ?? r).slice(0, 400)}`,
    );
  return r.structuredContent;
};

// ---------- F1: text sits inside the shape outline, or is reported ---------------------------------------------------

type Box = {
  x: number;
  y: number;
  w: number;
  h: number;
  text?: { x: number; y: number; w: number; h: number };
};
const corners = (t: NonNullable<Box['text']>): [number, number][] => [
  [t.x, t.y],
  [t.x + t.w, t.y],
  [t.x, t.y + t.h],
  [t.x + t.w, t.y + t.h],
];
/** The F1 inner-area rule for `shape` on a laid-out box; returns the problems found. */
function textProblems(shape: string, b: Box): string[] {
  const t = b.text;
  if (!t) return ['box.text is missing from the layout (F1)'];
  const bad: string[] = nonIntegers(t, 'text');
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const r = Math.floor(Math.min(b.w, b.h) / 2);
  for (const [px, py] of corners(t)) {
    const dx = px - cx;
    const dy = py - cy;
    if (shape === 'diamond') {
      if (Math.abs(dx) / (b.w / 2) + Math.abs(dy) / (b.h / 2) > 1 + 1e-9)
        bad.push(`diamond corner ${px},${py} outside the outline`);
    } else if (shape === 'circle') {
      if (Math.hypot(dx, dy) > r + 1e-9) bad.push(`circle corner ${px},${py} beyond radius ${r}`);
    } else if (shape === 'bullseye') {
      if (Math.hypot(dx, dy) > r - 6 + 1e-9)
        bad.push(`bullseye corner ${px},${py} beyond the inner ring ${r - 6}`);
    }
  }
  if (!['diamond', 'circle', 'bullseye'].includes(shape)) {
    if (t.x < b.x + 12 || t.x + t.w > b.x + b.w - 12)
      bad.push('text not inside the box inset 12 px left and right');
    if (t.y < b.y || t.y + t.h > b.y + b.h) bad.push('text not inside the box vertically');
  }
  return bad;
}
const oneBox = (shape: string, label: string, body?: string): any => ({
  title: 'One',
  rows: [{ id: 'r' }],
  columns: [{ id: 'c' }],
  boxes: [{ id: 'b', row: 'r', col: 'c', label, shape, ...(body !== undefined ? { body } : {}) }],
});

describe('F1: text inside the shape outline, or reported', () => {
  it('BASE `check` (diamond): the text rect satisfies the diamond rule at every corner; every box has an integer text rect', async () => {
    const { layout } = await layoutOf(base());
    const check = byId(layout.boxes, 'check');
    expect(textProblems('diamond', check)).toEqual([]);
    for (const b of layout.boxes) {
      expect(b.text, b.id).toBeDefined();
      expect(nonIntegers(b.text)).toEqual([]);
    }
  });
  it('a circle box labelled "Customer starts a dispute": every corner within floor(min(w, h) / 2) of the centre', async () => {
    const s = edit(base(), (c) =>
      c.boxes.push({
        id: 'cir',
        row: 'cust',
        col: 'd1',
        label: 'Customer starts a dispute',
        shape: 'circle',
      }),
    );
    const { layout } = await layoutOf(s);
    expect(textProblems('circle', byId(layout.boxes, 'cir'))).toEqual([]);
  });
  it('a bullseye box: every corner within the inner ring, floor(min(w, h) / 2) - 6', async () => {
    const s = edit(base(), (c) =>
      c.boxes.push({
        id: 'bul',
        row: 'agent',
        col: 'end',
        label: 'Goal reached',
        body: 'Money is back',
        shape: 'bullseye',
      }),
    );
    const { layout } = await layoutOf(s);
    expect(textProblems('bullseye', byId(layout.boxes, 'bul'))).toEqual([]);
  });
  it('every other shape: the text rect is inside the box inset 12 px left and right', async () => {
    for (const shape of ['rounded', 'box', 'pill', 'note', 'cylinder', 'person']) {
      const { layout } = await layoutOf(
        oneBox(shape, 'A rather long label that wraps', 'Some body text for the box'),
      );
      expect(textProblems(shape, layout.boxes[0]), shape).toEqual([]);
    }
  });
  it('a diamond with label WWW(16) gives the corner rule and canvas-text-clipped at its label (text is never outside without the item)', async () => {
    const s = edit(base(), (c) => (c.boxes[1].label = wwwCut(16, 80)));
    const { layout } = await layoutOf(s);
    expect(textProblems('diamond', byId(layout.boxes, 'check'))).toEqual([]);
    expect(byId(layout.boxes, 'check').clipped).toContain('label');
    const r = await rendered(s);
    expect(plain(itemsOf(r.checks, 'canvas-text-clipped')).map((f) => f.path)).toContain(
      'boxes[1].label',
    );
  });
  it('the row grows to fit the inner height: a body in a diamond makes its row taller', async () => {
    const plainRow = byId((await layoutOf(base())).layout.rows, 'agent').h;
    const withBody = byId(
      (await layoutOf(edit(base(), (c) => (c.boxes[1].body = www(6))))).layout.rows,
      'agent',
    ).h;
    expect(withBody).toBeGreaterThan(plainRow);
  });
  it('the same label wraps narrower in a diamond than in a rounded box: its text rect is not wider than the inner width of the outline', async () => {
    const label = 'Customer starts a dispute about an order';
    const d = (await layoutOf(oneBox('diamond', label))).layout.boxes[0];
    const q = (await layoutOf(oneBox('rounded', label))).layout.boxes[0];
    expect(d.text.w).toBeLessThanOrEqual(q.text.w);
    expect(textProblems('diamond', d)).toEqual([]);
  });
  it('property: for every shape and a pool of labels and bodies, the inner-area rule holds', async () => {
    const shapes = [
      'diamond',
      'circle',
      'bullseye',
      'rounded',
      'box',
      'pill',
      'note',
      'cylinder',
      'person',
    ];
    const labels = [
      'A',
      'Pay',
      'Customer starts a dispute',
      'illl mmm WWW',
      'W'.repeat(30),
      wwwCut(16, 80),
    ];
    const bodies = [undefined, 'Detail', www(6), www(40)];
    const { parseCanvas } = await load(CANVAS);
    const { layoutCanvas } = await load(LAYOUT);
    await fc.assert(
      fc.property(
        fc.constantFrom(...shapes),
        fc.constantFrom(...labels),
        fc.constantFrom(...bodies),
        (shape, label, body) => {
          const spec = parseCanvas(clone(oneBox(shape, label, body))).spec;
          const b = layoutCanvas(spec, { theme: 'light' }).boxes[0];
          expect(textProblems(shape, b), `${shape} ${label.slice(0, 20)}`).toEqual([]);
        },
      ),
      { numRuns: 60 },
    );
  });
});

// ---------- F2: every cut is reported --------------------------------------------------------------------------------

/** A one-row, one-column grid with a long title, takeaway, legend label and zone label (F2 fixture). */
const fourCuts = (): any => ({
  title: www(24),
  takeaway: www(40),
  rows: [{ id: 'r' }],
  columns: [{ id: 'c' }],
  boxes: [{ id: 'b', row: 'r', col: 'c', label: 'Box', color: 'blue' }],
  zones: [{ id: 'z', label: www(12), rows: ['r', 'r'], cols: ['c', 'c'] }],
  legend: [{ id: 'l', label: www(12), color: 'blue' }],
});

describe('F2: title, takeaway, legend labels and zone labels are cut and reported', () => {
  const clipped = (checks: any) => plain(itemsOf(checks, 'canvas-text-clipped')).map((f) => f.path);
  it('title WWW(24), takeaway WWW(40), legend[0].label WWW(12), zones[0].label WWW(12): one item each and truncatedLabels 4', async () => {
    const r = await rendered(fourCuts());
    expect(clipped(r.checks)).toEqual(['legend[0].label', 'takeaway', 'title', 'zones[0].label']);
    expect(r.stats.truncatedLabels).toBe(4);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
  it('each of the four alone gives exactly its own item', async () => {
    const quiet = (): any =>
      edit(fourCuts(), (c) => {
        c.title = 'Short';
        delete c.takeaway;
        c.zones[0].label = 'Zone';
        c.legend[0].label = 'Blue';
      });
    expect(clipped((await rendered(quiet())).checks)).toEqual([]);
    const cases: [string, (c: any) => void][] = [
      ['title', (c) => (c.title = www(24))],
      ['takeaway', (c) => (c.takeaway = www(40))],
      ['legend[0].label', (c) => (c.legend[0].label = www(12))],
      ['zones[0].label', (c) => (c.zones[0].label = www(12))],
    ];
    for (const [path, set] of cases) {
      const r = await rendered(edit(quiet(), set));
      expect(clipped(r.checks), path).toEqual([path]);
      expect(r.stats.truncatedLabels, path).toBe(1);
    }
  });
  it('BASE gives none (title, legend labels and zone labels within their caps)', async () => {
    const r = await rendered(base());
    expect(clipped(r.checks)).toEqual([]);
    expect(r.stats.truncatedLabels).toBe(0);
  });
  it('the cut text is shortened with an ellipsis in the picture (not drawn in full)', async () => {
    const d = await cv.drawn(fourCuts());
    const text = [...d.svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)]
      .map((m) => m[1])
      .join('\n');
    expect(text).toContain(String.fromCodePoint(0x2026));
    expect((text.match(/WWWW/g) ?? []).length).toBeLessThan(24 + 40 + 12 + 12);
  });
  it('the emit cap is 2 x boxes + edges + rows + columns + zones + legend + 2: all eight cut fields of a 1 x 1 grid give 8 items and no checks-incomplete', async () => {
    const s = edit(fourCuts(), (c) => {
      c.rows[0].label = 'W'.repeat(40);
      c.columns[0].label = 'W'.repeat(40);
      c.boxes[0].label = wwwCut(16, 80);
      c.boxes[0].body = www(60);
    });
    const r = await rendered(s);
    expect(clipped(r.checks)).toEqual([
      'boxes[0].body',
      'boxes[0].label',
      'columns[0].label',
      'legend[0].label',
      'rows[0].label',
      'takeaway',
      'title',
      'zones[0].label',
    ]);
    expect(itemsOf(r.checks, 'checks-incomplete')).toEqual([]);
    expect(r.stats.truncatedLabels).toBe(8);
  });
  it('validate_diagram reports none of them (layout phase only)', async () => {
    const v = await cv.validate(fourCuts());
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
    expect(codes(v.structuredContent.checks)).not.toContain('canvas-text-clipped');
  });
});

// ---------- F3: layout out of time is TIMEOUT ------------------------------------------------------------------------

/** Section 8 adversarial spec: 24 x 24 grid, 120 boxes in a checkerboard, 200 edges between far cells, every label at its cap. */
const adversarial = (): any => {
  const cells: [number, number][] = [];
  for (let r = 0; r < 24; r++)
    for (let c = 0; c < 24; c++) if ((r + c) % 2 === 0) cells.push([r, c]);
  const pick = cells.slice(0, 120);
  return {
    title: 'W'.repeat(120),
    rows: Array.from({ length: 24 }, (_, i) => ({ id: `r${i}`, label: 'W'.repeat(40) })),
    columns: Array.from({ length: 24 }, (_, i) => ({ id: `c${i}`, label: 'W'.repeat(40) })),
    boxes: pick.map(([r, c], i) => ({
      id: `b${i}`,
      row: `r${r}`,
      col: `c${c}`,
      label: 'W'.repeat(80),
      body: 'W'.repeat(300),
    })),
    edges: Array.from({ length: 200 }, (_, i) => ({
      id: `e${i}`,
      from: `b${i % 120}`,
      to: `b${(i * 37 + 61) % 120}`,
      label: 'W'.repeat(80),
    })),
  };
};

describe('F3: a layout that runs out of time is TIMEOUT with a fixed message and no files', () => {
  it('the adversarial spec with the render timeout at its minimum (DIAGRAM_MCP_TIMEOUT_MS=1): TIMEOUT, the fixed message, nothing written, no spec text', async () => {
    const slow = await openCanvas({ DIAGRAM_MCP_TIMEOUT_MS: '1' });
    try {
      const before = outCount(slow.server.out);
      const r = await slow.render(adversarial(), { preview: false });
      expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 300)).toBe(true);
      const e = errorOf(r);
      expect(e.code).toBe('TIMEOUT');
      expect(e.message).toBe(
        'Canvas layout ran out of time; reduce boxes or edges, or raise the time limit.',
      );
      expect(JSON.stringify(e)).not.toContain('WWWW');
      expect(outCount(slow.server.out)).toBe(before);
    } finally {
      await slow.close();
    }
  }, 120_000);
});

// ---------- F4: no prototype keys in patches -------------------------------------------------------------------------

describe('F4: __proto__, constructor and prototype in a patch item or fields', () => {
  const ITEM = '{"id":"x","row":"cust","col":"d1","label":"X"';
  const opsOf = (json: string): any => JSON.parse(json);
  const pathOf = async (ops: any): Promise<{ path: string; first: string }> => {
    const r = await cv.patch(sourceName(await getBase()), ops);
    expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 300)).toBe(true);
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    return { path: errorOf(r).path, first: errorOf(r).issues[0].path };
  };
  for (const key of ['__proto__', 'constructor', 'prototype'])
    it(`${key} in an added item: INVALID_INPUT at spec.ops[0].item.${key}`, async () => {
      const ops = opsOf(`[{"op":"add","in":"boxes","item":${ITEM},"${key}":{"polluted":1}}}]`);
      expect(Object.keys(ops[0].item)).toContain(key); // an own key, as JSON.parse makes it
      const p = await pathOf(ops);
      expect(p.path).toBe(`spec.ops[0].item.${key}`);
      expect(p.first).toBe(`spec.ops[0].item.${key}`);
    });
  for (const key of ['__proto__', 'constructor', 'prototype'])
    it(`${key} in set fields: INVALID_INPUT at spec.ops[0].fields.${key}`, async () => {
      const ops = opsOf(`[{"op":"set","id":"pay","fields":{"${key}":{"polluted":1}}}]`);
      expect(Object.keys(ops[0].fields)).toContain(key);
      expect((await pathOf(ops)).path).toBe(`spec.ops[0].fields.${key}`);
    });
  it('with another unknown key also present, the path names a key that is really in the input', async () => {
    const item = opsOf(
      `[{"op":"add","in":"boxes","item":${ITEM},"zzz":1,"__proto__":{"polluted":1}}}]`,
    );
    const p1 = await pathOf(item);
    expect([`spec.ops[0].item.zzz`, `spec.ops[0].item.__proto__`]).toContain(p1.path);
    const fields = opsOf('[{"op":"set","id":"pay","fields":{"aaa":1,"__proto__":{"polluted":1}}}]');
    const p2 = await pathOf(fields);
    expect([`spec.ops[0].fields.aaa`, `spec.ops[0].fields.__proto__`]).toContain(p2.path);
  });
  it('nothing is merged and Object.prototype is unchanged after the call (applyPatch, in process)', async () => {
    const { parseCanvas } = await load(CANVAS);
    const { applyPatch } = await load(PATCH);
    const spec = parseCanvas(clone(base())).spec;
    const names = () => Object.getOwnPropertyNames(Object.prototype).sort().join(',');
    const before = names();
    const copy = clone(spec);
    for (const json of [
      `[{"op":"add","in":"boxes","item":${ITEM},"__proto__":{"polluted":1}}}]`,
      `[{"op":"add","in":"boxes","item":${ITEM},"constructor":{"prototype":{"polluted":1}}}}]`,
      '[{"op":"set","id":"pay","fields":{"__proto__":{"polluted":1}}}]',
      '[{"op":"set","id":"pay","fields":{"prototype":{"polluted":1}}}]',
    ]) {
      const r = applyPatch(spec, JSON.parse(json));
      expect(r.ok, json).toBe(false);
      expect(r.issues[0].path, json).toMatch(
        /^ops\[0\]\.(item|fields)\.(__proto__|constructor|prototype)$/,
      );
    }
    expect(names()).toBe(before);
    expect(({} as any).polluted).toBeUndefined();
    expect(spec).toEqual(copy);
  });
  it('the server is not poisoned either: a following patch works and its output has no polluted key', async () => {
    await pathOf(opsOf(`[{"op":"set","id":"pay","fields":{"__proto__":{"polluted":1}}}]`));
    const p = await cv.patched(sourceName(await getBase()), [
      { op: 'set', id: 'pay', fields: { label: 'After' } },
    ]);
    expect(JSON.stringify(p.sc)).not.toContain('polluted');
    expect(p.irText).not.toContain('polluted');
  });
});

// ---------- F5: ports on round outlines -------------------------------------------------------------------------------

describe('F5: auto ports on circle and bullseye are on the outline, along the side axis', () => {
  /** 3 x 4 grid; circle `ci` and bullseye `bu` joined to rounded boxes in every relative position. */
  const spec = (): any => ({
    title: 'Round',
    rows: [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }],
    columns: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }, { id: 'c4' }],
    boxes: [
      { id: 'ci', row: 'r2', col: 'c2', label: 'Start', shape: 'circle' },
      { id: 'bu', row: 'r2', col: 'c3', label: 'Goal', shape: 'bullseye' },
      { id: 'a', row: 'r1', col: 'c1', label: 'A' },
      { id: 'b', row: 'r3', col: 'c4', label: 'B' },
      { id: 'c', row: 'r2', col: 'c4', label: 'C' },
      { id: 'd', row: 'r2', col: 'c1', label: 'D' },
    ],
    edges: [
      { id: 'e1', from: 'a', to: 'ci' },
      { id: 'e2', from: 'ci', to: 'bu' },
      { id: 'e3', from: 'bu', to: 'b' },
      { id: 'e4', from: 'c', to: 'bu' },
      { id: 'e5', from: 'd', to: 'ci' },
      { id: 'e6', from: 'ci', to: 'b' },
      { id: 'e7', from: 'a', to: 'bu' },
      { id: 'e8', from: 'bu', to: 'ci' },
    ],
  });
  it('every route end on a circle or bullseye box is at distance r +- 1 from the centre, on the side axis, r = floor(min(w, h) / 2)', async () => {
    const { spec: s, layout } = await layoutOf(spec());
    const shapeOf = new Map<string, string>(s.boxes.map((b: any) => [b.id, b.shape]));
    let checked = 0;
    s.edges.forEach((e: any, k: number) => {
      const pts = layout.edges[k].points;
      for (const [id, p] of [
        [e.from, pts[0]],
        [e.to, pts[pts.length - 1]],
      ] as const) {
        if (!['circle', 'bullseye'].includes(shapeOf.get(id) ?? '')) continue;
        const b = byId(layout.boxes, id);
        const r = Math.floor(Math.min(b.w, b.h) / 2);
        const dx = p[0] - (b.x + b.w / 2);
        const dy = p[1] - (b.y + b.h / 2);
        const onEw = Math.abs(Math.abs(dx) - r) <= 1 && Math.abs(dy) <= 1;
        const onNs = Math.abs(Math.abs(dy) - r) <= 1 && Math.abs(dx) <= 1;
        expect(onEw || onNs, `${e.id} end on ${id}: dx ${dx}, dy ${dy}, r ${r}`).toBe(true);
        checked++;
      }
    });
    // ends on circle `ci` or bullseye `bu`: e1 1, e2 2, e3 1, e4 1, e5 1, e6 1, e7 1, e8 2
    expect(checked).toBe(10);
  });
  it('the box rect of a non-square circle is wider than its radius: the port is not at the rect side midpoint', async () => {
    const s = edit(spec(), (c) => (c.edges = [{ id: 'x', from: 'ci', to: 'd' }]));
    const { layout } = await layoutOf(s);
    const b = byId(layout.boxes, 'ci');
    const x = byId(layout.edges, 'x');
    const r = Math.floor(Math.min(b.w, b.h) / 2);
    if (b.w / 2 - r > 2) expect(Math.abs(x.points[0][0] - b.x)).toBeGreaterThan(1); // a wide rect: not on its west border
    expect(Math.abs(x.points[0][0] - (b.x + b.w / 2))).toBeCloseTo(r, 0);
  });
});

// ---------- F6: integer coordinates, the straight loop ----------------------------------------------------------------

describe('F6: integer coordinates always; a loop is the same for auto and straight', () => {
  const loopSpec = (route: 'auto' | 'straight'): any =>
    edit(base(), (c) => c.edges.push({ id: 'loop', from: 'pay', to: 'pay', route }));
  it('from === to with route straight gives the same points as with auto, all integers', async () => {
    const a = byId((await layoutOf(loopSpec('auto'))).layout.edges, 'loop');
    const s = byId((await layoutOf(loopSpec('straight'))).layout.edges, 'loop');
    expect(s.points).toEqual(a.points);
    expect(nonIntegers(s.points)).toEqual([]);
    expect(s.points.length).toBeGreaterThanOrEqual(4);
    expect(s.through).toEqual([]);
  });
  it('the straight loop is the east-side loop: it starts and ends on the east border of its box', async () => {
    const { layout } = await layoutOf(loopSpec('straight'));
    const pay = byId(layout.boxes, 'pay');
    const loop = byId(layout.edges, 'loop');
    expect(loop.points[0][0]).toBe(pay.x + pay.w);
    expect(loop.points[loop.points.length - 1][0]).toBe(pay.x + pay.w);
  });
  it('the straight loop through the tool: same files as the auto loop', async () => {
    const a = await cv.drawn(loopSpec('auto'), { format: 'svg' });
    const s = await cv.drawn(loopSpec('straight'), { format: 'svg' });
    expect(s.sc.checks.items.map((i: any) => i.code)).not.toContain('canvas-arrow-through-box');
    expect(a.sc.stats.crossings).toBe(s.sc.stats.crossings);
  });
  it('straight edges between boxes of odd sizes and different shapes have integer points; every layout number is an integer', async () => {
    const shapes = ['rounded', 'diamond', 'circle', 'bullseye', 'pill', 'cylinder'];
    const s: any = {
      title: 'Odd',
      rows: [{ id: 'r1', label: 'Odd row' }, { id: 'r2' }, { id: 'r3' }],
      columns: shapes.map((_, i) => ({ id: `c${i}` })),
      boxes: shapes.map((shape, i) => ({
        id: `b${i}`,
        row: `r${(i % 3) + 1}`,
        col: `c${i}`,
        label: ['iii', 'WWW mmm', 'Odd width label text', 'l', 'mmmmm', 'Seven'][i],
        shape,
      })),
      edges: shapes.slice(1).map((_, i) => ({
        id: `s${i}`,
        from: `b${i}`,
        to: `b${i + 1}`,
        route: 'straight',
        label: 'iil',
      })),
    };
    const { layout } = await layoutOf(s);
    expect(nonIntegers(layout)).toEqual([]);
  });
});

// ---------- F8: keys from the input in error paths --------------------------------------------------------------------

describe('F8: a key appears in an error path only when it matches ^[A-Za-z0-9_$-]{1,64}$, else `?`', () => {
  const hostile: [string, string][] = [
    ['a bidi override', `a${cp(0x202e)}b`],
    ['<script>', '<script>'],
    ['65 characters', 'k'.repeat(65)],
    ['a newline', `a${cp(10)}b`],
    ['an astral character', `k${cp(0x1f600)}`],
  ];
  const refusedKey = async (ops: unknown): Promise<any> => {
    const r = await cv.patch(sourceName(await getBase()), ops);
    expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 300)).toBe(true);
    return errorOf(r);
  };
  for (const [what, key] of hostile) {
    it(`a fields key with ${what}: the path ends in .? and no key text is in the error`, async () => {
      const e = await refusedKey([{ op: 'set', id: 'pay', fields: { [key]: 'x' } }]);
      expect(e.code).toBe('INVALID_INPUT');
      expect(e.path).toBe('spec.ops[0].fields.?');
      expect(e.issues[0].path).toBe('spec.ops[0].fields.?');
      const text = JSON.stringify(e);
      expect(text).not.toContain(key);
      expect(text).not.toContain(JSON.stringify(key).slice(1, -1));
      expect(JSON.stringify(e.details ?? null)).not.toContain(key);
    });
    it(`an item key with ${what}: the path ends in .? and no key text is in the error`, async () => {
      const e = await refusedKey([
        { op: 'add', in: 'boxes', item: { id: 'x', row: 'cust', col: 'd1', label: 'X', [key]: 1 } },
      ]);
      // an unknown key in an added item is reported either at the op or (C4 value errors) at the merged box: both show `?`
      expect(['spec.ops[0].item.?', 'spec.boxes[4].?']).toContain(e.path);
      expect(JSON.stringify(e)).not.toContain(key);
    });
  }
  it('a hostile key beside the base in a patch call: spec.?', async () => {
    const r = await cv.render(
      { base: sourceName(await getBase()), ops: [{ op: 'delete', id: 'pay' }], '<script>': 1 },
      { preview: false },
    );
    expect(errorOf(r).issues[0].path).toBe('spec.?');
    expect(JSON.stringify(errorOf(r))).not.toContain('<script>');
  });
  it('keys that match the pattern appear as themselves: colour, a$b-c_d, and a 64 character key', async () => {
    for (const key of ['colour', 'a$b-c_d', 'k'.repeat(64)]) {
      const e = await refusedKey([{ op: 'set', id: 'pay', fields: { [key]: 'x' } }]);
      expect(e.path).toBe(`spec.ops[0].fields.${key}`);
    }
  });
});

// ---------- F1 + G3: narrow round shapes never cut text silently --------------------------------------------------------

describe('F1/G3: a narrow circle or bullseye with too much text fits it or reports the cut', () => {
  const clippedPaths = (checks: any) =>
    plain(itemsOf(checks, 'canvas-text-clipped')).map((f) => f.path);
  for (const shape of ['circle', 'bullseye'] as const)
    it(`${shape}: long label and body: the text rect is inside the outline and each cut field has its canvas-text-clipped item, counted in truncatedLabels`, async () => {
      const cases: [string, string | undefined][] = [
        [wwwCut(16, 80), undefined],
        ['Customer starts a dispute about an order', www(8)],
        ['W'.repeat(80), www(60)],
      ];
      for (const [label, body] of cases) {
        const spec = oneBox(shape, label, body);
        const { layout } = await layoutOf(spec);
        const box = layout.boxes[0];
        expect(textProblems(shape, box), `${shape} ${label.slice(0, 12)}`).toEqual([]);
        const r = await rendered(spec);
        const expected = (box.clipped as string[]).map((f) => `boxes[0].${f}`).sort();
        expect(clippedPaths(r.checks).filter((p: string) => p.startsWith('boxes[0]'))).toEqual(
          expected,
        );
        expect(r.stats.truncatedLabels).toBe(clippedPaths(r.checks).length);
        // the text this long cannot fit a 140 px wide round box at its line cap: the cut must have been reported
        if (label === 'W'.repeat(80)) expect(box.clipped).toContain('label');
      }
    });
});
