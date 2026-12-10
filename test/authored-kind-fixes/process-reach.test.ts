/* eslint-disable @typescript-eslint/no-explicit-any */
// Process reachability through message flows (spec section 2, rules P1-P4): `process-end-reachable` walks the flow
// graph plus one link per message flow; every other rule and the column placement keep C8 (messages never count).
// Through the processChecks seam and validate_diagram.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { goldenText, msg } from '../helpers/authored-kind-fixes.ts';
import {
  HINTS,
  SEVERITY,
  THEMES,
  edit,
  flow,
  loadChecks,
  loadLower,
  node,
  okContent,
  openProcess,
  parsed,
  pathsOf,
  proc,
  purchase,
  wellFormedChecks,
  type Process,
} from '../helpers/process.ts';

const CODE = 'process-end-reachable';

let pr: Process;
beforeAll(async () => {
  pr = await openProcess();
}, 60_000);
afterAll(async () => pr?.close());

async function findings(raw: unknown): Promise<any[]> {
  return (await loadChecks())(await parsed(raw));
}
/** The items of `code` are at exactly `paths`, with the fixed severity and hint, on the seam and in validate. */
async function expectCode(raw: unknown, code: string, paths: string[]): Promise<any> {
  const seam = (await findings(raw)).filter((f) => f.code === code);
  expect(pathsOf(seam, code)).toEqual(paths);
  const sc = okContent(await pr.validate(raw));
  expect(wellFormedChecks(sc.checks, 100)).toEqual([]);
  expect(pathsOf(sc.checks.items, code)).toEqual(paths);
  for (const f of [...seam, ...sc.checks.items.filter((i: any) => i.code === code)]) {
    expect(f.severity).toBe(SEVERITY[code]);
    expect(f.hint).toBe(HINTS[code]);
  }
  expect(sc.valid).toBe(sc.checks.counts.error === 0);
  return sc;
}

describe('P2: MSG, a lane reached only by message flows', () => {
  it('has no process-end-reachable item (today: two, at nodes[4] and nodes[5])', async () => {
    await expectCode(msg(), CODE, []);
  });

  it('validate_diagram says valid: true', async () => {
    const sc = okContent(await pr.validate(msg()));
    expect(sc.valid).toBe(true);
    expect(sc.checks.counts.error).toBe(0);
  });

  it('render_diagram draws it without the check-error warning', async () => {
    const d = await pr.drawn(msg());
    expect(d.sc.checks.items.filter((i: any) => i.code === CODE)).toEqual([]);
    expect((d.sc.warnings ?? []).join(' ')).not.toMatch(/check error/);
  }, 120_000);

  it('the reverse walk uses messages too: the bank lane reaches the end only through reply -> rec', async () => {
    // drop the direct ask -> rec flow: rec is then reached only through the message from reply
    const s = edit(
      msg(),
      (c) => (c.flows = c.flows.filter((f: any) => f.from !== 'ask' || f.to !== 'rec')),
    );
    await expectCode(s, CODE, []);
  });
});

describe('P3: still errors', () => {
  it('MSG plus a bank task with no flows: one error at nodes[6]', async () => {
    const s = edit(msg(), (c) =>
      c.nodes.push({ id: 'lost', lane: 'bank', type: 'system-task', label: 'Archive file' }),
    );
    await expectCode(s, CODE, ['nodes[6]']);
  });

  it('MSG plus a task reached by a message and with no way on: one error at nodes[6]', async () => {
    const s = edit(msg(), (c) => {
      c.nodes.push({ id: 'sink', lane: 'bank', type: 'system-task', label: 'Log request' });
      c.flows.push({ from: 'ask', to: 'sink', kind: 'message' });
    });
    await expectCode(s, CODE, ['nodes[6]']);
  });

  it('MSG without rec -> done: six errors, nodes[0] to nodes[5]', async () => {
    const s = edit(msg(), (c) => (c.flows = c.flows.filter((f: any) => f.from !== 'rec')));
    const sc = await expectCode(
      s,
      CODE,
      [0, 1, 2, 3, 4, 5].map((i) => `nodes[${i}]`),
    );
    expect(sc.valid).toBe(false);
  });

  it('a message into a node only, with its way on also a message to nowhere: still an error', async () => {
    const s = edit(msg(), (c) => {
      c.nodes.push(
        { id: 'sink', lane: 'bank', type: 'system-task', label: 'Log request' },
        { id: 'tail', lane: 'bank', type: 'system-task', label: 'Keep record' },
      );
      c.flows.push(
        { from: 'ask', to: 'sink', kind: 'message' },
        { from: 'sink', to: 'tail', kind: 'message' },
      );
    });
    await expectCode(s, CODE, ['nodes[6]', 'nodes[7]']);
  });
});

