/* eslint-disable @typescript-eslint/no-explicit-any */
// The engine seam of spec section 7, without the tools: parseCanvas (src/diagrams/canvas.ts), applyPatch
// (src/diagrams/canvas-patch.ts), canvasChecks (src/diagrams/canvas-checks.ts), the `cap` option of the shared check
// engine (src/checks/engine.ts; lifecycle behaviour must stay as it is) and the palette CANVAS_COLOURS.
// The new modules do not exist yet: those tests fail with a module-not-found error until they do.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  HINTS,
  NAMED,
  PAGE,
  S_CODES,
  atCaps,
  base,
  clone,
  contrast,
  edit,
  line,
  oracle,
  plain,
  plus,
  sortedFindings,
  www,
  wwwCut,
} from '../helpers/canvas.ts';

// the module paths sit in variables so that the typecheck holds while the modules do not exist yet
const CANVAS = '../../src/diagrams/canvas.ts';
const PATCH = '../../src/diagrams/canvas-patch.ts';
const CHECKS = '../../src/diagrams/canvas-checks.ts';
const LAYOUT = '../../src/render/canvas/layout.ts';
const ENGINE = '../../src/checks/engine.ts';
const load = async (p: string) => (await import(/* @vite-ignore */ p)) as any;

const parsed = async (raw: unknown): Promise<any> => {
  const r = (await load(CANVAS)).parseCanvas(clone(raw));
  if (!r.ok) throw new Error(`parseCanvas refused: ${JSON.stringify(r.issues).slice(0, 300)}`);
  return r.spec;
};
const deepFreeze = (v: any): any => {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) deepFreeze(x);
  }
  return v;
};

describe('parseCanvas', () => {
  it('accepts BASE, LINE and PLUS(3): ok true with the spec', async () => {
    const { parseCanvas } = await load(CANVAS);
    for (const raw of [base(), line(), plus(3), atCaps()]) {
      const r = parseCanvas(clone(raw));
      expect(r.ok, JSON.stringify(r.issues)).toBe(true);
      expect(r.spec.title).toBe(raw.title);
      expect(r.spec.boxes.map((b: any) => b.id)).toEqual(raw.boxes.map((b: any) => b.id));
      expect(r.spec.rows).toHaveLength(raw.rows.length);
    }
  });
  it('issue paths are relative to the spec (no spec. prefix), at the exact path of section 1', async () => {
    const { parseCanvas } = await load(CANVAS);
    const path = (raw: any) => {
      const r = parseCanvas(raw);
      expect(r.ok).toBe(false);
      return r.issues[0].path;
    };
    expect(
      path(edit(base(), (c) => c.boxes.push({ id: 'd0', row: 'cust', col: 'd1', label: 'x' }))),
    ).toBe('boxes[4].id');
    expect(path(edit(base(), (c) => (c.boxes[2].row = 'nope')))).toBe('boxes[2].row');
    expect(path(edit(base(), (c) => (c.boxes[1].colSpan = 4)))).toBe('boxes[1].colSpan');
    expect(path(edit(base(), (c) => (c.boxes[2].color = '#fff')))).toBe('boxes[2].color');
    expect(path(edit(base(), (c) => (c.edges[0].to = 'nope')))).toBe('edges[0].to');
    expect(
      path(
        edit(base(), (c) => (c.zones = [{ id: 'z', rows: ['agent', 'cust'], cols: ['d0', 'd0'] }])),
      ),
    ).toBe('zones[0].rows');
    expect(path(edit(base(), (c) => (c.legend = [{ id: 'l', label: 'x' }])))).toBe('legend[0]');
    expect(
      path(edit(base(), (c) => Object.assign(c.edges[0], { route: 'straight', exit: 'n' }))),
    ).toBe('edges[0].exit');
    expect(path(edit(base(), (c) => (c.title = `a${String.fromCodePoint(7)}b`)))).toBe('title');
  });
  it('over-cap: 121 boxes give exactly one issue at boxes; 20,001 values one issue at (root); deep nesting one issue', async () => {
    const { parseCanvas } = await load(CANVAS);
    const s = atCaps();
    s.boxes.push({ id: 'x', row: 'r0', col: 'c23', label: 'x' });
    s.boxes[0].label = 'y'.repeat(500);
    const r = parseCanvas(s);
    expect(r.ok).toBe(false);
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0].path).toBe('boxes');
    expect(JSON.stringify(r.issues[0])).toContain('<= 120 boxes');
    const many: any = base();
    many.notes = Array.from({ length: 20_001 }, (_, i) => i);
    const m = parseCanvas(many);
    expect(m.ok).toBe(false);
    expect(m.issues).toHaveLength(1);
    expect(m.issues[0].path).toBe('(root)');
    let deep: any = 1;
    for (let i = 0; i < 40; i++) deep = { a: deep };
    const d = parseCanvas({ ...base(), notes: deep });
    expect(d.ok).toBe(false);
    expect(d.issues).toHaveLength(1);
  });
  it('never throws on hostile input and never accepts it: null, numbers, arrays, strings, __proto__ keys, getters', async () => {
    const { parseCanvas } = await load(CANVAS);
    for (const raw of [null, undefined, 5, 'x', [], [1, 2], true, {}, { title: 'x' }]) {
      const r = parseCanvas(raw);
      expect(r.ok, String(raw)).toBe(false);
      expect(r.issues.length).toBeGreaterThan(0);
    }
    const proto = JSON.parse(
      '{"title":"t","rows":[{"id":"r","__proto__":{"x":1}}],"columns":[{"id":"c"}],"boxes":[{"id":"b","row":"r","col":"c","label":"B"}]}',
    );
    expect(parseCanvas(proto).ok).toBe(false);
    const attr = { ...base(), constructor: 1 };
    expect(parseCanvas(attr).ok).toBe(false);
  });
  it('does not change its input and accepts a frozen one', async () => {
    const { parseCanvas } = await load(CANVAS);
    const raw = deepFreeze(base());
    const copy = clone(raw);
    const r = parseCanvas(raw);
    expect(r.ok).toBe(true);
    expect(raw).toEqual(copy);
  });
  it('a loop (from equals to) and a hex colour of either case parse', async () => {
    const { parseCanvas } = await load(CANVAS);
    const s = edit(base(), (c) => {
      c.edges.push({ id: 'loop', from: 'pay', to: 'pay' });
      c.boxes[0].color = '#ABCDEF';
    });
    expect(parseCanvas(s).ok).toBe(true);
  });
});

