/* eslint-disable @typescript-eslint/no-explicit-any */
// lowerProcess (spec section 2), pure: ids, rows, columns, boxes, edges, boundary flows, the generated legend, and
// the invariant that every valid process spec lowers to a canvas spec that parses and has no spec-phase findings.
// Section 7 shape: lowerProcess(spec) returns { canvas, boxNode, columns }.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canvasChecks } from '../../src/diagrams/canvas-checks.ts';
import { parseCanvas } from '../../src/diagrams/canvas.ts';
import {
  PURCHASE_BOX_NODE,
  PURCHASE_COLUMNS,
  THEMES,
  allTypes,
  arbSpec,
  clone,
  cp,
  edit,
  flow,
  line,
  loadLower,
  loadParse,
  node,
  parsed,
  placement,
  proc,
  purchase,
  validFixtures,
} from '../helpers/process.ts';

async function lowered(raw: unknown): Promise<any> {
  const lowerProcess = await loadLower();
  return lowerProcess(await parsed(raw));
}
const boxes = (l: any): Map<string, any> => new Map(l.canvas.boxes.map((b: any) => [b.id, b]));
const columnsOf = (l: any): Record<string, number> =>
  Object.fromEntries(l.canvas.boxes.map((b: any) => [b.id.slice(2), Number(b.col.slice(1))]));
/** A canvas box with its absent fields dropped, so only set fields are compared. */
const pick = (b: any) => ({
  shape: b.shape,
  label: b.label,
  ...(b.body !== undefined ? { body: b.body } : {}),
  ...(b.color !== undefined ? { color: b.color } : {}),
  ...(b.strong ? { strong: true } : {}),
  ...(b.dashed ? { dashed: true } : {}),
});
const edgeFacts = (e: any) => ({
  from: e.from,
  to: e.to,
  label: e.label,
  style: e.style ?? 'solid',
  color: e.color,
  head: e.head ?? 'arrow',
  tail: e.tail ?? 'none',
  exit: e.exit,
});
const legendIds = (l: any): string[] => (l.canvas.legend ?? []).map((x: any) => x.id);

describe('PURCHASE lowered facts', () => {
  it('columns, boxNode and the column count', async () => {
    const l = await lowered(purchase());
    expect(columnsOf(l)).toEqual(PURCHASE_COLUMNS);
    expect(l.columns).toBe(7);
    expect(l.boxNode).toEqual(PURCHASE_BOX_NODE);
  });

  it('title; no takeaway; rows per lane in input order, system lanes grey; unlabelled columns c0..c6', async () => {
    const l = await lowered(purchase());
    expect(l.canvas.title).toBe('Purchase approval');
    expect(l.canvas.takeaway).toBeUndefined();
    expect(l.canvas.rows.map((r: any) => [r.id, r.label, r.color])).toEqual([
      ['lane-req', 'Requester', undefined],
      ['lane-mgr', 'Manager', undefined],
      ['lane-fin', 'Finance system', 'grey'],
    ]);
    expect(l.canvas.columns.map((c: any) => c.id)).toEqual(
      [0, 1, 2, 3, 4, 5, 6].map((i) => `c${i}`),
    );
    expect(l.canvas.columns.every((c: any) => c.label === undefined)).toBe(true);
  });

  it('takeaway is copied', async () => {
    const l = await lowered({ ...purchase(), takeaway: 'Nothing is bought unapproved' });
    expect(l.canvas.takeaway).toBe('Nothing is bought unapproved');
  });

  it('boxes in spec order of the non-boundary nodes, each in its lane row', async () => {
    const l = await lowered(purchase());
    const s = purchase();
    const plainNodes = s.nodes.filter((n: any) => n.attachedTo === undefined);
    expect(l.canvas.boxes.map((b: any) => b.id)).toEqual(plainNodes.map((n: any) => `n-${n.id}`));
    expect(l.canvas.boxes.map((b: any) => b.row)).toEqual(
      plainNodes.map((n: any) => `lane-${n.lane}`),
    );
  });

  it('one edge per flow, same index; f7 leaves the host and f10 carries the event label', async () => {
    const l = await lowered(purchase());
    expect(l.canvas.edges.map((e: any) => e.id)).toEqual(
      Array.from({ length: 11 }, (_, i) => `f${i}`),
    );
    expect(edgeFacts(l.canvas.edges[7])).toEqual({
      from: 'n-review',
      to: 'n-remind',
      label: 'No answer (after 2 days, continues)',
      style: 'thick',
      color: undefined,
      head: 'arrow',
      tail: 'circle',
      exit: 's',
    });
    expect(edgeFacts(l.canvas.edges[10])).toMatchObject({
      from: 'n-order',
      to: 'n-failed',
      label: 'Supplier refuses',
      style: 'thick',
      tail: 'circle',
      exit: 's',
    });
    expect(edgeFacts(l.canvas.edges[6])).toMatchObject({
      from: 'n-fix',
      to: 'n-review',
      style: 'dashed',
    });
    expect(edgeFacts(l.canvas.edges[3])).toEqual({
      from: 'n-ok',
      to: 'n-order',
      label: 'yes',
      style: 'solid',
      color: undefined,
      head: 'arrow',
      tail: 'none',
      exit: undefined,
    });
  });

  it('the legend keys in order', async () => {
    expect(legendIds(await lowered(purchase()))).toEqual([
      'k-success',
      'k-failure',
      'k-person',
      'k-system',
      'k-rework',
      'k-exception',
    ]);
  });
});