describe('P1: the other rules keep C8 (message flows never count)', () => {
  const start = { id: 'st', lane: 'a', type: 'start', label: 'Start' };
  const end = { id: 'en', lane: 'a', type: 'end', label: 'End' };

  it('gateway-labelled: a gateway with one sequence and one message flow out is not judged', async () => {
    const s = proc(
      [start, node('g', 'xor', { label: 'Route' }), node('t1'), node('t2'), end],
      [
        flow('st', 'g'),
        flow('g', 't1'),
        flow('g', 't2', { kind: 'message' }),
        flow('t1', 'en'),
        flow('t2', 'en'),
      ],
    );
    await expectCode(s, 'process-gateway-labelled', []);
  });

  it('parallel-joined: branches that meet only through a message flow are not joined', async () => {
    const s = proc(
      [
        start,
        { id: 'split', lane: 'a', type: 'and' },
        node('p', 'task', { label: 'Pack goods' }),
        node('q', 'task', { label: 'Print label' }),
        { id: 'join', lane: 'a', type: 'and' },
        end,
      ],
      [
        flow('st', 'split'),
        flow('split', 'p'),
        flow('split', 'q'),
        flow('p', 'join'),
        flow('q', 'join', { kind: 'message' }),
        flow('join', 'en'),
        flow('q', 'en'),
      ],
    );
    await expectCode(s, 'process-parallel-joined', ['nodes[1]']);
  });

  it('timer-catching: a timer whose only incoming flow is a message still throws', async () => {
    const s = proc(
      [
        start,
        node('t1'),
        { id: 'w', lane: 'a', type: 'timer', label: 'Wait a day', after: '1 day' },
        end,
      ],
      [flow('st', 't1'), flow('t1', 'w', { kind: 'message' }), flow('w', 'en'), flow('t1', 'en')],
    );
    await expectCode(s, 'process-timer-catching', ['nodes[2]']);
  });

  it('column placement ignores message flows', async () => {
    const lowerProcess = await loadLower();
    const cols = async (raw: unknown) =>
      (await lowerProcess(await parsed(raw))).canvas.boxes.map((b: any) => `${b.id}@${b.col}`);
    const noMessages = edit(
      msg(),
      (c) => (c.flows = c.flows.filter((f: any) => f.kind !== 'message')),
    );
    expect(await cols(msg())).toEqual(await cols(noMessages));
  });
});

describe('P4: specs without message flows are unchanged', () => {
  it('PURCHASE has no finding; findings are the same JSON on two runs', async () => {
    expect(await findings(purchase())).toEqual([]);
    const a = JSON.stringify(okContent(await pr.validate(purchase())));
    const b = JSON.stringify(okContent(await pr.validate(purchase())));
    expect(b).toBe(a);
  });

  it('MSG findings are the same JSON on two runs', async () => {
    const a = JSON.stringify(okContent(await pr.validate(msg())).checks);
    const b = JSON.stringify(okContent(await pr.validate(msg())).checks);
    expect(b).toBe(a);
  });

  it('PURCHASE with a task that leads nowhere keeps its one error', async () => {
    const s = edit(purchase(), (c) => {
      c.nodes.push({ id: 'trap', lane: 'mgr', type: 'task', label: 'Hold request' });
      c.flows.push(flow('review', 'trap'));
    });
    await expectCode(s, CODE, ['nodes[12]']);
  });

  for (const theme of THEMES)
    it(`process.purchase.${theme}.svg is byte-identical to its golden`, async () => {
      const d = await pr.drawn(purchase(), { theme });
      expect(d.svg).toBe(goldenText(`process.purchase.${theme}.svg`));
    }, 120_000);
});
