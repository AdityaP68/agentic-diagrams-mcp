/* eslint-disable @typescript-eslint/no-explicit-any */
// The canvas spec schema (spec section 1) through the two tools: every schema rule is INVALID_INPUT at the exact path
// (validate_diagram: relative to the spec; render_diagram: prefixed with `spec.`), over-cap input is refused before zod
// walks it, hostile characters are refused at their path, and nothing is written for a rejected spec.
import { existsSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HOSTILE,
  NAMED,
  TEXT_PATHS,
  atCaps,
  base,
  clone,
  cp,
  edit,
  errorOf,
  openCanvas,
  textSpec,
  type Canvas,
} from '../helpers/canvas.ts';

const outCount = (out: string): number =>
  existsSync(out) ? readdirSync(out, { recursive: true }).length : 0;

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

/** Both tools must refuse the spec with INVALID_INPUT at `path`; returns the validate_diagram error. */
async function refused(spec: unknown, path: string): Promise<any> {
  const v = await cv.validate(spec);
  expect(
    v.isError,
    `validate_diagram accepted: ${JSON.stringify(v.structuredContent).slice(0, 300)}`,
  ).toBe(true);
  expect(errorOf(v).code).toBe('INVALID_INPUT');
  expect(errorOf(v).path, JSON.stringify(errorOf(v)).slice(0, 300)).toBe(path);
  expect(errorOf(v).issues[0].path).toBe(path);
  const r = await cv.render(spec, { preview: false });
  expect(r.isError, 'render_diagram accepted').toBe(true);
  expect(errorOf(r).code).toBe('INVALID_INPUT');
  expect(errorOf(r).path, JSON.stringify(errorOf(r)).slice(0, 300)).toBe(`spec.${path}`);
  expect(errorOf(r).issues[0].path).toBe(`spec.${path}`);
  return errorOf(v);
}

describe('the canvas kind is known to both tools', () => {
  it('render_diagram lists canvas in its kind enum', async () => {
    const tools = await cv.server.client.listTools();
    const t = tools.tools.find((x) => x.name === 'render_diagram')!;
    expect((t.inputSchema as any).properties.kind.enum).toContain('canvas');
  });

  it('BASE is valid; stats count the spec and checks are empty', async () => {
    const v = await cv.validate(base());
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
    expect(v.structuredContent).toEqual({
      valid: true,
      kind: 'canvas',
      stats: { boxes: 4, edges: 3, rows: 2, columns: 3, zones: 0, legend: 2 },
      checks: { counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 },
    });
  });

  it('a minimal spec (one row, one column, one box, no edges) is accepted', async () => {
    const s = {
      title: 'One',
      rows: [{ id: 'r' }],
      columns: [{ id: 'c' }],
      boxes: [{ id: 'b', row: 'r', col: 'c', label: 'Only' }],
      edges: [],
    };
    const v = await cv.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
    // edges, zones and legend may also be left out entirely (0..200, 0..16, 0..16)
    const noEdges: any = clone(s);
    delete noEdges.edges;
    expect((await cv.validate(noEdges)).isError).toBeFalsy();
  });

  it('every shape, every end, every style, every side and every named colour is accepted', async () => {
    const s = base();
    const shapes = [
      'rounded',
      'box',
      'diamond',
      'circle',
      'pill',
      'note',
      'cylinder',
      'person',
      'bullseye',
    ];
    s.rows = [{ id: 'r1' }, { id: 'r2' }];
    s.columns = Array.from({ length: shapes.length }, (_, i) => ({ id: `c${i}` }));
    s.boxes = shapes.map((shape, i) => ({
      id: `b${i}`,
      row: 'r1',
      col: `c${i}`,
      label: shape,
      shape,
    }));
    const ends = [
      'none',
      'arrow',
      'open',
      'triangle-hollow',
      'diamond',
      'diamond-filled',
      'crow-one',
      'crow-many',
      'crow-zero-many',
      'circle',
    ];
    const styles = ['solid', 'dashed', 'dotted', 'thick'];
    s.edges = ends.map((end, i) => ({
      id: `e${i}`,
      from: 'b0',
      to: 'b1',
      head: end,
      tail: ends[(i + 1) % ends.length],
      style: styles[i % 4],
      color: NAMED[i % NAMED.length],
      route: 'auto',
      exit: ['n', 'e', 's', 'w'][i % 4],
      enter: ['n', 'e', 's', 'w'][(i + 1) % 4],
    }));
    s.legend = NAMED.map((n, i) => ({ id: `l${i}`, label: n, color: n }));
    s.rows = NAMED.map((n, i) => ({ id: `r${i}`, label: n, color: n }));
    s.boxes.forEach((b: any) => (b.row = 'r0'));
    s.zones = NAMED.map((n, i) => ({
      id: `z${i}`,
      rows: ['r0', 'r0'],
      cols: ['c0', 'c0'],
      color: n,
    }));
    const v = await cv.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 400)).toBeFalsy();
  });
});

