/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests from a review of the process kind (spec section 4 and section 8, C6, C8, C9, C11).
import { describe, expect, it } from 'vitest';
import { flow, loadChecks, loadParse, node, parsed, pathsOf, proc } from '../helpers/process.ts';

async function findings(raw: unknown, opts?: unknown): Promise<any[]> {
  const processChecks = await loadChecks();
  return processChecks(await parsed(raw), opts);
}
const paths = async (raw: unknown, code: string): Promise<string[]> =>
  pathsOf(await findings(raw), code);

/** The issue paths of a spec that must be refused. */
async function refusedAt(raw: unknown): Promise<string[]> {
  const r = (await loadParse())(raw);
  expect(r.ok).toBe(false);
  return r.issues.map((i: any) => i.path);
}

const start = () => node('start', 'start');
const end = () => node('end', 'end');
const message = { kind: 'message' };
const rework = { kind: 'rework' };

describe('process-parallel-joined at the deadline', () => {
  // 40 joined splits in a row, each with a long search to the one join: the clock is read inside a search. Rework
  // flows keep the columns under the cap.
  const SPLITS = 40;
  const TASKS = 19;
  const wide = () => {
    const ids = [
      ...Array.from({ length: SPLITS }, (_, i) => `s${i}`),
      ...Array.from({ length: TASKS }, (_, i) => `t${i}`),
      'join',
    ];
    const lanes = Array.from({ length: 12 }, (_, i) => ({ id: `l${i}`, label: `Lane ${i}` }));
    const nodes = ids.map((id, i) =>
      node(id, id.startsWith('t') ? 'task' : 'and', { lane: `l${i % 12}` }),
    );
    const flows: any[] = [];
    for (let i = 0; i < SPLITS; i++) {
      flows.push(flow(`s${i}`, i === SPLITS - 1 ? 't0' : `s${i + 1}`, rework));
      flows.push(flow(`s${i}`, 't0', rework));
    }
    for (let i = 0; i < TASKS - 1; i++) flows.push(flow(`t${i}`, `t${i + 1}`, rework));
    flows.push(flow(`t${TASKS - 1}`, 'join', rework), flow(`t${TASKS - 1}`, 'join', rework));
    return proc(nodes, flows, { lanes });
  };

  it('every split is joined when there is time', async () => {
    expect(await paths(wide(), 'process-parallel-joined')).toEqual([]);
  });

  it('gives no warning from a search the deadline cut short', async () => {
    // one clock read before each of the first four rules; the next one is inside the parallel join
    let reads = 0;
    const out = await findings(wide(), { deadline: 1, now: () => (++reads <= 4 ? 0 : 1) });
    expect(pathsOf(out, 'checks-incomplete')).toEqual(['(root)']);
    expect(pathsOf(out, 'process-parallel-joined')).toEqual([]);
  });
});

describe('flow kinds per rule (C8, C9)', () => {
  it('an xor with one sequence and one message outflow needs no labels', async () => {
    const raw = proc(
      [start(), node('g', 'xor'), node('p'), end()],
      [flow('start', 'g'), flow('g', 'p'), flow('g', 'end', message), flow('p', 'end')],
    );
    expect(await paths(raw, 'process-gateway-labelled')).toEqual([]);
  });

  it('an and whose outflows are messages is not a split', async () => {
    const raw = proc(
      [start(), node('s', 'and'), node('p'), node('q'), end()],
      [
        flow('start', 's'),
        flow('s', 'p', message),
        flow('s', 'q', message),
        flow('p', 'end'),
        flow('q', 'end'),
      ],
    );
    expect(await paths(raw, 'process-parallel-joined')).toEqual([]);
  });

  it('a timer reached by a message only waits for nothing', async () => {
    const raw = proc(
      [start(), node('p'), node('w', 'timer'), end()],
      [flow('start', 'p'), flow('p', 'w', message), flow('w', 'end'), flow('p', 'end')],
    );
    expect(await paths(raw, 'process-timer-catching')).toEqual(['nodes[2]']);
  });

  it('a split that is joined by itself through a cycle', async () => {
    const raw = proc(
      [start(), node('s', 'and'), node('p'), node('q'), end()],
      [
        flow('start', 's'),
        flow('s', 'p'),
        flow('s', 'q'),
        flow('p', 's', rework),
        flow('p', 'end'),
        flow('q', 'end'),
      ],
    );
    expect(await paths(raw, 'process-parallel-joined')).toEqual([]);
  });
});

describe('process-step-verb-object', () => {
  it('reads the first word after a leading space', async () => {
    const raw = proc(
      [start(), node('p', 'task', { label: ' Validation of x' }), end()],
      [flow('start', 'p'), flow('p', 'end')],
    );
    expect(await paths(raw, 'process-step-verb-object')).toEqual(['nodes[1].label']);
  });
});

describe('schema refusals (C6, C11)', () => {
  for (const type of ['timer', 'message', 'error'])
    it(`interrupting on an unattached ${type}`, async () => {
      const raw = proc(
        [start(), node('e', type, { interrupting: true }), end()],
        [flow('start', 'e')],
      );
      expect(await refusedAt(raw)).toEqual(['nodes[1].interrupting']);
    });

  for (const kind of ['message', 'rework'])
    it(`a ${kind} flow into a start`, async () => {
      const raw = proc(
        [start(), node('p'), end()],
        [flow('start', 'p'), flow('p', 'end'), flow('p', 'start', { kind })],
      );
      expect(await refusedAt(raw)).toEqual(['flows[2].to']);
    });
});