describe('applyPatch (pure; issue paths ops[i]... without the spec. prefix)', () => {
  const run = async (ops: unknown, spec?: any) => {
    const { applyPatch } = await load(PATCH);
    return applyPatch(spec ?? (await parsed(base())), ops);
  };
  it('set: shallow merge, applied 1, removedEdges 0, the base untouched', async () => {
    const baseSpec = deepFreeze(await parsed(base()));
    const copy = clone(baseSpec);
    const r = await run(
      [{ op: 'set', id: 'pay', fields: { label: 'Refund paid', body: 'More' } }],
      baseSpec,
    );
    expect(r.ok, JSON.stringify(r.issues)).toBe(true);
    expect(r.applied).toBe(1);
    expect(r.removedEdges).toBe(0);
    expect(r.spec.boxes[2]).toMatchObject({
      id: 'pay',
      label: 'Refund paid',
      body: 'More',
      color: 'green',
    });
    expect(baseSpec).toEqual(copy);
  });
  it('set with null removes an optional field', async () => {
    const r = await run([{ op: 'set', id: 'pay', fields: { color: null } }]);
    expect(r.ok).toBe(true);
    expect(r.spec.boxes[2]).not.toHaveProperty('color');
  });
  it('delete of a box removes its edges and counts them; deleting anything else never cascades', async () => {
    const r = await run([{ op: 'delete', id: 'check' }]);
    expect(r.ok).toBe(true);
    expect(r.removedEdges).toBe(2);
    expect(r.spec.edges.map((e: any) => e.id)).toEqual(['e3']);
    expect(r.spec.boxes.map((b: any) => b.id)).toEqual(['ask', 'pay', 'told']);
    const e = await run([{ op: 'delete', id: 'e1' }]);
    expect(e.removedEdges).toBe(0);
    expect(e.spec.boxes).toHaveLength(4);
    const l = await run([{ op: 'delete', id: 'l2' }]);
    expect(l.removedEdges).toBe(0);
    expect(l.spec.legend.map((x: any) => x.id)).toEqual(['l1']);
  });
  it('add after, add at the end, move after an element, move to the front', async () => {
    const r = await run([
      { op: 'add', in: 'rows', item: { id: 'bank', label: 'Bank' }, after: 'cust' },
      { op: 'add', in: 'rows', item: { id: 'last' } },
      { op: 'move', id: 'end', after: null },
      { op: 'move', id: 'd0', after: 'd1' },
    ]);
    expect(r.ok, JSON.stringify(r.issues)).toBe(true);
    expect(r.applied).toBe(4);
    expect(r.spec.rows.map((x: any) => x.id)).toEqual(['cust', 'bank', 'agent', 'last']);
    expect(r.spec.columns.map((x: any) => x.id)).toEqual(['end', 'd1', 'd0']);
  });
  const bad: [string, any[], string][] = [
    ['set on an unknown id', [{ op: 'set', id: 'nope', fields: { label: 'x' } }], 'ops[0].id'],
    ['fields.id', [{ op: 'set', id: 'pay', fields: { id: 'x' } }], 'ops[0].fields.id'],
    [
      'null on a required field',
      [{ op: 'set', id: 'pay', fields: { label: null } }],
      'ops[0].fields.label',
    ],
    [
      'an unknown field',
      [{ op: 'set', id: 'pay', fields: { colour: 'red' } }],
      'ops[0].fields.colour',
    ],
    [
      'add with a used id',
      [{ op: 'add', in: 'boxes', item: { id: 'pay', row: 'cust', col: 'd1', label: 'x' } }],
      'ops[0].item.id',
    ],
    [
      'add with after in another collection',
      [{ op: 'add', in: 'rows', item: { id: 'bank' }, after: 'e1' }],
      'ops[0].after',
    ],
    ['delete of a row used by a box', [{ op: 'delete', id: 'agent' }], 'ops[0].id'],
    ['delete of an unknown id', [{ op: 'delete', id: 'nope' }], 'ops[0].id'],
    ['move of an unknown id', [{ op: 'move', id: 'nope', after: null }], 'ops[0].id'],
    [
      'move after an element of another collection',
      [{ op: 'move', id: 'end', after: 'e1' }],
      'ops[0].after',
    ],
    [
      'a failing second op',
      [
        { op: 'set', id: 'pay', fields: { label: 'ok' } },
        { op: 'delete', id: 'ghost' },
      ],
      'ops[1].id',
    ],
  ];
  for (const [what, ops, path] of bad)
    it(`${what}: ok false, first issue at ${path}`, async () => {
      const r = await run(ops);
      expect(r.ok).toBe(false);
      expect(r.issues[0].path).toBe(path);
    });
  it('a row used only by a zone cannot be deleted either', async () => {
    const spec = await parsed(
      edit(base(), (c) => {
        c.rows.push({ id: 'spare' });
        c.zones = [{ id: 'z', rows: ['spare', 'spare'], cols: ['d0', 'd0'] }];
      }),
    );
    const r = await run([{ op: 'delete', id: 'spare' }], spec);
    expect(r.ok).toBe(false);
    expect(r.issues[0].path).toBe('ops[0].id');
  });
  it('malformed ops never throw and are refused at the paths of C6 (no spec. prefix)', async () => {
    const cases: [unknown, string | undefined][] = [
      ['x', 'ops'],
      [null, 'ops'],
      [undefined, 'ops'],
      [5, 'ops'],
      [{}, 'ops'],
      [[], 'ops'],
      [[null], 'ops[0]'],
      [[5], 'ops[0]'],
      [[{}], 'ops[0].op'],
      [[{ op: 'fly' }], 'ops[0].op'],
      [[{ op: 'set' }], undefined],
      [[{ op: 'move', id: 'pay' }], 'ops[0].after'],
      [[{ op: 'delete', id: 'pay', extra: 1 }], 'ops[0].extra'],
    ];
    for (const [ops, path] of cases) {
      const r = await run(ops);
      expect(r.ok, JSON.stringify(ops)).toBe(false);
      expect(r.issues.length).toBeGreaterThan(0);
      if (path !== undefined) expect(r.issues[0].path, JSON.stringify(ops)).toBe(path);
    }
  });
  it('is deterministic: the same base and ops give the same spec, whatever the key order of the ops', async () => {
    const ops = [
      { op: 'set', id: 'pay', fields: { label: 'A', body: 'B' } },
      { op: 'add', in: 'boxes', item: { id: 'n', row: 'cust', col: 'd1', label: 'N' } },
    ];
    const a = await run(ops);
    const b = await run(
      ops.map((o) =>
        Object.fromEntries(
          Object.entries(o)
            .reverse()
            .map(([k, v]) => [
              k,
              v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse()) : v,
            ]),
        ),
      ),
    );
    expect(JSON.stringify(b.spec)).toBe(JSON.stringify(a.spec));
  });
  it('property: deleting any box of PLUS(2) removes exactly the edges that touch it and nothing else', async () => {
    const { applyPatch } = await load(PATCH);
    const spec = await parsed(plus(2));
    const ids: string[] = spec.boxes.map((b: any) => b.id);
    await fc.assert(
      fc.property(fc.constantFrom(...ids), (id) => {
        const touching = spec.edges.filter((e: any) => e.from === id || e.to === id).length;
        const r = applyPatch(spec, [{ op: 'delete', id }]);
        expect(r.ok).toBe(true);
        expect(r.removedEdges).toBe(touching);
        expect(r.spec.boxes.map((b: any) => b.id)).toEqual(ids.filter((x) => x !== id));
        expect(r.spec.edges).toHaveLength(spec.edges.length - touching);
        expect(r.spec.edges.every((e: any) => e.from !== id && e.to !== id)).toBe(true);
        expect(r.spec.rows).toEqual(spec.rows);
        expect(r.spec.columns).toEqual(spec.columns);
      }),
      { numRuns: 20 },
    );
  });
});

