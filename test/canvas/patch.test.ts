/* eslint-disable @typescript-eslint/no-explicit-any */
// The patch form (spec section 2): spec = { base, ops } through render_diagram. The base name rule and the base file as
// untrusted input, each op with its error paths, and the equivalence with a full send of the merged spec (file names and
// bytes, stats except durationMs, checks). The sources are the files the server saved itself.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callTool } from '../helpers/draw.ts';
import {
  base,
  clone,
  cp,
  differences,
  edit,
  errorOf,
  line,
  openCanvas,
  readSource,
  reordered,
  sourceName,
  sourcePath,
  type Canvas,
  type Rendered,
} from '../helpers/canvas.ts';
import { base as lifecycleBase } from '../helpers/lifecycle.ts';

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

// The BASE render every patch starts from is made on first use (inside a test, so that a failure is reported by the
// tests that need it instead of skipping the file).
let baseOnce: Promise<Rendered> | undefined;
const getBase = (): Promise<Rendered> => (baseOnce ??= cv.drawn(base()));
const getBaseName = async (): Promise<string> => sourceName(await getBase());

const outCount = (out: string): number =>
  existsSync(out) ? readdirSync(out, { recursive: true }).length : 0;

/** A patch that must be refused with INVALID_INPUT at `spec.<path>`. */
async function refusedAt(ops: unknown, path: string, baseName?: string): Promise<any> {
  const r = await cv.patch(baseName ?? (await getBaseName()), ops);
  expect(r.isError, `accepted: ${JSON.stringify(r.structuredContent ?? r).slice(0, 300)}`).toBe(
    true,
  );
  expect(errorOf(r).code, JSON.stringify(errorOf(r)).slice(0, 300)).toBe('INVALID_INPUT');
  expect(errorOf(r).path, JSON.stringify(errorOf(r)).slice(0, 300)).toBe(`spec.${path}`);
  expect(errorOf(r).issues[0].path).toBe(`spec.${path}`);
  return errorOf(r);
}
/** The patch result must equal a full send of `merged` (names, bytes, stats except durationMs, checks). */
async function expectEquivalent(
  baseName: string,
  ops: unknown,
  merged: unknown,
  extra: Record<string, unknown> = {},
): Promise<Rendered> {
  const p = await cv.patched(baseName, ops, extra);
  const f = await cv.drawn(merged, extra);
  expect(differences(p, f)).toEqual([]);
  expect(f.sc.patch).toBeUndefined();
  return p;
}