describe('id rules (one namespace across rows, columns, boxes, edges, zones and legend)', () => {
  it('box id d0 (a column id), appended: at boxes[4].id', async () => {
    const s = base();
    s.boxes.push({ id: 'd0', row: 'cust', col: 'd1', label: 'Clash' });
    await refused(s, 'boxes[4].id');
  });

  const clashes: [string, (s: any) => void, string][] = [
    ['two rows', (s) => s.rows.push({ id: 'cust' }), 'rows[2].id'],
    ['a column equal to a row', (s) => s.columns.push({ id: 'agent' }), 'columns[3].id'],
    [
      'two boxes',
      (s) => s.boxes.push({ id: 'pay', row: 'cust', col: 'd1', label: 'Again' }),
      'boxes[4].id',
    ],
    [
      'an edge equal to a box',
      (s) => s.edges.push({ id: 'ask', from: 'ask', to: 'pay' }),
      'edges[3].id',
    ],
    ['an edge equal to a row', (s) => (s.edges[0].id = 'cust'), 'edges[0].id'],
    [
      'a zone equal to an edge',
      (s) => (s.zones = [{ id: 'e1', rows: ['cust', 'cust'], cols: ['d0', 'd0'] }]),
      'zones[0].id',
    ],
    ['a legend entry equal to a box', (s) => (s.legend[1].id = 'told'), 'legend[1].id'],
    ['a legend entry equal to an edge', (s) => (s.legend[0].id = 'e3'), 'legend[0].id'],
  ];
  for (const [what, mutate, path] of clashes)
    it(`duplicate id, ${what}: at the later ${path}`, async () => {
      await refused(edit(base(), mutate), path);
    });

  for (const [what, id] of [
    ['an at sign', '@a'],
    ['a colon', 'a:b'],
    ['a dot', 'a.b'],
    ['a space', 'a b'],
    ['an angle bracket', '<b>'],
    ['a non-ASCII letter', `caf${cp(0xe9)}`],
    ['an empty string', ''],
    ['65 characters', 'a'.repeat(65)],
  ] as const) {
    it(`box id with ${what}: at boxes[1].id`, async () => {
      await refused(
        edit(base(), (s) => (s.boxes[1].id = id)),
        'boxes[1].id',
      );
    });
  }
  it('row, column, edge, zone and legend ids follow the same rule', async () => {
    await refused(
      edit(base(), (s) => (s.rows[1].id = 'a b')),
      'rows[1].id',
    );
    await refused(
      edit(base(), (s) => (s.columns[2].id = 'a/b')),
      'columns[2].id',
    );
    await refused(
      edit(base(), (s) => (s.edges[1].id = 'a.b')),
      'edges[1].id',
    );
    await refused(
      edit(base(), (s) => (s.legend[0].id = '')),
      'legend[0].id',
    );
  });
  it('a 64 character id and ids with dashes, underscores and digits are fine', async () => {
    const s = base();
    s.boxes[0].id = 'a'.repeat(64);
    s.edges[0].from = 'a'.repeat(64);
    s.boxes[3].id = 'a-b_C9';
    s.edges[2].to = 'a-b_C9';
    const v = await cv.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
  });
});