describe('canvasChecks(spec, theme, layout?, opts?)', () => {
  const checks = async (raw: unknown, theme: 'light' | 'dark', withLayout: boolean, opts?: any) => {
    const spec = await parsed(raw);
    const layout = withLayout ? (await load(LAYOUT)).layoutCanvas(spec, { theme }) : undefined;
    const { canvasChecks } = await load(CHECKS);
    return canvasChecks(
      spec,
      theme,
      layout,
      opts ?? { deadline: Date.now() + 5_000, now: () => Date.now() },
    );
  };
  const sortedPlain = (f: any[]) => sortedFindings(plain(f));
  it('BASE: no findings with or without a layout, both themes', async () => {
    for (const theme of ['light', 'dark'] as const) {
      expect(await checks(base(), theme, false)).toEqual([]);
      expect(await checks(base(), theme, true)).toEqual([]);
    }
  });
  it('without a layout: spec-phase codes only; with a layout: layout-phase codes too', async () => {
    const s = edit(base(), (c) => {
      c.boxes[2].body = www(60); // text-clipped (layout phase)
      c.boxes[3].color = 'red'; // colour-unexplained (spec phase)
    });
    const spec = await checks(s, 'light', false);
    expect(spec.map((f: any) => f.code)).toEqual(['canvas-colour-unexplained']);
    const full = await checks(s, 'light', true);
    expect(full.map((f: any) => f.code).sort()).toEqual([
      'canvas-colour-unexplained',
      'canvas-text-clipped',
    ]);
    const layoutOnly = full.find((f: any) => f.code === 'canvas-text-clipped');
    expect(layoutOnly).toMatchObject({
      severity: 'warn',
      path: 'boxes[2].body',
      hint: HINTS['canvas-text-clipped'],
    });
  });
  it('findings carry code, severity, path, the fixed hint, and related only for overlap and zone-overlap', async () => {
    const s = edit(base(), (c) => c.boxes.push({ id: 'x', row: 'agent', col: 'd1', label: 'x' }));
    const f = await checks(s, 'light', false);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({
      code: 'canvas-overlap',
      severity: 'error',
      path: 'boxes[4]',
      related: ['boxes[2]'],
      hint: HINTS['canvas-overlap'],
    });
  });
  it('the contrast codes depend on the theme checked: #b91c1c is fine on the light page and fails on the dark page', async () => {
    const s = edit(base(), (c) => {
      c.edges[0].color = '#b91c1c';
      c.legend.push({ id: 'l3', label: 'Error path', color: '#b91c1c' }); // explained, so only contrast can fire
    });
    expect(await checks(s, 'light', false)).toEqual([]);
    const dark = await checks(s, 'dark', false);
    expect(dark.map((f: any) => f.code).sort()).toEqual([
      'canvas-contrast',
      'canvas-line-contrast',
    ]);
  });
  it('layout-phase: a straight edge through a box and crossings above the threshold', async () => {
    const through = await checks(
      edit(line(), (c) => (c.edges[0].route = 'straight')),
      'light',
      true,
    );
    expect(sortedPlain(through)).toEqual([
      {
        code: 'canvas-arrow-through-box',
        severity: 'error',
        path: 'edges[0]',
        related: ['boxes[1]'],
      },
    ]);
    const crossing = await checks(plus(4), 'light', true);
    expect(sortedPlain(crossing)).toEqual([
      { code: 'canvas-crossings', severity: 'warn', path: 'edges' },
    ]);
    expect(await checks(plus(3), 'light', true)).toEqual([]);
  });
  it('agrees with the independent oracle on spec-phase findings for BASE variants', async () => {
    const variants = [
      edit(base(), (c) => delete c.legend),
      edit(base(), (c) => (c.boxes[3].color = 'red')),
      edit(base(), (c) => (c.edges[0].color = '#ffff66')),
      edit(base(), (c) => c.legend.push({ id: 'l3', label: 'P', color: 'purple' })),
      edit(base(), (c) => c.boxes.push({ id: 'x', row: 'cust', col: 'd0', label: 'x' })),
    ];
    for (const v of variants) {
      const f = await checks(v, 'light', false);
      expect(sortedPlain(f), JSON.stringify(v).slice(0, 80)).toEqual(
        sortedFindings(oracle(v, 'light')),
      );
      expect(f.every((x: any) => S_CODES.includes(x.code))).toBe(true);
    }
  });
  it('a deadline that has already passed: the rules are skipped and one info item checks-incomplete at (root) is returned', async () => {
    const f = await checks(
      edit(base(), (c) => delete c.legend),
      'light',
      false,
      {
        deadline: 5,
        now: () => 1000,
      },
    );
    expect(f.map((x: any) => x.code)).toEqual(['checks-incomplete']);
    expect(f[0]).toMatchObject({
      severity: 'info',
      path: '(root)',
      hint: HINTS['checks-incomplete'],
    });
  });
  it('does not change a frozen spec or layout', async () => {
    const spec = deepFreeze(await parsed(base()));
    const layout = deepFreeze((await load(LAYOUT)).layoutCanvas(spec, { theme: 'light' }));
    const { canvasChecks } = await load(CHECKS);
    expect(
      canvasChecks(spec, 'light', layout, { deadline: Date.now() + 5000, now: () => Date.now() }),
    ).toEqual([]);
  });
  it('no finding string holds spec text: codes, severities, hints and index paths only', async () => {
    const s = edit(base(), (c) => {
      c.title = 'zqxtitle';
      c.boxes[3].color = 'red';
      c.boxes[3].label = 'zqxlabel';
      c.boxes[2].body = `zqx ${www(59)}`;
      c.edges[0].label = wwwCut(16, 80);
      c.boxes.push({ id: 'zqxbox', row: 'agent', col: 'd1', label: 'zqxoverlap' });
    });
    const f = await checks(s, 'light', true);
    expect(f.length).toBeGreaterThan(2);
    expect(JSON.stringify(f)).not.toMatch(/zqx/i);
  });
});