describe('set', () => {
  it('BASE, then set pay.label: same file names, bytes, stats (except durationMs) and checks as BASE with that label sent in full; patch.applied 1', async () => {
    const ops = [{ op: 'set', id: 'pay', fields: { label: 'Refund paid' } }];
    const merged = edit(base(), (c) => (c.boxes[2].label = 'Refund paid'));
    const p = await expectEquivalent(await getBaseName(), ops, merged);
    expect(p.sc.kind).toBe('canvas');
    expect(p.sc.patch).toEqual({ applied: 1, removedEdges: 0 });
    expect(p.names).not.toEqual((await getBase()).names); // a different picture has a different name
  });
  it('the saved source of a patch is the merged full spec, so patches chain', async () => {
    const p = await cv.patched(await getBaseName(), [
      { op: 'set', id: 'pay', fields: { label: 'Refund paid' } },
    ]);
    const src = readSource(p);
    expect(Object.keys(src).sort()).toEqual(['diagram', 'spec']);
    expect(src.diagram).toBe('canvas');
    expect(src.spec.boxes[2].label).toBe('Refund paid');
    expect(src.spec.boxes).toHaveLength(4);
    expect(src.spec.base).toBeUndefined();
    expect(src.spec.ops).toBeUndefined();
  });
  it('several ops in one call apply in order; patch.applied counts them', async () => {
    const ops = [
      { op: 'set', id: 'pay', fields: { label: 'First' } },
      { op: 'set', id: 'pay', fields: { label: 'Second', body: 'Detail' } },
      { op: 'set', id: 'e3', fields: { label: 'then', style: 'dashed' } },
    ];
    const merged = edit(base(), (c) => {
      c.boxes[2].label = 'Second';
      c.boxes[2].body = 'Detail';
      c.edges[2].label = 'then';
      c.edges[2].style = 'dashed';
    });
    const p = await expectEquivalent(await getBaseName(), ops, merged);
    expect(p.sc.patch.applied).toBe(3);
  });
  it('null removes an optional field (color, body, label), and a removed field equals a spec that never had it', async () => {
    const ops = [
      { op: 'set', id: 'pay', fields: { color: null } },
      { op: 'set', id: 'e1', fields: { label: null } },
    ];
    const merged = edit(base(), (c) => {
      delete c.boxes[2].color;
      delete c.edges[0].label;
    });
    const p = await expectEquivalent(await getBaseName(), ops, merged);
    expect(readSource(p).spec.boxes[2]).not.toHaveProperty('color');
    expect(readSource(p).spec.edges[0]).not.toHaveProperty('label');
  });
  it('set works on a row, a column, a zone and a legend entry', async () => {
    const withZone = await cv.drawn(
      edit(base(), (c) => (c.zones = [{ id: 'z1', rows: ['cust', 'agent'], cols: ['d0', 'd0'] }])),
    );
    const ops = [
      { op: 'set', id: 'cust', fields: { label: 'Shopper', color: 'blue' } },
      { op: 'set', id: 'd1', fields: { label: 'Later' } },
      { op: 'set', id: 'z1', fields: { label: 'Start', color: 'teal' } },
      { op: 'set', id: 'l1', fields: { label: 'Needs a call' } },
    ];
    const merged = edit(base(), (c) => {
      c.zones = [{ id: 'z1', rows: ['cust', 'agent'], cols: ['d0', 'd0'] }];
      Object.assign(c.rows[0], { label: 'Shopper', color: 'blue' });
      c.columns[1].label = 'Later';
      Object.assign(c.zones[0], { label: 'Start', color: 'teal' });
      c.legend[0].label = 'Needs a call';
    });
    await expectEquivalent(sourceName(withZone), ops, merged);
  });
  it('moving a box with set (row and col fields) is a shallow merge too', async () => {
    const merged = edit(base(), (c) => (c.boxes[2].row = 'cust'));
    await expectEquivalent(
      await getBaseName(),
      [{ op: 'set', id: 'pay', fields: { row: 'cust' } }],
      merged,
    );
  });

  it('set on id nope: INVALID_INPUT at spec.ops[0].id', async () => {
    await refusedAt([{ op: 'set', id: 'nope', fields: { label: 'x' } }], 'ops[0].id');
  });
  it('fields holding id: at spec.ops[0].fields.id', async () => {
    await refusedAt([{ op: 'set', id: 'pay', fields: { id: 'x' } }], 'ops[0].fields.id');
  });
  it('null on a required field: at spec.ops[0].fields.label', async () => {
    await refusedAt([{ op: 'set', id: 'pay', fields: { label: null } }], 'ops[0].fields.label');
    await refusedAt([{ op: 'set', id: 'e1', fields: { from: null } }], 'ops[0].fields.from');
  });
  it('a field unknown for that element: at spec.ops[0].fields.colour (and a box field on an edge)', async () => {
    await refusedAt([{ op: 'set', id: 'pay', fields: { colour: 'red' } }], 'ops[0].fields.colour');
    await refusedAt([{ op: 'set', id: 'e1', fields: { shape: 'box' } }], 'ops[0].fields.shape');
  });
  it('the index of the failing op is reported: the second op is at ops[1]', async () => {
    await refusedAt(
      [
        { op: 'set', id: 'pay', fields: { label: 'ok' } },
        { op: 'set', id: 'ghost', fields: { label: 'x' } },
      ],
      'ops[1].id',
    );
  });
  it('a field value that breaks the schema is refused after merging, at the path in the merged spec', async () => {
    await refusedAt([{ op: 'set', id: 'pay', fields: { color: '#fff' } }], 'boxes[2].color');
    await refusedAt([{ op: 'set', id: 'pay', fields: { row: 'nope' } }], 'boxes[2].row');
    await refusedAt([{ op: 'set', id: 'ask', fields: { colSpan: 9 } }], 'boxes[0].colSpan');
  });
  it('a hostile character in a set value is refused at the merged path', async () => {
    await refusedAt(
      [{ op: 'set', id: 'pay', fields: { label: `a${cp(0x202e)}b` } }],
      'boxes[2].label',
    );
  });
  it('a refused patch writes nothing', async () => {
    await getBase();
    const before = outCount(cv.server.out);
    await cv.patch(await getBaseName(), [{ op: 'set', id: 'nope', fields: { label: 'x' } }]);
    await cv.patch(await getBaseName(), [{ op: 'set', id: 'pay', fields: { color: '#fff' } }]);
    expect(outCount(cv.server.out)).toBe(before);
  });
});