describe('cross references and spans', () => {
  it('a box row that is not a row id: at boxes[i].row', async () => {
    await refused(
      edit(base(), (s) => (s.boxes[2].row = 'nope')),
      'boxes[2].row',
    );
  });
  it('a box row that is a column id (wrong collection): at boxes[i].row', async () => {
    await refused(
      edit(base(), (s) => (s.boxes[2].row = 'd0')),
      'boxes[2].row',
    );
  });
  it('a box col that is not a column id: at boxes[i].col', async () => {
    await refused(
      edit(base(), (s) => (s.boxes[0].col = 'nope')),
      'boxes[0].col',
    );
  });

  it('a column span past the last column: at boxes[i].colSpan (check at d0 with 4; told at end with 2)', async () => {
    await refused(
      edit(base(), (s) => (s.boxes[1].colSpan = 4)),
      'boxes[1].colSpan',
    );
    await refused(
      edit(base(), (s) => (s.boxes[3].colSpan = 2)),
      'boxes[3].colSpan',
    );
  });
  it('a row span past the last row: at boxes[i].rowSpan', async () => {
    await refused(
      edit(base(), (s) => (s.boxes[0].rowSpan = 3)),
      'boxes[0].rowSpan',
    );
    await refused(
      edit(base(), (s) => (s.boxes[1].rowSpan = 2)),
      'boxes[1].rowSpan',
    );
  });
  it('C1: check (d0, index 0) with colSpan 3 is schema-valid and gives canvas-overlap at boxes[2], related boxes[1]', async () => {
    const v = await cv.validate(edit(base(), (s) => (s.boxes[1].colSpan = 3)));
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
    const it = v.structuredContent.checks.items.find((i: any) => i.code === 'canvas-overlap');
    expect(it).toMatchObject({ path: 'boxes[2]', related: ['boxes[1]'] });
  });
  it('a span that ends exactly on the last row or column is fine (index + span = count)', async () => {
    const s = base();
    s.boxes[0].rowSpan = 2; // cust (0) + 2 = 2 rows
    s.boxes[3].colSpan = 1;
    s.boxes[1].colSpan = 3; // d0 (0) + 3 = 3 columns (it overlaps `pay`, which is a check finding, not a schema error)
    const v = await cv.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
  });
  for (const [what, v] of [
    ['0', 0],
    ['25', 25],
    ['a fraction', 1.5],
    ['a string', '2'],
  ] as const)
    it(`rowSpan ${what}: at boxes[0].rowSpan`, async () => {
      await refused(
        edit(base(), (s) => (s.boxes[0].rowSpan = v)),
        'boxes[0].rowSpan',
      );
    });
  it('colSpan 0: at boxes[0].colSpan', async () => {
    await refused(
      edit(base(), (s) => (s.boxes[0].colSpan = 0)),
      'boxes[0].colSpan',
    );
  });

  it('an edge from or to that is not a box id: at edges[i].from / .to (a row id is not a box id)', async () => {
    await refused(
      edit(base(), (s) => (s.edges[1].from = 'nope')),
      'edges[1].from',
    );
    await refused(
      edit(base(), (s) => (s.edges[2].to = 'nope')),
      'edges[2].to',
    );
    await refused(
      edit(base(), (s) => (s.edges[0].to = 'cust')),
      'edges[0].to',
    );
  });
  it('from equal to to is allowed (a loop)', async () => {
    const s = edit(base(), (c) => c.edges.push({ id: 'loop', from: 'pay', to: 'pay' }));
    const v = await cv.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
    expect(v.structuredContent.stats.edges).toBe(4);
  });

  const zone = (rows: [string, string], cols: [string, string]) => ({
    id: 'z1',
    rows,
    cols,
  });
  it('zone rows in the wrong order: at zones[0].rows', async () => {
    await refused(
      edit(base(), (s) => (s.zones = [zone(['agent', 'cust'], ['d0', 'd0'])])),
      'zones[0].rows',
    );
  });
  it('zone cols in the wrong order: at zones[0].cols', async () => {
    await refused(
      edit(base(), (s) => (s.zones = [zone(['cust', 'cust'], ['d1', 'd0'])])),
      'zones[0].cols',
    );
  });
  it('zone ids that do not exist in their collection: at zones[i].rows / .cols', async () => {
    await refused(
      edit(base(), (s) => (s.zones = [zone(['cust', 'nope'], ['d0', 'd0'])])),
      'zones[0].rows',
    );
    await refused(
      edit(base(), (s) => (s.zones = [zone(['cust', 'cust'], ['d0', 'agent'])])),
      'zones[0].cols',
    );
  });
  it('a single-cell zone and a zone over the whole grid are fine', async () => {
    const s = edit(base(), (c) => {
      c.zones = [
        zone(['cust', 'cust'], ['d0', 'd0']),
        { ...zone(['cust', 'agent'], ['d0', 'end']), id: 'z2' },
      ];
    });
    const v = await cv.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
  });

  it('a legend entry with only id and label: at legend[0]', async () => {
    await refused(
      edit(base(), (s) => (s.legend = [{ id: 'l1', label: 'Nothing' }])),
      'legend[0]',
    );
    await refused(
      edit(base(), (s) => s.legend.push({ id: 'l3', label: 'Nothing' })),
      'legend[2]',
    );
  });
  it('a legend entry with a shape alone, a style alone or strong alone is fine; strong: false is not', async () => {
    const s = edit(base(), (c) => {
      c.legend = [
        { id: 'l1', label: 'Shape', shape: 'diamond' },
        { id: 'l2', label: 'Style', style: 'dashed' },
        { id: 'l3', label: 'Strong', strong: true },
      ];
    });
    const v = await cv.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
    await refused(
      edit(base(), (c) => (c.legend = [{ id: 'l1', label: 'Weak', strong: false }])),
      'legend[0].strong',
    );
  });
  it('a legend style `solid` is not one of dashed, dotted, thick: at legend[0].style', async () => {
    await refused(
      edit(base(), (c) => (c.legend = [{ id: 'l1', label: 'Plain', style: 'solid' }])),
      'legend[0].style',
    );
  });

  it('route straight with exit: at edges[i].exit; with enter: at edges[i].enter', async () => {
    await refused(
      edit(base(), (s) => Object.assign(s.edges[1], { route: 'straight', exit: 'n' })),
      'edges[1].exit',
    );
    await refused(
      edit(base(), (s) => Object.assign(s.edges[2], { route: 'straight', enter: 'w' })),
      'edges[2].enter',
    );
  });
  it('route auto (or absent) with exit and enter is fine; a side outside n e s w is not', async () => {
    const s = edit(base(), (c) => Object.assign(c.edges[1], { exit: 'n', enter: 's' }));
    expect((await cv.validate(s)).isError).toBeFalsy();
    await refused(
      edit(base(), (c) => (c.edges[1].exit = 'up')),
      'edges[1].exit',
    );
  });
});

