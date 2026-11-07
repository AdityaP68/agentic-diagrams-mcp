// Audit finding F3: canceled slot waiters stayed in the queue (a release woke a dead callback instead of a live
// request) and a free slot was granted without a last check of cancellation and deadline.
import { afterEach, describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { ParsePool } from '../../src/parse/pool.ts';
import { withRequestSignal } from '../../src/request-context.ts';

const held: ParsePool[] = [];
afterEach(() => {
  for (const p of held.splice(0)) p.close();
});

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e instanceof DiagramError ? e.code : `other:${String(e)}`;
  }
};

describe('parse slot waiters', () => {
  it('canceled waiters do not starve a live request (4 slots held)', async () => {
    const holder = await ParsePool.open({ workers: 4, deadlineAt: Date.now() + 60_000 });
    held.push(holder);

    const canceled: Promise<string>[] = [];
    for (let i = 0; i < 4; i++) {
      const ac = new AbortController();
      canceled.push(
        codeOf(
          withRequestSignal(ac.signal, () =>
            ParsePool.open({ workers: 1, deadlineAt: Date.now() + 10_000 }),
          ),
        ),
      );
      ac.abort();
    }
    expect(await Promise.all(canceled)).toEqual([
      'CANCELLED',
      'CANCELLED',
      'CANCELLED',
      'CANCELLED',
    ]);

    const t0 = Date.now();
    const live = ParsePool.open({ workers: 1, deadlineAt: Date.now() + 10_000 });
    holder.close(); // frees all four slots
    const pool = await live;
    held.push(pool);
    expect(Date.now() - t0).toBeLessThan(1_000); // not the 10 s deadline
  });

  it('an already-aborted request never acquires a free slot', async () => {
    const ac = new AbortController();
    ac.abort();
    const r = await codeOf(
      withRequestSignal(ac.signal, () =>
        ParsePool.open({ workers: 1, deadlineAt: Date.now() + 10_000 }),
      ),
    );
    expect(r).toBe('CANCELLED');
    // the slot was not taken: four workers are still available
    held.push(await ParsePool.open({ workers: 4, deadlineAt: Date.now() + 10_000 }));
  });

  it('an expired deadline with a free slot still opens the pool (partial-result path)', async () => {
    const pool = await ParsePool.open({ workers: 1, deadlineAt: Date.now() - 1 });
    held.push(pool);
    const out = await pool.submit([{ index: 0, path: 'a.ts', lang: 'ts', source: 'x' } as never]);
    expect(out[0]?.parse.status).toBe('timeout');
  });

  it('a release and an abort in the same tick still wake the live waiter behind (review M1)', async () => {
    const big = await ParsePool.open({ workers: 3, deadlineAt: Date.now() + 60_000 });
    const one = await ParsePool.open({ workers: 1, deadlineAt: Date.now() + 60_000 });
    held.push(big);
    const ac = new AbortController();
    const a = codeOf(
      withRequestSignal(ac.signal, () =>
        ParsePool.open({ workers: 1, deadlineAt: Date.now() + 10_000 }),
      ),
    );
    const t0 = Date.now();
    const b = ParsePool.open({ workers: 1, deadlineAt: Date.now() + 10_000 });
    one.close(); // wakes A first ...
    ac.abort(); // ... which is canceled before it resumes
    expect(await a).toBe('CANCELLED');
    held.push(await b);
    expect(Date.now() - t0).toBeLessThan(1_000);
  });

  it('a waiter that times out leaves no stale callback behind', async () => {
    const holder = await ParsePool.open({ workers: 4, deadlineAt: Date.now() + 60_000 });
    held.push(holder);
    expect(await codeOf(ParsePool.open({ workers: 1, deadlineAt: Date.now() + 100 }))).toBe(
      'TIMEOUT',
    );
    const t0 = Date.now();
    const live = ParsePool.open({ workers: 1, deadlineAt: Date.now() + 10_000 });
    holder.close();
    held.push(await live);
    expect(Date.now() - t0).toBeLessThan(1_000);
  });
});