describe('delete', () => {
  it('delete check: equals BASE without check, e1 and e2; patch.removedEdges 2', async () => {
    const merged = edit(base(), (c) => {
      c.boxes = c.boxes.filter((b: any) => b.id !== 'check');
      c.edges = c.edges.filter((e: any) => e.id !== 'e1' && e.id !== 'e2');
    });
    const p = await expectEquivalent(await getBaseName(), [{ op: 'delete', id: 'check' }], merged);
    expect(p.sc.patch).toEqual({ applied: 1, removedEdges: 2 });
    expect(p.sc.stats).toMatchObject({ boxes: 3, edges: 1 });
  });
  it('deleting a box with a loop counts the loop once', async () => {
    const withLoop = await cv.drawn(
      edit(base(), (c) => c.edges.push({ id: 'loop', from: 'pay', to: 'pay' })),
    );
    const p = await cv.patched(sourceName(withLoop), [{ op: 'delete', id: 'pay' }]);
    // e2 (check -> pay), e3 (pay -> told) and the loop
    expect(p.sc.patch.removedEdges).toBe(3);
    expect(p.sc.stats.edges).toBe(1);
  });
  it('deleting an edge, a legend entry or a zone never cascades (removedEdges 0 and nothing else changes)', async () => {
    const withZone = await cv.drawn(
      edit(base(), (c) => (c.zones = [{ id: 'z1', rows: ['cust', 'cust'], cols: ['d0', 'd0'] }])),
    );
    const name = sourceName(withZone);
    for (const [id, check] of [
      ['e2', (s: any) => (s.edges = s.edges.filter((e: any) => e.id !== 'e2'))],
      ['l2', (s: any) => (s.legend = s.legend.filter((l: any) => l.id !== 'l2'))],
      ['z1', (s: any) => delete s.zones],
    ] as const) {
      const p = await cv.patched(name, [{ op: 'delete', id }]);
      expect(p.sc.patch, id).toEqual({ applied: 1, removedEdges: 0 });
      const src = readSource(p).spec;
      const expected = edit(readSource(withZone).spec, check);
      expect(src.boxes).toEqual(expected.boxes);
      expect(src.edges).toEqual(expected.edges);
    }
  });
  it('deleting an unused row or column is fine (add it first, then delete it, in one call)', async () => {
    const ops = [
      { op: 'add', in: 'rows', item: { id: 'tmp', label: 'Temp' } },
      { op: 'add', in: 'columns', item: { id: 'tmpc' } },
      { op: 'delete', id: 'tmp' },
      { op: 'delete', id: 'tmpc' },
    ];
    const p = await expectEquivalent(await getBaseName(), ops, base());
    expect(p.sc.patch).toEqual({ applied: 4, removedEdges: 0 });
  });
  it('delete row agent (boxes use it): INVALID_INPUT at spec.ops[0].id', async () => {
    await refusedAt([{ op: 'delete', id: 'agent' }], 'ops[0].id');
  });
  it('delete column d0 (boxes use it): at spec.ops[0].id; a column used only by a zone is also refused', async () => {
    await refusedAt([{ op: 'delete', id: 'd0' }], 'ops[0].id');
    const zoned = await cv.drawn(
      edit(base(), (c) => {
        c.columns.push({ id: 'spare' });
        c.zones = [{ id: 'z1', rows: ['cust', 'cust'], cols: ['spare', 'spare'] }];
      }),
    );
    await refusedAt([{ op: 'delete', id: 'spare' }], 'ops[0].id', sourceName(zoned));
  });
  it('delete of an unknown id: at spec.ops[0].id', async () => {
    await refusedAt([{ op: 'delete', id: 'ghost' }], 'ops[0].id');
  });
});