describe('keys and values', () => {
  for (const key of ['audience', 'views', 'notes', 'extra'] as const)
    it(`unknown top-level key ${key}: at that key`, async () => {
      await refused(
        edit(base(), (s) => (s[key] = [])),
        key,
      );
    });
  it('unknown keys on a row, column, box, edge, zone and legend entry: at that key', async () => {
    await refused(
      edit(base(), (s) => (s.rows[0].extra = 1)),
      'rows[0].extra',
    );
    await refused(
      edit(base(), (s) => (s.columns[1].extra = 1)),
      'columns[1].extra',
    );
    await refused(
      edit(base(), (s) => (s.boxes[2].x = 10)),
      'boxes[2].x',
    );
    await refused(
      edit(base(), (s) => (s.edges[0].points = [])),
      'edges[0].points',
    );
    await refused(
      edit(base(), (s) => (s.legend[1].extra = 1)),
      'legend[1].extra',
    );
  });
  it('required fields: title, rows, columns, boxes, and per element id, row, col, label, from, to', async () => {
    for (const k of ['title', 'rows', 'columns', 'boxes'] as const)
      await refused(
        edit(base(), (s) => delete s[k]),
        k,
      );
    await refused(
      edit(base(), (s) => delete s.boxes[1].label),
      'boxes[1].label',
    );
    await refused(
      edit(base(), (s) => delete s.edges[0].from),
      'edges[0].from',
    );
  });
  it('empty rows, columns or boxes arrays (1..24, 1..24, 1..120): at that key', async () => {
    for (const k of ['rows', 'columns'] as const)
      await refused(
        edit(base(), (s) => (s[k] = [])),
        k,
      );
    await refused(
      edit(base(), (s) => (s.boxes = [])),
      'boxes',
    );
  });
  it('text over its length cap: at that path (title 120, takeaway 200, label 40/80, body 300, zone and legend 60)', async () => {
    await refused(
      edit(textSpec(), (s) => (s.title = 'x'.repeat(121))),
      'title',
    );
    await refused(
      edit(textSpec(), (s) => (s.takeaway = 'x'.repeat(201))),
      'takeaway',
    );
    await refused(
      edit(textSpec(), (s) => (s.rows[0].label = 'x'.repeat(41))),
      'rows[0].label',
    );
    await refused(
      edit(textSpec(), (s) => (s.columns[0].label = 'x'.repeat(41))),
      'columns[0].label',
    );
    await refused(
      edit(textSpec(), (s) => (s.boxes[0].label = 'x'.repeat(81))),
      'boxes[0].label',
    );
    await refused(
      edit(textSpec(), (s) => (s.boxes[2].body = 'x'.repeat(301))),
      'boxes[2].body',
    );
    await refused(
      edit(textSpec(), (s) => (s.edges[0].label = 'x'.repeat(81))),
      'edges[0].label',
    );
    await refused(
      edit(textSpec(), (s) => (s.zones[0].label = 'x'.repeat(61))),
      'zones[0].label',
    );
    await refused(
      edit(textSpec(), (s) => (s.legend[0].label = 'x'.repeat(61))),
      'legend[0].label',
    );
  });
  it('text exactly at its length cap is accepted', async () => {
    const s = textSpec();
    s.title = 'x'.repeat(120);
    s.takeaway = 'x'.repeat(200);
    s.rows[0].label = 'x'.repeat(40);
    s.boxes[0].label = 'x'.repeat(80);
    s.boxes[2].body = 'x'.repeat(300);
    s.zones[0].label = 'x'.repeat(60);
    s.legend[0].label = 'x'.repeat(60);
    const v = await cv.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
  });
  it('the lengths count code points, not UTF-16 units: 80 astral characters are a legal box label', async () => {
    const s = base();
    s.boxes[0].label = cp(0x1f600).repeat(80);
    expect((await cv.validate(s)).isError).toBeFalsy();
    s.boxes[0].label = cp(0x1f600).repeat(81);
    await refused(s, 'boxes[0].label');
  });
  it('wrong types: a number as a label, an object as a box', async () => {
    await refused(
      edit(base(), (s) => (s.boxes[0].label = 5)),
      'boxes[0].label',
    );
    await refused(
      edit(base(), (s) => (s.boxes[0].strong = 'yes')),
      'boxes[0].strong',
    );
    await refused(
      edit(base(), (s) => (s.edges[0].style = 'wavy')),
      'edges[0].style',
    );
    await refused(
      edit(base(), (s) => (s.boxes[0].shape = 'star')),
      'boxes[0].shape',
    );
    await refused(
      edit(base(), (s) => (s.edges[0].head = 'spike')),
      'edges[0].head',
    );
  });
});

