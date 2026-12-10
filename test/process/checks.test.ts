/* eslint-disable @typescript-eslint/no-explicit-any */
// The process check codes (spec section 4): each row's positive and negative fixtures of section 6, through the
// processChecks seam and through validate_diagram, plus a property test against an independent oracle.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUDIENCES,
  HINTS,
  N,
  PROCESS_CODES,
  SEVERITY,
  allTypes,
  arbSpec,
  clone,
  countsOf,
  edit,
  finding,
  flow,
  hasSplitJoin,
  line,
  loadChecks,
  loadParse,
  node,
  okContent,
  openProcess,
  oracle,
  parallel,
  parsed,
  pathsOf,
  plain,
  proc,
  purchase,
  sortedFindings,
  userChain,
  wellFormedChecks,
  withCooling,
  type Process,
} from '../helpers/process.ts';

let pr: Process;
beforeAll(async () => {
  pr = await openProcess();
}, 60_000);
afterAll(async () => pr?.close());

async function findings(raw: unknown): Promise<any[]> {
  const processChecks = await loadChecks();
  return processChecks(await parsed(raw));
}

/** The items of one code are at exactly `paths`, with the table's severity and hint, on the seam and in validate. */
async function expectCode(raw: unknown, code: string, paths: string[]): Promise<void> {
  const seam = (await findings(raw)).filter((f) => f.code === code);
  expect(pathsOf(seam, code)).toEqual(paths);
  const sc = okContent(await pr.validate(raw));
  expect(wellFormedChecks(sc.checks, 100)).toEqual([]);
  expect(pathsOf(sc.checks.items, code)).toEqual(paths);
  for (const f of [...seam, ...sc.checks.items.filter((i: any) => i.code === code)]) {
    expect(f.severity).toBe(SEVERITY[code]);
    expect(f.hint).toBe(HINTS[code]);
    expect(f.related).toBeUndefined();
  }
  expect(sc.valid).toBe(sc.checks.counts.error === 0);
}
const none = (raw: unknown, code: string) => expectCode(raw, code, []);

describe('PURCHASE has no finding for any audience', () => {
  for (const audience of AUDIENCES)
    it(audience, async () => {
      expect(await findings({ ...purchase(), audience })).toEqual([]);
      const sc = okContent(await pr.validate({ ...purchase(), audience }));
      expect(sc.valid).toBe(true);
      expect(sc.checks).toEqual({ counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 });
    });
});