describe('the emit cap of the shared check engine (RunOptions.cap)', () => {
  const rule = (code: string, severity: string, run: (i: any, emit: any) => void): any => ({
    code,
    severity,
    hint: `fixed hint of ${code}`,
    run,
  });
  const lifecycleInput = (states: number, transitions: number): any => ({
    initial: 's0',
    states: Array.from({ length: states }, (_, i) => ({ id: `s${i}`, label: `State ${i}` })),
    transitions: Array.from({ length: transitions }, (_, i) => ({
      from: 's0',
      to: 's0',
      event: `e${i}`,
    })),
  });
  const listOf = (r: any): any[] => (Array.isArray(r) ? r : (r.findings ?? r.items));
  const greedy = rule('rule-greedy', 'warn', (_i, emit) => {
    for (let i = 0; i < 100_000; i++) emit(`boxes[${i}]`);
  });
  const after = rule('rule-after', 'info', (_i, emit) => emit('legend'));

  it('cap given: a rule is stopped at exactly `cap` emits (more than states plus transitions), the next rule still runs, and checks-incomplete is added once', async () => {
    const { runChecks } = await load(ENGINE);
    const out = listOf(
      runChecks([greedy, after], lifecycleInput(1, 1), { deadline: 1e9, now: () => 0, cap: 7 }),
    );
    expect(out.filter((f: any) => f.code === 'rule-greedy')).toHaveLength(7);
    expect(out.some((f: any) => f.code === 'rule-after')).toBe(true);
    expect(out.filter((f: any) => f.code === 'checks-incomplete')).toHaveLength(1);
  });
  it('cap given: a smaller cap than states plus transitions also wins', async () => {
    const { runChecks } = await load(ENGINE);
    const out = listOf(
      runChecks([greedy], lifecycleInput(5, 5), { deadline: 1e9, now: () => 0, cap: 3 }),
    );
    expect(out.filter((f: any) => f.code === 'rule-greedy')).toHaveLength(3);
  });
  it('cap given: an input without states and transitions (a canvas input) works', async () => {
    const { runChecks } = await load(ENGINE);
    const input = { boxes: [], edges: [], rows: [], columns: [] };
    const out = listOf(runChecks([greedy, after], input, { deadline: 1e9, now: () => 0, cap: 4 }));
    expect(out.filter((f: any) => f.code === 'rule-greedy')).toHaveLength(4);
    expect(out.some((f: any) => f.code === 'rule-after')).toBe(true);
  });
  it('a rule that stays within the cap reports everything and no checks-incomplete', async () => {
    const { runChecks } = await load(ENGINE);
    const few = rule('rule-few', 'warn', (_i, emit) => {
      for (let i = 0; i < 4; i++) emit(`boxes[${i}]`);
    });
    const out = listOf(
      runChecks([few], lifecycleInput(1, 1), { deadline: 1e9, now: () => 0, cap: 4 }),
    );
    expect(out).toHaveLength(4);
  });
  it('no cap given: the default is unchanged, states plus transitions of the input (lifecycle behaviour)', async () => {
    const { runChecks } = await load(ENGINE);
    const out = listOf(runChecks([greedy], lifecycleInput(3, 2), { deadline: 1e9, now: () => 0 }));
    expect(out.filter((f: any) => f.code === 'rule-greedy')).toHaveLength(5);
    expect(out.filter((f: any) => f.code === 'checks-incomplete')).toHaveLength(1);
  });
});

