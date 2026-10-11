// M12: the runtime limits hold on every path. Slot waiting shares the call's budget, the queue is bounded,
// cancellation reaches waiting and running work, query deadlines are checked at every stage, configured graph limits
// apply to files, and a failed publication leaves nothing behind.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { SlotPool } from '../../src/worker-slots.ts';
import { currentSignal } from '../../src/request-context.ts';
import { safe, assertGraphLimits } from '../../src/tools/context.ts';
import { loadConfig } from '../../src/config.ts';
import { Sandbox } from '../../src/sandbox.ts';
import {
  queryCycles,
  queryFan,
  queryLayers,
  queryOrphans,
  queryPath,
  queryReachability,
  querySccs,
  type QueryContext,
} from '../../src/graph/query.ts';
import { CATALOG } from '../../src/catalog.ts';
import { SUPPORT } from '../../src/catalog-tools.ts';

const code = async (p: Promise<unknown>): Promise<string | undefined> => {
  try {
    await p;
    return undefined;
  } catch (e) {
    return e instanceof DiagramError ? e.code : `other:${String(e)}`;
  }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('SlotPool', () => {
  it('grants up to max at once and hands a released slot to the next waiter in order', async () => {
    const pool = new SlotPool(2, 4);
    const far = Date.now() + 10_000;
    const a = await pool.acquire(far);
    await pool.acquire(far);
    const order: number[] = [];
    const w1 = pool.acquire(far).then((r) => {
      order.push(1);
      return r;
    });
    const w2 = pool.acquire(far).then((r) => {
      order.push(2);
      return r;
    });
    await sleep(5);
    expect(order).toEqual([]);
    a();
    await w1;
    expect(order).toEqual([1]);
    expect(pool.waiting).toBe(1);
    void w2;
  });

  it('a waiter gives up at its own deadline with TIMEOUT, not after the holder finishes', async () => {
    const pool = new SlotPool(1, 4);
    await pool.acquire(Date.now() + 10_000);
    const t0 = Date.now();
    expect(await code(pool.acquire(Date.now() + 60))).toBe('TIMEOUT');
    expect(Date.now() - t0).toBeLessThan(400);
    expect(pool.waiting).toBe(0);
  });

  it('the queue is bounded: the call after the bound fails at once with LIMIT_EXCEEDED', async () => {
    const pool = new SlotPool(1, 2);
    const far = Date.now() + 10_000;
    const hold = await pool.acquire(far);
    const q1 = pool.acquire(far);
    const q2 = pool.acquire(far);
    const t0 = Date.now();
    expect(await code(pool.acquire(far))).toBe('LIMIT_EXCEEDED');
    expect(Date.now() - t0).toBeLessThan(50);
    hold();
    (await q1)();
    (await q2)();
  });

  it('an aborted waiter leaves the queue and an already aborted signal is refused', async () => {
    const pool = new SlotPool(1, 4);
    const hold = await pool.acquire(Date.now() + 10_000);
    const ac = new AbortController();
    const waiting = code(pool.acquire(Date.now() + 10_000, ac.signal));
    await sleep(5);
    expect(pool.waiting).toBe(1);
    ac.abort();
    expect(await waiting).toBe('CANCELLED');
    expect(pool.waiting).toBe(0);
    expect(await code(pool.acquire(Date.now() + 1000, ac.signal))).toBe('CANCELLED');
    hold();
  });

  it('release is idempotent and the pool is reusable afterwards', async () => {
    const pool = new SlotPool(1, 1);
    const r = await pool.acquire(Date.now() + 1000);
    r();
    r();
    const again = await pool.acquire(Date.now() + 1000);
    expect(pool.active).toBe(1);
    again();
    expect(pool.active).toBe(0);
  });

  it('a timed-out waiter does not take a slot later', async () => {
    const pool = new SlotPool(1, 4);
    const hold = await pool.acquire(Date.now() + 10_000);
    expect(await code(pool.acquire(Date.now() + 20))).toBe('TIMEOUT');
    hold();
    expect(pool.active).toBe(0);
    const next = await pool.acquire(Date.now() + 1000);
    next();
  });
});

describe('SlotPool.hold (one slot for both phases of a render)', () => {
  it('a call that holds a slot across layout and PNG is not queued again behind newcomers', async () => {
    const run = async (pool: SlotPool, hold: boolean) => {
      const outcome: string[] = [];
      await Promise.all(
        Array.from({ length: 6 }, async (_, i) => {
          const endAt = Date.now() + 330;
          try {
            const layout = async () => {
              await sleep(100);
              const png = () => sleep(20);
              if (hold)
                await pool.hold(endAt, undefined, png); // nested: reuses the slot
              else {
                const release = await pool.acquire(endAt); // the old behaviour: back of the queue
                try {
                  await png();
                } finally {
                  release();
                }
              }
            };
            if (hold) await pool.hold(endAt, undefined, layout);
            else {
              const release = await pool.acquire(endAt);
              try {
                await layout();
              } finally {
                release();
              }
            }
            outcome[i] = 'ok';
          } catch (e) {
            outcome[i] = e instanceof DiagramError ? e.code : 'other';
          }
        }),
      );
      return outcome;
    };
    const held = await run(new SlotPool(2, 6), true);
    // calls 0 and 1 run first and are never starved by the others
    expect(held.slice(0, 2)).toEqual(['ok', 'ok']);
    expect(held.filter((x) => x === 'ok').length).toBeGreaterThanOrEqual(4);
    const queued = await run(new SlotPool(2, 6), false);
    expect(queued.filter((x) => x === 'ok').length).toBeLessThan(
      held.filter((x) => x === 'ok').length,
    );
  });

  it('a nested hold takes no second slot, the pool is clean afterwards', async () => {
    const pool = new SlotPool(1, 1);
    await pool.hold(Date.now() + 1000, undefined, async () => {
      await pool.hold(Date.now() + 1000, undefined, async () => {
        expect(pool.active).toBe(1);
      });
      expect(pool.active).toBe(1);
    });
    expect(pool.active).toBe(0);
  });

  it('an expired deadline is refused at once, and a slot granted after the deadline is not used', async () => {
    const pool = new SlotPool(1, 2);
    expect(await code(pool.acquire(Date.now() - 1))).toBe('TIMEOUT');
    expect(pool.active).toBe(0);
    const hold = await pool.acquire(Date.now() + 1000);
    let ran = false;
    const late = pool
      .hold(Date.now() + 30, undefined, async () => {
        ran = true;
      })
      .catch((e: unknown) => (e as DiagramError).code);
    await sleep(60);
    hold();
    expect(await late).toBe('TIMEOUT');
    expect(ran).toBe(false);
    expect(pool.active).toBe(0);
  });

  it('an aborted signal is refused by hold before anything runs', async () => {
    const pool = new SlotPool(1, 1);
    const ac = new AbortController();
    ac.abort();
    let ran = false;
    expect(await code(pool.hold(Date.now() + 1000, ac.signal, async () => void (ran = true)))).toBe(
      'CANCELLED',
    );
    expect(ran).toBe(false);
  });
});

describe('request context', () => {
  it('safe() makes the request signal visible to the work and forwards errors as results', async () => {
    const ac = new AbortController();
    let seen: AbortSignal | undefined;
    const h = safe(async () => {
      await sleep(1);
      seen = currentSignal();
      return { content: [{ type: 'text' as const, text: 'ok' }] };
    });
    await h(undefined, { signal: ac.signal });
    expect(seen).toBe(ac.signal);
    expect(currentSignal()).toBeUndefined();
    const bad = safe(() => {
      throw new DiagramError('INVALID_INPUT', 'x');
    });
    expect((await bad(undefined)).isError).toBe(true);
  });
});

describe('query deadlines', () => {
  // a long chain over 8,192 nodes: BFS-style loops must consult the deadline more than once
  const N = 20_000;
  const graph = {
    version: 1 as const,
    directed: true,
    nodes: Array.from({ length: N }, (_, i) => ({ id: `n${i}`, label: `n${i}`, kind: 'file' })),
    edges: Array.from({ length: N - 1 }, (_, i) => ({
      source: `n${i}`,
      target: `n${i + 1}`,
      kind: 'import',
    })),
    groups: [],
    meta: {},
  };
  const lim = { limit: 10, maxMembers: 10 };
  const queries: [string, (c: QueryContext) => unknown, number][] = [
    ['cycles', (c) => queryCycles(c, lim), 3],
    ['sccs', (c) => querySccs(c, lim, 1), 2],
    ['fan', (c) => queryFan(c, lim, { top: 5 }), 2],
    ['path', (c) => queryPath(c, { from: 'n0', to: `n${N - 1}`, maxPaths: 3 }), 4],
    ['orphans', (c) => queryOrphans(c, lim), 3],
    ['reachability', (c) => queryReachability(c, lim, { from: 'n0', direction: 'out' }), 3],
    [
      'layers',
      (c) => queryLayers(c, lim, { layers: [{ name: 'a', patterns: ['n*'] }], strict: false }),
      3,
    ],
  ];
  for (const [name, run, minChecks] of queries)
    it(`${name}: the deadline is consulted at every stage (at least ${minChecks} times on 20,000 nodes)`, () => {
      let calls = 0;
      run({ graph: graph as never, check: () => void calls++ });
      expect(calls, name).toBeGreaterThanOrEqual(minChecks);
    });

  it('an expired deadline stops every query, whatever stage it expires in', () => {
    for (const [name, run, minChecks] of queries)
      for (let k = 1; k <= minChecks; k++) {
        let calls = 0;
        const ctx: QueryContext = {
          graph: graph as never,
          check: () => {
            if (++calls === k) throw new DiagramError('TIMEOUT', 'query exceeded 1 ms');
          },
        };
        expect(() => run(ctx), `${name} at check ${k}`).toThrowError(/exceeded/);
      }
  });
});

describe('configured graph limits', () => {
  it('assertGraphLimits applies maxNodes and maxEdges to a loaded graph', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'm12-')));
    const file = join(dir, 'c.json');
    writeFileSync(file, JSON.stringify({ limits: { maxNodes: 3, maxEdges: 2 } }));
    const config = loadConfig({
      cwd: dir,
      env: {
        DIAGRAM_MCP_CONFIG: file,
        DIAGRAM_MCP_READ_ROOTS: dir,
        DIAGRAM_MCP_OUT_DIR: join(dir, 'out'),
      },
    });
    const mk = (n: number, e: number) => ({
      version: 1 as const,
      directed: true,
      nodes: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, label: `n${i}`, kind: 'file' })),
      edges: Array.from({ length: e }, (_, i) => ({
        source: `n${i % n}`,
        target: `n${(i + 1) % n}`,
        kind: 'import',
      })),
      groups: [],
      meta: {},
    });
    expect(() => assertGraphLimits(mk(3, 2) as never, config)).not.toThrow();
    expect(() => assertGraphLimits(mk(4, 2) as never, config)).toThrowError(/node count/);
    expect(() => assertGraphLimits(mk(3, 3) as never, config)).toThrowError(/edge count/);
  });
});