describe('add', () => {
  it('a row after cust, a box in it and an edge, in one call: equals the full send', async () => {
    const ops = [
      { op: 'add', in: 'rows', item: { id: 'bank', label: 'Bank' }, after: 'cust' },
      { op: 'add', in: 'boxes', item: { id: 'ledger', row: 'bank', col: 'd1', label: 'Ledger' } },
      { op: 'add', in: 'edges', item: { id: 'e4', from: 'pay', to: 'ledger', label: 'books' } },
    ];
    const merged = edit(base(), (c) => {
      c.rows.splice(1, 0, { id: 'bank', label: 'Bank' });
      c.boxes.push({ id: 'ledger', row: 'bank', col: 'd1', label: 'Ledger' });
      c.edges.push({ id: 'e4', from: 'pay', to: 'ledger', label: 'books' });
    });
    const p = await expectEquivalent(await getBaseName(), ops, merged);
    expect(p.sc.patch).toEqual({ applied: 3, removedEdges: 0 });
    expect(p.sc.stats).toMatchObject({ rows: 3, boxes: 5, edges: 4 });
    expect(readSource(p).spec.rows.map((r: any) => r.id)).toEqual(['cust', 'bank', 'agent']);
  });
  it('add without after appends; after puts the item right behind the named element', async () => {
    const ops = [
      { op: 'add', in: 'columns', item: { id: 'mid', label: 'Middle' }, after: 'd0' },
      { op: 'add', in: 'columns', item: { id: 'last', label: 'Last' } },
    ];
    const p = await cv.patched(await getBaseName(), ops);
    expect(readSource(p).spec.columns.map((c: any) => c.id)).toEqual([
      'd0',
      'mid',
      'd1',
      'end',
      'last',
    ]);
  });
  it('add into zones and legend', async () => {
    const ops = [
      {
        op: 'add',
        in: 'zones',
        item: { id: 'z1', label: 'Opening', rows: ['cust', 'agent'], cols: ['d0', 'd0'] },
      },
      { op: 'add', in: 'legend', item: { id: 'l3', label: 'Zone', color: 'blue' }, after: 'l1' },
    ];
    const merged = edit(base(), (c) => {
      c.zones = [{ id: 'z1', label: 'Opening', rows: ['cust', 'agent'], cols: ['d0', 'd0'] }];
      c.legend.splice(1, 0, { id: 'l3', label: 'Zone', color: 'blue' });
    });
    await expectEquivalent(await getBaseName(), ops, merged);
  });
  it('an op may use an element added by an earlier op in the same call, and may re-add a deleted id', async () => {
    const ops = [
      { op: 'delete', id: 'told' },
      {
        op: 'add',
        in: 'boxes',
        item: { id: 'told', row: 'cust', col: 'end', label: 'Back again' },
      },
      { op: 'add', in: 'edges', item: { id: 'e3', from: 'pay', to: 'told' } },
      { op: 'set', id: 'told', fields: { label: 'Told again' } },
    ];
    const p = await cv.patched(await getBaseName(), ops);
    const spec = readSource(p).spec;
    expect(spec.boxes.map((b: any) => b.id)).toEqual(['ask', 'check', 'pay', 'told']);
    expect(spec.boxes[3].label).toBe('Told again');
    expect(p.sc.patch.removedEdges).toBe(1); // e3 went with the box, then a new e3 was added
    expect(spec.edges.map((e: any) => e.id)).toEqual(['e1', 'e2', 'e3']);
  });
  it('add with an id already used: at spec.ops[0].item.id (also an id of another collection)', async () => {
    await refusedAt(
      [{ op: 'add', in: 'boxes', item: { id: 'pay', row: 'cust', col: 'd1', label: 'Again' } }],
      'ops[0].item.id',
    );
    await refusedAt([{ op: 'add', in: 'rows', item: { id: 'd0' } }], 'ops[0].item.id');
  });
  it('add with after naming an element of another collection (e1 into rows): at spec.ops[0].after; an unknown after too', async () => {
    await refusedAt([{ op: 'add', in: 'rows', item: { id: 'bank' }, after: 'e1' }], 'ops[0].after');
    await refusedAt(
      [{ op: 'add', in: 'rows', item: { id: 'bank' }, after: 'ghost' }],
      'ops[0].after',
    );
  });
  it('an item that breaks the schema is refused after merging, at the merged path', async () => {
    await refusedAt(
      [{ op: 'add', in: 'boxes', item: { id: 'x', row: 'nope', col: 'd0', label: 'X' } }],
      'boxes[4].row',
    );
    await refusedAt(
      [{ op: 'add', in: 'edges', item: { id: 'x', from: 'pay', to: 'ghost' } }],
      'edges[3].to',
    );
  });
});