describe('colour rules', () => {
  for (const bad of [
    '#fff',
    'Red',
    '#GGGGGG',
    '#ffffff00',
    'ffffff',
    'rgb(0,0,0)',
    '#12345',
    'navy',
  ])
    it(`box color ${JSON.stringify(bad)}: at boxes[2].color`, async () => {
      await refused(
        edit(base(), (s) => (s.boxes[2].color = bad)),
        'boxes[2].color',
      );
    });
  it('edge and legend colours follow the same rule', async () => {
    await refused(
      edit(base(), (s) => (s.edges[1].color = '#fff')),
      'edges[1].color',
    );
    await refused(
      edit(base(), (s) => (s.legend[0].color = 'Yellow')),
      'legend[0].color',
    );
  });
  it('rows and zones take named colours only: a hex colour is refused at rows[i].color / zones[i].color', async () => {
    await refused(
      edit(base(), (s) => (s.rows[0].color = '#aabbcc')),
      'rows[0].color',
    );
    await refused(
      edit(base(), (s) => {
        s.zones = [{ id: 'z1', rows: ['cust', 'cust'], cols: ['d0', 'd0'], color: '#aabbcc' }];
      }),
      'zones[0].color',
    );
  });
  it('named colours and hex in either case are accepted on boxes and edges (and named on rows and zones)', async () => {
    const s = base();
    s.boxes[0].color = '#AABBCC';
    s.boxes[3].color = '#aabbcc';
    s.edges[0].color = '#B91C1C';
    s.rows[0].color = 'teal';
    s.zones = [{ id: 'z1', rows: ['cust', 'agent'], cols: ['d0', 'd0'], color: 'purple' }];
    const v = await cv.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
  });
});