describe('boxes by type', () => {
  it('shape, label, body, colour, strong and dashed of every type', async () => {
    const b = boxes(await lowered(allTypes()));
    const expected: Record<string, any> = {
      st: { shape: 'circle', label: 'Request arrives' },
      tk: { shape: 'rounded', label: 'Check request', body: 'SLA: 1 day' },
      ut: { shape: 'rounded', label: 'Approve request', color: 'blue' },
      sy: { shape: 'rounded', label: 'Record request', body: 'SLA: 5 min', color: 'teal' },
      sp: { shape: 'box', label: 'Ship goods', strong: true },
      xq: { shape: 'diamond', label: 'In stock?' },
      xl: { shape: 'diamond', label: 'Which way' },
      an: { shape: 'diamond', label: '+' },
      tm: { shape: 'circle', label: 'Cooling off', body: 'after 2 days' },
      ms: { shape: 'circle', label: 'Reply arrives' },
      qu: { shape: 'pill', label: 'Manual queue', dashed: true },
      ok: { shape: 'bullseye', label: 'Done', color: 'green' },
      ko: { shape: 'bullseye', label: 'Refused', color: 'red' },
      nt: { shape: 'bullseye', label: 'Closed' },
      dflt: { shape: 'bullseye', label: 'Archived' },
      er: { shape: 'bullseye', label: 'Crash', color: 'red' },
    };
    // the canvas default shape is `rounded`
    for (const [id, want] of Object.entries(expected)) {
      const box = b.get(`n-${id}`);
      expect(box, id).toBeDefined();
      expect(pick({ ...box, shape: box.shape ?? 'rounded' }), id).toEqual(want);
    }
    expect(b.size).toBe(Object.keys(expected).length);
  });

  it('every legend entry in the fixed order with its fixed words and one feature', async () => {
    const l = await lowered(allTypes());
    expect(l.canvas.legend).toEqual([
      { id: 'k-success', color: 'green', label: 'Ends in success' },
      { id: 'k-failure', color: 'red', label: 'Ends in failure or error' },
      { id: 'k-person', color: 'blue', label: 'Done by a person' },
      { id: 'k-system', color: 'teal', label: 'Done by a system' },
      { id: 'k-sub', shape: 'box', strong: true, label: 'Subprocess' },
      { id: 'k-queue', shape: 'pill', label: 'Waits in a queue' },
      { id: 'k-rework', style: 'dashed', label: 'Goes back for rework' },
      { id: 'k-message', style: 'dotted', label: 'Message' },
      { id: 'k-exception', style: 'thick', label: 'Exception path (boundary event)' },
    ]);
  });

  it('no feature used: no legend key at all', async () => {
    const l = await lowered(line(4));
    expect(Object.hasOwn(l.canvas, 'legend') && l.canvas.legend !== undefined).toBe(false);
  });

  it('an unattached error alone brings k-failure', async () => {
    const l = await lowered(edit(line(3), (c) => (c.nodes[2].type = 'error')));
    expect(legendIds(l)).toEqual(['k-failure']);
  });

  it('message flows are dotted with an open head and keep their label', async () => {
    const l = await lowered(
      proc([node('x'), node('y')], [flow('x', 'y', { kind: 'message', label: 'ping' })]),
    );
    expect(edgeFacts(l.canvas.edges[0])).toEqual({
      from: 'n-x',
      to: 'n-y',
      label: 'ping',
      style: 'dotted',
      color: undefined,
      head: 'open',
      tail: 'none',
      exit: undefined,
    });
  });
});