describe('move', () => {
  it('move column end with after null: the column order is end d0 d1; equals the full send', async () => {
    const merged = edit(base(), (c) => c.columns.unshift(c.columns.pop()));
    const p = await expectEquivalent(
      await getBaseName(),
      [{ op: 'move', id: 'end', after: null }],
      merged,
    );
    expect(readSource(p).spec.columns.map((c: any) => c.id)).toEqual(['end', 'd0', 'd1']);
    expect(p.sc.patch).toEqual({ applied: 1, removedEdges: 0 });
  });
  it('move after a named element of the same collection; boxes, edges and rows reorder inside their own array', async () => {
    const ops = [
      { op: 'move', id: 'd0', after: 'd1' },
      { op: 'move', id: 'cust', after: 'agent' },
      { op: 'move', id: 'ask', after: 'told' },
      { op: 'move', id: 'e1', after: 'e3' },
    ];
    const p = await cv.patched(await getBaseName(), ops);
    const s = readSource(p).spec;
    expect(s.columns.map((x: any) => x.id)).toEqual(['d1', 'd0', 'end']);
    expect(s.rows.map((x: any) => x.id)).toEqual(['agent', 'cust']);
    expect(s.boxes.map((x: any) => x.id)).toEqual(['check', 'pay', 'told', 'ask']);
    expect(s.edges.map((x: any) => x.id)).toEqual(['e2', 'e3', 'e1']);
  });
  it('move changes which box is the earlier one for the overlap check (order is meaningful)', async () => {
    const crowded = await cv.drawn(
      edit(base(), (c) => c.boxes.push({ id: 'x', row: 'agent', col: 'd1', label: 'X' })),
    );
    const p = await cv.patched(sourceName(crowded), [{ op: 'move', id: 'x', after: null }]);
    const it = p.sc.checks.items.find((i: any) => i.code === 'canvas-overlap');
    expect(it.path).toBe('boxes[3]'); // pay is now the later box
    expect(it.related).toEqual(['boxes[0]']);
  });
  it('move with an unknown id: at spec.ops[0].id; after in another collection: at spec.ops[0].after', async () => {
    await refusedAt([{ op: 'move', id: 'ghost', after: null }], 'ops[0].id');
    await refusedAt([{ op: 'move', id: 'end', after: 'e1' }], 'ops[0].after');
    await refusedAt([{ op: 'move', id: 'end', after: 'ghost' }], 'ops[0].after');
  });
});