describe('hostile characters are refused at their path', () => {
  for (const [what, text] of HOSTILE)
    for (const [path, set] of TEXT_PATHS)
      it(`${what} in ${path}`, async () => {
        const s = textSpec();
        set(s, text);
        await refused(s, path);
      });

  it('markup characters, `]]>`, `-->`, `<script>` and astral characters are plain text, not an error', async () => {
    const s = textSpec();
    for (const [path, set] of TEXT_PATHS)
      set(s, `<script>]]>--> &amp; "q" ${cp(0x1f600)} ${path.length}`);
    const v = await cv.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 300)).toBeFalsy();
  });
  it('a rejected hostile text writes nothing', async () => {
    const before = outCount(cv.server.out);
    const s = textSpec();
    s.boxes[1].label = `a${cp(0x202e)}b`;
    const r = await cv.render(s, { preview: false });
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    expect(errorOf(r).path).toBe('spec.boxes[1].label');
    expect(outCount(cv.server.out)).toBe(before);
  });
});

describe('over-cap input is refused before zod walks it', () => {
  it('24 rows, 24 columns, 120 boxes (one per cell), 200 edges, 16 zones and 16 legend entries are accepted', async () => {
    const s = atCaps();
    expect(s.rows).toHaveLength(24);
    const v = await cv.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 400)).toBeFalsy();
    expect(v.structuredContent.stats).toEqual({
      boxes: 120,
      edges: 200,
      rows: 24,
      columns: 24,
      zones: 16,
      legend: 16,
    });
  });

  it('121 boxes whose first label is 500 characters: exactly one issue, at boxes, `<= 120 boxes`', async () => {
    const s = atCaps();
    s.boxes.push({ id: 'extra', row: 'r0', col: 'c23', label: 'x' });
    s.boxes[0].label = 'x'.repeat(500);
    const e = await refused(s, 'boxes');
    expect(e.issues).toHaveLength(1);
    expect(JSON.stringify(e)).toContain('<= 120 boxes');
    const r = errorOf(await cv.render(s, { preview: false }));
    expect(r.issues).toHaveLength(1);
    expect(JSON.stringify(r)).toContain('<= 120 boxes');
  });
  it('201 edges (with invalid elements): exactly one issue, at edges, `<= 200 edges`', async () => {
    const s = base();
    s.edges = Array.from({ length: 201 }, (_, i) => ({
      id: `x${i}`,
      from: 'nowhere',
      to: 'nowhere',
      label: 'y'.repeat(500),
    }));
    const e = await refused(s, 'edges');
    expect(e.issues).toHaveLength(1);
    expect(JSON.stringify(e)).toContain('<= 200 edges');
  });
  it('25 rows: exactly one issue, at rows, `<= 24 rows`', async () => {
    const s = base();
    s.rows = Array.from({ length: 25 }, (_, i) => ({ id: `q${i}`, label: 'y'.repeat(500) }));
    const e = await refused(s, 'rows');
    expect(e.issues).toHaveLength(1);
    expect(JSON.stringify(e)).toContain('<= 24 rows');
  });
  it('25 columns, 17 zones, 17 legend entries: one issue each, at that key', async () => {
    const cols = edit(base(), (s) => {
      s.columns = Array.from({ length: 25 }, (_, i) => ({ id: `q${i}`, label: 'y'.repeat(500) }));
    });
    const e1 = await refused(cols, 'columns');
    expect(e1.issues).toHaveLength(1);
    expect(JSON.stringify(e1)).toContain('<= 24 columns');
    const zones = edit(base(), (s) => {
      s.zones = Array.from({ length: 17 }, (_, i) => ({ id: `q${i}`, rows: ['x'], cols: ['y'] }));
    });
    const e2 = await refused(zones, 'zones');
    expect(e2.issues).toHaveLength(1);
    expect(JSON.stringify(e2)).toContain('<= 16 zones');
    const legend = edit(base(), (s) => {
      s.legend = Array.from({ length: 17 }, (_, i) => ({ id: `q${i}`, label: 'y'.repeat(500) }));
    });
    const e3 = await refused(legend, 'legend');
    expect(e3.issues).toHaveLength(1);
    expect(JSON.stringify(e3)).toContain('<= 16 legend');
  });
  it('several arrays over their cap: one issue in total, for the first in the order rows, columns, boxes, edges, zones, legend is reported at its key', async () => {
    const s = atCaps();
    s.columns.push({ id: 'cx' });
    s.boxes.push({ id: 'bx', row: 'r0', col: 'c23', label: 'x' });
    const v = await cv.validate(s);
    expect(errorOf(v).code).toBe('INVALID_INPUT');
    expect(errorOf(v).issues).toHaveLength(1);
    expect(errorOf(v).issues[0].path).toBe('columns');
  });

  it('more than 20,000 values: one issue at (root), before anything else is looked at', async () => {
    const s: any = base();
    s.notes = Array.from({ length: 20_001 }, (_, i) => i);
    const v = await cv.validate(s);
    expect(v.isError).toBe(true);
    expect(errorOf(v).code).toBe('INVALID_INPUT');
    expect(errorOf(v).issues).toHaveLength(1);
    expect(errorOf(v).issues[0].path).toBe('(root)');
    const r = await cv.render(s, { preview: false });
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    expect(errorOf(r).issues).toHaveLength(1);
    expect(errorOf(r).issues[0].path).toMatch(/(^|\.)\(root\)$|^spec$/);
  });
  it('nesting deeper than 24 is refused with one issue and no stack overflow', async () => {
    let deep: any = 1;
    for (let i = 0; i < 40; i++) deep = { a: deep };
    const s: any = base();
    s.notes = deep;
    const v = await cv.validate(s);
    expect(v.isError).toBe(true);
    expect(errorOf(v).code).toBe('INVALID_INPUT');
    expect(errorOf(v).issues).toHaveLength(1);
    expect(errorOf(v).issues[0].path).toBe('(root)');
  });
  it('101 ops: one issue at ops (spec.ops through render_diagram), before the base is read', async () => {
    const ops = Array.from({ length: 101 }, () => ({
      op: 'set',
      id: 'pay',
      fields: { label: 'x' },
    }));
    const r = await cv.render({ base: 'canvas-0000000000000000.json', ops }, { preview: false });
    expect(r.isError).toBe(true);
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    expect(errorOf(r).issues).toHaveLength(1);
    expect(errorOf(r).issues[0].path).toBe('spec.ops');
    expect(errorOf(r).path).toBe('spec.ops');
  });
  it('refused specs write nothing', async () => {
    const out = cv.server.out;
    const before = outCount(out);
    const s = atCaps();
    s.boxes.push({ id: 'extra', row: 'r0', col: 'c23', label: 'x' });
    expect(errorOf(await cv.render(s, { preview: false })).code).toBe('INVALID_INPUT');
    expect(
      errorOf(
        await cv.render(
          edit(base(), (t) => (t.boxes[0].row = 'nope')),
          { preview: false },
        ),
      ).code,
    ).toBe('INVALID_INPUT');
    expect(outCount(out)).toBe(before);
  });
});

describe('a spec is never changed by the call', () => {
  it('validate_diagram twice with the same input returns identical JSON, and the input object is untouched', async () => {
    const s = base();
    const copy = clone(s);
    const first = await cv.validate(s);
    expect(first.isError, JSON.stringify(first.structuredContent)).toBeFalsy();
    const a = JSON.stringify(first.structuredContent);
    const b = JSON.stringify((await cv.validate(clone(s))).structuredContent);
    expect(b).toBe(a);
    expect(s).toEqual(copy);
  });
});