describe('boundary flow labels', () => {
  const bound = (extra: Record<string, unknown>, type = 'timer') =>
    proc(
      [
        node('h'),
        { id: 'b', lane: 'a', type, attachedTo: 'h', label: 'Gone', ...extra },
        node('n'),
      ],
      [flow('b', 'n')],
    );
  const labelOf = async (s: unknown) => (await lowered(s)).canvas.edges[0].label;

  it('label alone; after; continues; both', async () => {
    expect(await labelOf(bound({}))).toBe('Gone');
    expect(await labelOf(bound({ interrupting: true }))).toBe('Gone');
    expect(await labelOf(bound({ after: '1 h' }))).toBe('Gone (after 1 h)');
    expect(await labelOf(bound({ interrupting: false }, 'message'))).toBe('Gone (continues)');
    expect(await labelOf(bound({ after: '1 h', interrupting: false }))).toBe(
      'Gone (after 1 h, continues)',
    );
  });

  it('the longest label is exactly 80 code points and the canvas accepts it, astral text included', async () => {
    for (const ch of ['x', cp(0x1f600)]) {
      const l = await lowered(
        bound({ label: ch.repeat(36), after: ch.repeat(24), interrupting: false }),
      );
      expect([...l.canvas.edges[0].label].length).toBe(80);
      expect(parseCanvas(clone(l.canvas)).ok).toBe(true);
    }
  });

  it('boundary events are not boxes', async () => {
    const l = await lowered(bound({}));
    expect(l.canvas.boxes.map((b: any) => b.id)).toEqual(['n-h', 'n-n']);
    expect(l.boxNode).toEqual([0, 2]);
  });
});

describe('column placement (P1)', () => {
  const place = async (s: unknown) => columnsOf(await lowered(s));

  it('LINE(n) takes n columns', async () => {
    const l = await lowered(line(6));
    expect(l.columns).toBe(6);
    expect(l.canvas.boxes.map((b: any) => b.col)).toEqual([0, 1, 2, 3, 4, 5].map((i) => `c${i}`));
  });

  it('message and rework flows are not in the rank graph (but are drawn)', async () => {
    const lanes = [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ];
    for (const kind of ['rework', 'message']) {
      const s = proc([node('x'), node('y', 'task', { lane: 'b' })], [flow('x', 'y', { kind })], {
        lanes,
      });
      const l = await lowered(s);
      expect(columnsOf(l)).toEqual({ x: 0, y: 0 });
      expect(l.columns).toBe(1);
      expect(l.canvas.edges).toHaveLength(1);
    }
  });

  it('a back edge found depth first from spec order is left out of the ranks and still drawn', async () => {
    const cycle = (first: string, second: string) =>
      proc([node(first), node(second)], [flow('x', 'y'), flow('y', 'x')]);
    expect(await place(cycle('x', 'y'))).toEqual({ x: 0, y: 1 });
    expect(await place(cycle('y', 'x'))).toEqual({ y: 0, x: 1 });
    expect((await lowered(cycle('x', 'y'))).canvas.edges).toHaveLength(2);
  });

  it('children are visited in flow order', async () => {
    // from r: the first flow decides whether p -> q or q -> p closes the cycle
    const s = (order: string[]) =>
      proc(
        [node('r'), node('p'), node('q')],
        [...order.map((t) => flow('r', t)), flow('p', 'q'), flow('q', 'p')],
      );
    expect(await place(s(['p', 'q']))).toEqual({ r: 0, p: 1, q: 2 });
    expect(await place(s(['q', 'p']))).toEqual({ r: 0, q: 1, p: 2 });
  });

  it('the lowest-index ready node goes first and takes the cell', async () => {
    const s = proc(
      [node('r'), node('first'), node('second')],
      [flow('r', 'second'), flow('r', 'first')],
    );
    expect(await place(s)).toEqual({ r: 0, first: 1, second: 2 });
  });

  it('a node waits for its predecessors even when its index is lower', async () => {
    const s = proc([node('z'), node('r')], [flow('r', 'z')]);
    expect(await place(s)).toEqual({ r: 0, z: 1 });
  });

  it('the longest path wins', async () => {
    const s = proc(
      [node('r'), node('m'), node('n'), node('z')],
      [flow('r', 'z'), flow('r', 'm'), flow('m', 'n'), flow('n', 'z')],
    );
    expect(await place(s)).toEqual({ r: 0, m: 1, n: 2, z: 3 });
  });

  it('a boundary target ranks after the host', async () => {
    const s = proc(
      [node('late'), node('r'), node('h'), node('b', 'error', { attachedTo: 'h' })],
      [flow('r', 'h'), flow('b', 'late')],
    );
    expect(await place(s)).toEqual({ r: 0, h: 1, late: 2 });
  });

  it('a boundary flow back to its own host does not loop', async () => {
    const s = proc([node('h'), node('b', 'timer', { attachedTo: 'h' })], [flow('b', 'h')]);
    expect(await place(s)).toEqual({ h: 0 });
  });

  it('dense cycles place without hanging and match the oracle', async () => {
    const nodes = Array.from({ length: 20 }, (_, i) => node(`n${i}`));
    const flows: any[] = [];
    for (let i = 0; i < 20; i++)
      for (let k = 1; k <= 6; k++) flows.push(flow(`n${i}`, `n${(i + k * 3) % 20}`));
    const s = proc(nodes, flows);
    expect(await place(s)).toEqual(Object.fromEntries(placement(s)));
  }, 20_000);
});