describe('chains and checks on a patched result', () => {
  it('a patch of a patch of a patch works, each equal to the full send of its merged spec', async () => {
    const step1 = await cv.patched(await getBaseName(), [
      { op: 'set', id: 'pay', fields: { label: 'Paid' } },
    ]);
    const step2 = await cv.patched(sourceName(step1), [
      { op: 'add', in: 'columns', item: { id: 'extra', label: 'Extra' } },
    ]);
    const step3 = await cv.patched(sourceName(step2), [
      { op: 'set', id: 'told', fields: { col: 'extra' } },
    ]);
    const merged = edit(base(), (c) => {
      c.boxes[2].label = 'Paid';
      c.columns.push({ id: 'extra', label: 'Extra' });
      c.boxes[3].col = 'extra';
    });
    expect(differences(step3, await cv.drawn(merged))).toEqual([]);
    expect(step3.sc.patch).toEqual({ applied: 1, removedEdges: 0 });
  });
  it('a patch result with an overlap is rendered, and canvas-overlap is in its checks', async () => {
    const p = await cv.patched(await getBaseName(), [
      { op: 'add', in: 'boxes', item: { id: 'x', row: 'agent', col: 'd1', label: 'Collides' } },
    ]);
    const it = p.sc.checks.items.find((i: any) => i.code === 'canvas-overlap');
    expect(it).toMatchObject({ path: 'boxes[4]', related: ['boxes[2]'] });
    expect(p.sc.warnings).toContain('1 check error(s): see checks');
    expect(p.svg.startsWith('<svg')).toBe(true);
  });
  it('the theme of the patch call decides the picture, like any render', async () => {
    const light = await cv.patched(await getBaseName(), [
      { op: 'set', id: 'pay', fields: { label: 'Paid' } },
    ]);
    const dark = await cv.patched(
      await getBaseName(),
      [{ op: 'set', id: 'pay', fields: { label: 'Paid' } }],
      { theme: 'dark' },
    );
    const darkFull = await cv.drawn(
      edit(base(), (c) => (c.boxes[2].label = 'Paid')),
      { theme: 'dark' },
    );
    expect(dark.svg).not.toBe(light.svg);
    expect(differences(dark, darkFull)).toEqual([]);
  });
  it('a name prefix applies to patch results as to full sends', async () => {
    const ops = [{ op: 'set', id: 'pay', fields: { label: 'Paid' } }];
    const merged = edit(base(), (c) => (c.boxes[2].label = 'Paid'));
    const p = await cv.patched(await getBaseName(), ops, { name: 'my.refund' });
    for (const n of p.names) expect(n).toMatch(/^my\.refund-canvas-[0-9a-f]{8,}\.(svg|png|json)$/);
    expect(differences(p, await cv.drawn(merged, { name: 'my.refund' }))).toEqual([]);
  });
  it('the same patch twice, and with the keys of every object reordered, gives the same bytes', async () => {
    const ops = [
      { op: 'set', id: 'pay', fields: { label: 'Paid', body: 'Detail' } },
      { op: 'add', in: 'boxes', item: { id: 'n', row: 'cust', col: 'd1', label: 'New' } },
    ];
    const a = await cv.patched(await getBaseName(), ops);
    const b = await cv.patched(await getBaseName(), clone(ops));
    const c = await cv.patched(await getBaseName(), reordered(ops));
    for (const x of [b, c]) expect(differences(x, a)).toEqual([]);
  });
  it('a second server process gives the same patch result', async () => {
    const other = await openCanvas();
    try {
      const a = await other.drawn(base());
      const ops = [{ op: 'set', id: 'pay', fields: { label: 'Paid' } }];
      const x = await cv.patched(await getBaseName(), ops);
      const y = await other.patched(sourceName(a), ops);
      expect(differences(y, x)).toEqual([]);
    } finally {
      await other.close();
    }
  }, 120_000);
  it('the result of a patch has the fields of a render result plus patch (numbers only)', async () => {
    const p = await cv.patched(await getBaseName(), [
      { op: 'set', id: 'pay', fields: { label: 'Paid' } },
    ]);
    expect(Object.keys(p.sc).sort()).toEqual(
      ['checks', 'files', 'kind', 'patch', 'stats']
        .concat(p.sc.warnings ? ['warnings'] : [])
        .sort(),
    );
    expect(Object.keys(p.sc.patch).sort()).toEqual(['applied', 'removedEdges']);
    expect(typeof p.sc.patch.applied).toBe('number');
    expect(typeof p.sc.patch.removedEdges).toBe('number');
  });
});