describe('process-has-start-end', () => {
  const CODE = 'process-has-start-end';
  const noEnd = () =>
    edit(
      line(3),
      (c) => (c.nodes[2] = { id: 'end', lane: 'a', type: 'task', label: 'Close case' }),
    );
  const noStart = () =>
    edit(
      line(3),
      (c) => (c.nodes[0] = { id: 'start', lane: 'a', type: 'task', label: 'Open case' }),
    );
  const errorEnd = () =>
    edit(line(3), (c) => (c.nodes[2] = { id: 'end', lane: 'a', type: 'error', label: 'Crash' }));

  it('PURCHASE and an error end are enough', async () => {
    await none(purchase(), CODE);
    await none(errorEnd(), CODE);
  });
  it('an error end also ends a path (no end-reachable item)', async () => {
    await none(errorEnd(), 'process-end-reachable');
  });
  it('no end: one error at nodes and no end-reachable items', async () => {
    await expectCode(noEnd(), CODE, ['nodes']);
    await none(noEnd(), 'process-end-reachable');
  });
  it('no start: one error at nodes and no end-reachable items', async () => {
    await expectCode(noStart(), CODE, ['nodes']);
    await none(noStart(), 'process-end-reachable');
  });
  it('neither: still one item', async () => {
    await expectCode(proc([node('x'), node('y')], [flow('x', 'y')]), CODE, ['nodes']);
  });
  it('a boundary error event is not an end', async () => {
    const s = proc(
      [
        { id: 's', lane: 'a', type: 'start', label: 'Start' },
        node('h'),
        node('b', 'error', { attachedTo: 'h' }),
        node('z'),
      ],
      [flow('s', 'h'), flow('b', 'z')],
    );
    await expectCode(s, CODE, ['nodes']);
  });
  it('the render result is drawn anyway, with the fixed error warning', async () => {
    const sc = okContent(await pr.render(noEnd(), { preview: false }));
    expect(sc.checks.counts.error).toBe(1);
    expect(sc.warnings).toContain('1 check error(s): see checks');
    expect(sc.files.map((f: any) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
  });
});

describe('process-end-reachable', () => {
  const CODE = 'process-end-reachable';
  const extra = (n: any[], flows: any[] = []) =>
    edit(purchase(), (c) => {
      c.nodes.push(...n);
      c.flows.push(...flows);
    });

  it('PURCHASE: rework cycles, and boundary targets reached through their host', async () => {
    await none(purchase(), CODE);
  });
  it('a task with no flows: one error at nodes[12]', async () => {
    await expectCode(
      extra([{ id: 'lost', lane: 'fin', type: 'task', label: 'Archive file' }]),
      CODE,
      ['nodes[12]'],
    );
  });
  it('a task that leads nowhere: one error at nodes[12]', async () => {
    await expectCode(
      extra(
        [{ id: 'trap', lane: 'mgr', type: 'task', label: 'Hold request' }],
        [flow('review', 'trap')],
      ),
      CODE,
      ['nodes[12]'],
    );
  });
  it('two nodes that only reach each other: two errors', async () => {
    await expectCode(
      extra(
        [
          { id: 'x', lane: 'fin', type: 'task', label: 'Count stock' },
          { id: 'y', lane: 'fin', type: 'task', label: 'Move stock' },
        ],
        [flow('x', 'y'), flow('y', 'x')],
      ),
      CODE,
      ['nodes[12]', 'nodes[13]'],
    );
  });
  it('a message flow is not a path', async () => {
    await expectCode(
      extra(
        [{ id: 'trap', lane: 'fin', type: 'task', label: 'Hold request' }],
        [flow('review', 'trap', { kind: 'message' }), flow('trap', 'order', { kind: 'message' })],
      ),
      CODE,
      ['nodes[12]'],
    );
  });
  it('a rework flow is a path', async () => {
    await none(
      extra(
        [{ id: 'trap', lane: 'fin', type: 'task', label: 'Hold request' }],
        [flow('review', 'trap'), flow('trap', 'submit', { kind: 'rework' })],
      ),
      CODE,
    );
  });
  it('a node that reaches an end but is reached from no start', async () => {
    await expectCode(
      extra(
        [{ id: 'orphan', lane: 'fin', type: 'task', label: 'Count stock' }],
        [flow('orphan', 'order')],
      ),
      CODE,
      ['nodes[12]'],
    );
  });
});

describe('process-gateway-labelled', () => {
  const CODE = 'process-gateway-labelled';

  it('PURCHASE, and an xor with one outgoing flow and no question', async () => {
    await none(purchase(), CODE);
    await none(
      edit(line(3), (c) => (c.nodes[1] = { id: 't1', lane: 'a', type: 'xor', label: 'Route' })),
      CODE,
    );
  });
  it('without ok.question: one warn at nodes[5].question', async () => {
    await expectCode(
      edit(purchase(), (c) => delete c.nodes[N.ok].question),
      CODE,
      ['nodes[5].question'],
    );
  });
  it('a label equal to an earlier sibling: one warn at the later flow', async () => {
    await expectCode(
      edit(purchase(), (c) => (c.flows[4].label = 'yes')),
      CODE,
      ['flows[4].label'],
    );
  });
  it('a missing label: one warn at that flow', async () => {
    await expectCode(
      edit(purchase(), (c) => delete c.flows[5].label),
      CODE,
      ['flows[5].label'],
    );
  });
  it('no question and no labels: one item at the node and one per flow', async () => {
    await expectCode(
      edit(purchase(), (c) => {
        delete c.nodes[N.ok].question;
        for (const j of [3, 4, 5]) delete c.flows[j].label;
      }),
      CODE,
      ['flows[3].label', 'flows[4].label', 'flows[5].label', 'nodes[5].question'],
    );
  });
  it('three equal labels: the second and third', async () => {
    await expectCode(
      edit(purchase(), (c) => {
        for (const j of [3, 4, 5]) c.flows[j].label = 'same';
      }),
      CODE,
      ['flows[4].label', 'flows[5].label'],
    );
  });
  it('an and gateway needs no labels', async () => {
    await none(parallel(true), CODE);
  });
});

describe('process-parallel-joined', () => {
  const CODE = 'process-parallel-joined';
  it('split and join: no item', async () => {
    await none(parallel(true), CODE);
  });
  it('without the join: one warn at the split', async () => {
    await expectCode(parallel(false), CODE, ['nodes[1]']);
  });
  it('a join reached further down counts', async () => {
    const s = edit(parallel(true), (c) => {
      c.nodes.push(node('more'));
      c.flows[3] = flow('p', 'more');
      c.flows.push(flow('more', 'join'));
    });
    await none(s, CODE);
  });
  it('an and with one outgoing flow is not a split', async () => {
    await none(
      edit(line(3), (c) => (c.nodes[1] = { id: 't1', lane: 'a', type: 'and' })),
      CODE,
    );
  });
});

describe('process-step-verb-object', () => {
  const CODE = 'process-step-verb-object';
  const order = (label: string) => edit(purchase(), (c) => (c.nodes[N.order].label = label));

  for (const label of ['Place order', 'Bring goods', 'Send reminder to manager', '2FA setup'])
    it(`"${label}": no item`, async () => {
      await none(order(label), CODE);
    });
  for (const label of [
    'Ordering',
    'Validation of request',
    'Payment check',
    'Decision on order',
    'Insurance claim',
    'Reference check',
    'String beads',
    'PAYMENT check',
  ])
    it(`"${label}": one warn at nodes[7].label`, async () => {
      await expectCode(order(label), CODE, ['nodes[7].label']);
    });
  it('every task type is checked, other nodes are not', async () => {
    for (const type of ['task', 'user-task', 'system-task', 'subprocess'])
      expect(
        pathsOf(await findings(proc([node('x', type, { label: 'Ordering' })])), CODE),
        type,
      ).toEqual(['nodes[0].label']);
    for (const type of ['start', 'end', 'xor', 'timer', 'message', 'error', 'queue'])
      expect(
        pathsOf(await findings(proc([node('x', type, { label: 'Ordering' })])), CODE),
        type,
      ).toEqual([]);
  });
});

describe('process-timer-catching', () => {
  const CODE = 'process-timer-catching';
  it('a boundary timer, and an intermediate timer with an incoming flow', async () => {
    await none(purchase(), CODE);
    await none(withCooling(), CODE);
  });
  it('an unattached timer with no incoming flow: one error at its node', async () => {
    const s = edit(purchase(), (c) => {
      c.nodes.push({ id: 'wait', lane: 'req', type: 'timer', label: 'Cooling off' });
      c.flows.push({ from: 'wait', to: 'review' });
    });
    await expectCode(s, CODE, ['nodes[12]']);
  });
  it('message and error events are not timers', async () => {
    for (const type of ['message', 'error'])
      expect(pathsOf(await findings(proc([node('x', type)])), CODE)).toEqual([]);
  });
});

describe('process-wait-has-sla', () => {
  const CODE = 'process-wait-has-sla';
  const ops = (fn: (c: any) => void) => edit({ ...purchase(), audience: 'ops' }, fn);

  it('PURCHASE ops; review has the timer; audience business or engineer is not checked', async () => {
    await none({ ...purchase(), audience: 'ops' }, CODE);
    await none(
      ops((c) => delete c.nodes[N.review].sla),
      CODE,
    );
    for (const audience of ['business', 'engineer'])
      await none(
        ops((c) => {
          c.audience = audience;
          delete c.nodes[N.submit].sla;
        }),
        CODE,
      );
    await none(
      edit(purchase(), (c) => delete c.nodes[N.submit].sla),
      CODE,
    );
  });
  it('submit without sla, ops: one warn at nodes[1].sla', async () => {
    await expectCode(
      ops((c) => delete c.nodes[N.submit].sla),
      CODE,
      ['nodes[1].sla'],
    );
  });
  it('an attached message event is not a timer', async () => {
    await expectCode(
      ops((c) => {
        delete c.nodes[N.review].sla;
        c.nodes[N.esc].type = 'message';
        delete c.nodes[N.esc].after;
      }),
      CODE,
      ['nodes[2].sla'],
    );
  });
  it('only user tasks wait', async () => {
    const s = proc([node('a1', 'task'), node('a2', 'system-task'), node('a3', 'subprocess')], [], {
      audience: 'ops',
    });
    expect(pathsOf(await findings(s), CODE)).toEqual([]);
  });
});

describe('engine rules', () => {
  it('process-step-in-one-lane never fires and only table codes appear', async () => {
    for (const raw of [purchase(), allTypes(), parallel(false), line(24)])
      for (const f of await findings(raw)) expect(PROCESS_CODES).toContain(f.code);
  });

  it('validate lists 12 items for 12 user tasks without sla, in numeric path order', async () => {
    const sc = okContent(await pr.validate(userChain(12)));
    expect(sc.checks.total).toBe(12);
    expect(sc.checks.counts).toEqual({ error: 0, warn: 12, info: 0 });
    expect(sc.checks.items.map((i: any) => i.path)).toEqual(
      Array.from({ length: 12 }, (_, i) => `nodes[${i + 1}].sla`),
    );
    expect(sc.valid).toBe(true);
  });

  it('render cuts the same spec to 10 items and counts all 12', async () => {
    const sc = okContent(await pr.render(userChain(12), { preview: false }));
    expect(sc.checks.items).toHaveLength(10);
    expect(sc.checks.total).toBe(12);
    expect(sc.checks.counts.warn).toBe(12);
    expect(sc.checks.items.map((i: any) => i.path)).toEqual(
      Array.from({ length: 10 }, (_, i) => `nodes[${i + 1}].sla`),
    );
  });

  it('a spec with the most gateway items stays under the emit cap', async () => {
    const s = proc(
      [
        { id: 's', lane: 'a', type: 'start', label: 'Start' },
        node('x', 'xor'),
        { id: 'e', lane: 'a', type: 'end', label: 'End' },
      ],
      [flow('s', 'x'), ...Array.from({ length: 119 }, () => flow('x', 'e'))],
    );
    const sc = okContent(await pr.validate(s));
    expect(sc.checks.total).toBe(120);
    expect(sc.checks.items).toHaveLength(100);
    expect(sc.checks.items.map((i: any) => i.code)).not.toContain('checks-incomplete');
  });

  it('20 unjoined splits each give one item, in node order', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `s${i}`);
    const s = proc(
      [
        { id: 'go', lane: 'a', type: 'start', label: 'Start' },
        ...ids.map((id) => ({ id, lane: 'a', type: 'and' })),
        { id: 'e', lane: 'a', type: 'end', label: 'End' },
      ],
      ids.flatMap((id) => [flow('go', id), flow(id, 'e'), flow(id, 'e')]),
    );
    expect(pathsOf(await findings(s), 'process-parallel-joined')).toEqual(
      ids.map((_, i) => `nodes[${i + 1}]`),
    );
  });

  it('the same spec gives the same findings twice and the input is not changed', async () => {
    const processChecks = await loadChecks();
    const spec = await parsed(allTypes());
    const before = JSON.stringify(spec);
    const a = JSON.stringify(processChecks(spec));
    expect(JSON.stringify(processChecks(spec))).toBe(a);
    expect(JSON.stringify(spec)).toBe(before);
  });

  it('property: generated valid specs give exactly the findings of the rule table', async () => {
    const parseProcess = await loadParse();
    const processChecks = await loadChecks();
    fc.assert(
      fc.property(arbSpec({ plain: true }), (raw) => {
        fc.pre(!hasSplitJoin(raw));
        const p = parseProcess(clone(raw));
        expect(p.ok, JSON.stringify(p.issues)?.slice(0, 400)).toBe(true);
        const got = sortedFindings(plain(processChecks(p.spec)));
        const want = sortedFindings(oracle(raw));
        expect(got).toEqual(want);
        expect(countsOf(got)).toEqual(countsOf(want));
      }),
      { seed: 4122026, numRuns: 200 },
    );
  }, 60_000);

  it('the oracle itself: PURCHASE is clean, an unjoined split is one finding', () => {
    expect(oracle(purchase())).toEqual([]);
    expect(oracle(parallel(false))).toEqual([finding('process-parallel-joined', 'nodes[1]')]);
  });
});