describe('CANVAS_COLOURS: the palette passes the contrast gate by construction', () => {
  /** C2: CANVAS_COLOURS[name][theme] = { fill, stroke, text }. */
  const entry = (pal: any, name: string, theme: 'light' | 'dark'): any => pal?.[name]?.[theme];
  it('has the eight named colours', async () => {
    const { CANVAS_COLOURS } = await load(CANVAS);
    const names = Object.keys(CANVAS_COLOURS).sort();
    expect(names).toEqual([...NAMED].sort());
  });
  for (const theme of ['light', 'dark'] as const)
    it(`${theme}: text on fill is at least 4.5:1 and the stroke on the page at least 4.5:1`, async () => {
      const { CANVAS_COLOURS } = await load(CANVAS);
      for (const name of NAMED) {
        const c = entry(CANVAS_COLOURS, name, theme);
        expect(c, `${name} ${theme}`).toBeDefined();
        for (const k of ['fill', 'stroke', 'text'])
          expect(c[k], `${name} ${theme} ${k}`).toMatch(/^#[0-9a-fA-F]{6}$/);
        expect(contrast(c.text, c.fill), `${name} ${theme} text on fill`).toBeGreaterThanOrEqual(
          4.5,
        );
        expect(
          contrast(c.stroke, PAGE[theme]),
          `${name} ${theme} stroke on page`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
});