describe('the base name rule and the base file', () => {
  const ops = [{ op: 'set', id: 'pay', fields: { label: 'x' } }];
  for (const name of [
    '../x.json',
    '/tmp/a.json',
    'a/b/c.json',
    './x.json',
    '2026-12-03/../x.json',
    'x.txt',
    'x',
    '.json',
    'a b.json',
    `${'a'.repeat(161)}.json`,
    `x.json${cp(0)}`,
    '..\\x.json',
    '20261203/x.json',
    '2026-12-03/sub/x.json',
  ])
    it(`base ${JSON.stringify(name)}: INVALID_INPUT at spec.base`, async () => {
      await refusedAt(ops, 'base', name);
    });
  it('base that is not a string, or absent, is INVALID_INPUT at spec.base', async () => {
    for (const b of [5, null, ['x.json'], { a: 1 }]) {
      const r = await cv.render({ base: b, ops }, { preview: false });
      expect(errorOf(r).code).toBe('INVALID_INPUT');
      expect(errorOf(r).path).toBe('spec.base');
    }
  });
  it('an absent name that passes the rule: NOT_FOUND', async () => {
    const r = await cv.patch('canvas-0000000000000000.json', ops);
    expect(r.isError).toBe(true);
    expect(errorOf(r).code).toBe('NOT_FOUND');
    const day = await cv.patch('2026-12-03/canvas-0000000000000000.json', ops);
    expect(errorOf(day).code).toBe('NOT_FOUND');
  });
  it('a name with a day folder works when the file is there (the daily layout)', async () => {
    cv.writeOut('2026-12-03/canvas-copy.json', readFileSync(sourcePath(await getBase())));
    const ops2 = [{ op: 'set', id: 'pay', fields: { label: 'Refund paid' } }];
    const merged = edit(base(), (c) => (c.boxes[2].label = 'Refund paid'));
    await expectEquivalent('2026-12-03/canvas-copy.json', ops2, merged);
  });
  it('a lifecycle source file as base: INVALID_INPUT at spec.base', async () => {
    const lc = await callTool(cv.server, 'render_diagram', {
      kind: 'lifecycle',
      spec: lifecycleBase(),
      preview: false,
    });
    expect(lc.isError, JSON.stringify(lc.structuredContent)).toBeFalsy();
    const name = lc.structuredContent.files
      .find((f: any) => f.kind === 'source')
      .path.split('/')
      .pop();
    await refusedAt(ops, 'base', name);
  });
  it('a file that is not JSON: INVALID_INPUT at spec.base', async () => {
    cv.writeOut('not-json.json', '{ this is not json');
    await refusedAt(ops, 'base', 'not-json.json');
    cv.writeOut('array.json', '[1,2,3]');
    await refusedAt(ops, 'base', 'array.json');
  });
  it('a JSON file whose diagram is not "canvas": INVALID_INPUT at spec.base', async () => {
    cv.writeOut('other.json', JSON.stringify({ diagram: 'swot', spec: {} }));
    await refusedAt(ops, 'base', 'other.json');
    cv.writeOut('nodiagram.json', JSON.stringify({ spec: base() }));
    await refusedAt(ops, 'base', 'nodiagram.json');
  });
  it('a canvas source edited to hold U+0007 in boxes[0].label: INVALID_INPUT at spec.boxes[0].label (the base is revalidated as untrusted)', async () => {
    const edited = await cv.drawn(base());
    const src = JSON.parse(readFileSync(sourcePath(edited), 'utf8'));
    src.spec.boxes[0].label = `a${cp(7)}b`;
    cv.writeOut('tampered-label.json', JSON.stringify(src));
    await refusedAt(ops, 'boxes[0].label', 'tampered-label.json');
  });
  it('other tampering is caught by the same schema: a box in a row that does not exist, an unknown key, too many boxes', async () => {
    const src = JSON.parse(readFileSync(sourcePath(await getBase()), 'utf8'));
    const t1 = clone(src);
    t1.spec.boxes[1].row = 'nowhere';
    cv.writeOut('tampered-row.json', JSON.stringify(t1));
    await refusedAt(ops, 'boxes[1].row', 'tampered-row.json');
    const t2 = clone(src);
    t2.spec.extra = 1;
    cv.writeOut('tampered-key.json', JSON.stringify(t2));
    await refusedAt(ops, 'extra', 'tampered-key.json');
    const t3 = clone(src);
    t3.spec.boxes = Array.from({ length: 121 }, (_, i) => ({
      id: `b${i}`,
      row: 'cust',
      col: 'd0',
      label: 'x',
    }));
    cv.writeOut('tampered-cap.json', JSON.stringify(t3));
    await refusedAt(ops, 'boxes', 'tampered-cap.json');
  });
  it('a tampered base that is valid is just rendered from: edits made by hand are picked up', async () => {
    const src = JSON.parse(readFileSync(sourcePath(await getBase()), 'utf8'));
    src.spec.boxes[0].label = 'Edited by hand';
    cv.writeOut('hand-edited.json', JSON.stringify(src));
    const merged = edit(base(), (c) => {
      c.boxes[0].label = 'Edited by hand';
      c.boxes[2].label = 'Refund paid';
    });
    await expectEquivalent(
      'hand-edited.json',
      [{ op: 'set', id: 'pay', fields: { label: 'Refund paid' } }],
      merged,
    );
  });
  it('a source file above 512 KB: LIMIT_EXCEEDED', async () => {
    const src = JSON.parse(readFileSync(sourcePath(await getBase()), 'utf8'));
    src.pad = 'x'.repeat(600 * 1024);
    cv.writeOut('big.json', JSON.stringify(src));
    const r = await cv.patch('big.json', ops);
    expect(r.isError).toBe(true);
    expect(errorOf(r).code).toBe('LIMIT_EXCEEDED');
  });
  it('a symlink in the output directory named like a source is refused (to a file inside and to a file outside)', async () => {
    await getBase();
    const before = outCount(cv.server.out);
    mkdirSync(cv.server.out, { recursive: true });
    symlinkSync(sourcePath(await getBase()), join(cv.server.out, 'canvas-link-inside.json'));
    const outside = join(cv.server.out, '..', 'outside.json');
    writeFileSync(outside, readFileSync(sourcePath(await getBase())));
    symlinkSync(outside, join(cv.server.out, 'canvas-link-outside.json'));
    for (const n of ['canvas-link-inside.json', 'canvas-link-outside.json']) {
      const r = await cv.patch(n, ops);
      expect(r.isError, n).toBe(true);
      expect(errorOf(r).code, n).toBe('PATH_DENIED');
    }
    // two symlinks were added by this test, nothing else was written
    expect(outCount(cv.server.out)).toBe(before + 2);
  });
  it('a base outside the output directory is never read, even when the name is a path to a real file', async () => {
    const src = sourcePath(await getBase());
    for (const n of [src, `../${src.split('/').pop()}`, `${cv.server.out}/${await getBaseName()}`])
      await refusedAt(ops, 'base', n);
  });
  it('validate_diagram with a patch form: INVALID_INPUT at base (validate takes full specs only)', async () => {
    const v = await cv.validate({ base: await getBaseName(), ops });
    expect(v.isError).toBe(true);
    expect(errorOf(v).code).toBe('INVALID_INPUT');
    expect(errorOf(v).path).toBe('base');
    expect(errorOf(v).issues[0].path).toBe('base');
  });
  it('base together with full-form keys: INVALID_INPUT whose first issue is at spec.<key>, the unknown key that sorts first (C6)', async () => {
    const name = await getBaseName();
    const t = await cv.render({ base: name, ops, title: 'Also full' }, { preview: false });
    expect(errorOf(t).code).toBe('INVALID_INPUT');
    expect(errorOf(t).issues[0].path).toBe('spec.title');
    const r = await cv.render({ base: name, ops, rows: [] }, { preview: false });
    expect(errorOf(r).issues[0].path).toBe('spec.rows');
    const both = await cv.render(
      { base: name, ops, title: 'x', rows: [], boxes: [] },
      { preview: false },
    );
    expect(errorOf(both).issues[0].path).toBe('spec.boxes'); // code-unit order: boxes, rows, title
  });
  it('malformed ops are INVALID_INPUT at the paths of C6: ops missing, not an array or empty at spec.ops; a non-object element at spec.ops[i]; unknown op at .op; missing or unknown key at .<key>', async () => {
    const cases: [unknown, string][] = [
      [[], 'spec.ops'],
      ['not an array', 'spec.ops'],
      [null, 'spec.ops'],
      [[null], 'spec.ops[0]'],
      [[5], 'spec.ops[0]'],
      [[{ op: 'fly', id: 'pay' }], 'spec.ops[0].op'],
      [[{ op: 'set', id: 'pay' }], 'spec.ops[0].fields'],
      [[{ op: 'move', id: 'pay' }], 'spec.ops[0].after'],
      [[{ op: 'add', in: 'nodes', item: { id: 'q' } }], 'spec.ops[0].in'],
      [[{ op: 'delete', id: 'pay', extra: 1 }], 'spec.ops[0].extra'],
    ];
    for (const [bad, path] of cases) {
      const r = await cv.patch(await getBaseName(), bad);
      expect(r.isError, JSON.stringify(bad)).toBe(true);
      expect(errorOf(r).code).toBe('INVALID_INPUT');
      expect(errorOf(r).path, JSON.stringify(bad)).toBe(path);
    }
    const missing = await cv.render({ base: await getBaseName() }, { preview: false });
    expect(errorOf(missing).code).toBe('INVALID_INPUT');
    expect(errorOf(missing).path).toBe('spec.ops');
  });
  it('the sample base is untouched by patches: patching it does not modify the source file', async () => {
    const before = readFileSync(sourcePath(await getBase()), 'utf8');
    await cv.patched(await getBaseName(), [{ op: 'set', id: 'pay', fields: { label: 'Other' } }]);
    expect(readFileSync(sourcePath(await getBase()), 'utf8')).toBe(before);
  });
  it('LINE: patching a layout-phase result (a straight edge through a box) keeps the layout findings of the full send', async () => {
    const d = await cv.drawn(line());
    const p = await cv.patched(sourceName(d), [
      { op: 'set', id: 'x', fields: { route: 'straight' } },
    ]);
    const f = await cv.drawn(edit(line(), (c) => (c.edges[0].route = 'straight')));
    expect(differences(p, f)).toEqual([]);
    expect(p.sc.checks.items.map((i: any) => i.code)).toContain('canvas-arrow-through-box');
  });
});