describe('publication', () => {
  const setup = () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'm12-')));
    const out = join(dir, 'out');
    const config = loadConfig({
      cwd: dir,
      env: {
        DIAGRAM_MCP_READ_ROOTS: dir,
        DIAGRAM_MCP_OUT_DIR: out,
        DIAGRAM_MCP_OUT_LAYOUT: 'flat',
      },
    });
    return { out, sandbox: new Sandbox(config) };
  };

  it('writes the whole set and returns the paths in order', () => {
    const { out, sandbox } = setup();
    const paths = sandbox.publishOut([
      { name: 'a-1.svg', data: '<svg/>' },
      { name: 'a-1.json', data: '{}' },
      { name: 'a-1.png', data: new Uint8Array([1, 2, 3]) },
    ]);
    expect(paths).toEqual(['a-1.svg', 'a-1.json', 'a-1.png'].map((n) => join(out, n)));
    expect(readFileSync(paths[2]!).length).toBe(3);
  });

  it('a failure in the middle removes the files this call created and keeps older ones', () => {
    const { out, sandbox } = setup();
    sandbox.publishOut([{ name: 'keep-1.svg', data: 'old' }]);
    // a directory where the third file must go makes its open fail after two files were written
    mkdirSync(join(out, 'blocked-1.json'));
    const failing = () =>
      sandbox.publishOut([
        { name: 'new-1.svg', data: 'x' },
        { name: 'keep-1.svg', data: 'overwritten' },
        { name: 'blocked-1.json', data: 'y' },
      ]);
    expect(failing).toThrow(DiagramError);
    expect(readdirSync(out).sort()).toEqual(['blocked-1.json', 'keep-1.svg']);
  });

  it('a write that fails AFTER creating its file (disk full) leaves no partial file either', () => {
    const { out, sandbox } = setup();
    class Full extends Sandbox {
      override writeOutFile(name: string, data: string | Uint8Array): string {
        if (!name.endsWith('.png')) return super.writeOutFile(name, data);
        writeFileSync(join(out, name), 'PARTIAL'); // the file exists, then the write fails
        throw new Error('ENOSPC');
      }
    }
    mkdirSync(out, { recursive: true });
    const full = new Full(
      loadConfig({
        cwd: out,
        env: {
          DIAGRAM_MCP_READ_ROOTS: out,
          DIAGRAM_MCP_OUT_DIR: out,
          DIAGRAM_MCP_OUT_LAYOUT: 'flat',
        },
      }),
    );
    expect(() =>
      full.publishOut([
        { name: 'g-1.svg', data: '<svg/>' },
        { name: 'g-1.json', data: '{}' },
        { name: 'g-1.png', data: new Uint8Array([1]) },
      ]),
    ).toThrow(/ENOSPC/);
    expect(readdirSync(out)).toEqual([]);
    void sandbox;
  });

  it('validates every name before the first byte is written', () => {
    const { out, sandbox } = setup();
    expect(() =>
      sandbox.publishOut([
        { name: 'ok-1.svg', data: 'x' },
        { name: '../escape.svg', data: 'y' },
      ]),
    ).toThrow(DiagramError);
    expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
  });
});

describe('skill text', () => {
  const skill = readFileSync(
    resolve(import.meta.dirname, '../../plugin/skills/diagrams/SKILL.md'),
    'utf8',
  );
  it('does not call supported types planned', () => {
    expect(skill).not.toMatch(/charts[^.\n]*(are )?planned/i);
    expect(skill).not.toMatch(/planned for a later version/i);
  });
  it('every chart kind it names is supported in the catalog', () => {
    const supported = new Set(CATALOG.filter((c) => c.status === 'supported').map((c) => c.id));
    // the skill names `bar` as its chart example and sends other kinds to diagram_catalog
    for (const id of ['bar']) {
      expect(skill).toContain(id);
      expect(supported.has(id)).toBe(true);
      expect(SUPPORT[id]).toBeDefined();
    }
  });
});