describe('pure and deterministic', () => {
  it('lowering twice gives the same value and does not change the spec', async () => {
    const lowerProcess = await loadLower();
    const spec = await parsed(allTypes());
    const before = JSON.stringify(spec);
    const a = JSON.stringify(lowerProcess(spec));
    expect(JSON.stringify(lowerProcess(spec))).toBe(a);
    expect(JSON.stringify(spec)).toBe(before);
  });

  it('no lowered id is built from a label', async () => {
    const s = edit(purchase(), (c) =>
      c.nodes.forEach((n: any, i: number) => (n.label = `Qq ${i}`)),
    );
    const l = await lowered(s);
    const ids = [l.canvas.rows, l.canvas.columns, l.canvas.boxes, l.canvas.edges, l.canvas.legend]
      .flat()
      .map((x: any) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^(lane-|n-|c\d+$|f\d+$|k-)/);
      expect(id).not.toContain('Qq');
    }
  });

  it('lane and node ids that start like lowered prefixes stay unique', async () => {
    const s = proc(
      [node('lane-a', 'task', { lane: 'n-x' }), node('c0', 'task', { lane: 'n-x' })],
      [flow('lane-a', 'c0')],
      { lanes: [{ id: 'n-x', label: 'X' }] },
    );
    const l = await lowered(s);
    expect(l.canvas.rows.map((r: any) => r.id)).toEqual(['lane-n-x']);
    expect(l.canvas.boxes.map((b: any) => b.id)).toEqual(['n-lane-a', 'n-c0']);
    expect(parseCanvas(clone(l.canvas)).ok).toBe(true);
  });
});

function invariant(l: any): void {
  const r = parseCanvas(clone(l.canvas));
  expect(r.ok, r.ok ? '' : JSON.stringify(r.issues).slice(0, 400)).toBe(true);
  if (!r.ok) return;
  for (const theme of THEMES) expect(canvasChecks(r.spec, theme)).toEqual([]);
}

describe('invariant: a valid process spec lowers to a clean canvas spec', () => {
  for (const [name, spec] of validFixtures())
    it(name, async () => {
      invariant(await lowered(spec));
    });

  it('property: generated valid specs (fixed seed) parse, lower, place like the oracle and stay clean', async () => {
    const parseProcess = await loadParse();
    const lowerProcess = await loadLower();
    fc.assert(
      fc.property(arbSpec({ plain: false }), (raw) => {
        const p = parseProcess(clone(raw));
        expect(p.ok, JSON.stringify(p.issues)?.slice(0, 400)).toBe(true);
        const l = lowerProcess(p.spec);
        invariant(l);
        const want = placement(raw);
        expect(columnsOf(l)).toEqual(Object.fromEntries(want));
        expect(l.columns).toBe(Math.max(...want.values()) + 1);
        expect(l.canvas.columns).toHaveLength(l.columns);
        expect(l.canvas.edges?.length ?? 0).toBe(raw.flows.length);
        expect(l.boxNode.map((i: number) => `n-${raw.nodes[i].id}`)).toEqual(
          l.canvas.boxes.map((b: any) => b.id),
        );
      }),
      { seed: 20261204, numRuns: 150 },
    );
  }, 60_000);
});
