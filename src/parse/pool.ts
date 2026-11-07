// Killable parse workers for the import analyzer (same pattern as src/render/pool.ts): a small pool of worker
// threads for one analysis, a per-batch watchdog (terminate and respawn), one overall deadline, and a global
// slot limit so concurrent calls cannot multiply memory use.
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { DiagramError } from '../errors.ts';
import { currentSignal, throwIfCancelled } from '../request-context.ts';
import type { ParseItem, ParseOutcome } from './types.ts';

const WORKER_URL = new URL(
  import.meta.url.endsWith('.ts') ? './worker.ts' : './worker.js',
  import.meta.url,
);

const MAX_SLOTS = 4;
const MAX_RESPAWNS = 12;
let slotsInUse = 0;
const slotWaiters: (() => void)[] = [];

/** Take between 1 and `want` slots, waiting until at least one is free. */
async function acquireSlots(want: number, deadlineAt: number): Promise<number> {
  for (;;) {
    // a canceled request never takes a slot, free or not; an expired deadline only matters while no slot is free
    // (with a free slot the pool opens and reports its items as timed out, which is the partial-result path)
    try {
      throwIfCancelled();
    } catch (e) {
      // this waiter may have been woken by a release it will now not use: pass the wake-up on
      if (slotsInUse < MAX_SLOTS) slotWaiters.shift()?.();
      throw e;
    }
    if (slotsInUse < MAX_SLOTS) break;
    if (deadlineAt - Date.now() <= 0)
      throw new DiagramError('TIMEOUT', 'no parse worker became free within the time budget', {
        hint: 'other analyses are running; retry',
      });
    const signal = currentSignal();
    await new Promise<void>((resolve) => {
      // one idempotent settlement for all three ways a wait ends (release, timeout, cancellation): it always
      // removes itself from the queue, so a dead waiter can never absorb a later release
      const settle = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', settle);
        const k = slotWaiters.indexOf(settle);
        if (k >= 0) slotWaiters.splice(k, 1);
        resolve();
      };
      const timer = setTimeout(settle, deadlineAt - Date.now());
      signal?.addEventListener('abort', settle, { once: true });
      slotWaiters.push(settle);
    });
  }
  const n = Math.min(want, MAX_SLOTS - slotsInUse);
  slotsInUse += n;
  return n;
}
function releaseSlots(n: number): void {
  slotsInUse -= n;
  for (let i = 0; i < n; i++) slotWaiters.shift()?.();
}

export function defaultWorkerCount(): number {
  return Math.max(1, Math.min(3, availableParallelism() - 1));
}

interface Pending {
  id: number;
  items: ParseItem[];
  resolve: (o: ParseOutcome[]) => void;
  reject: (e: unknown) => void;
}
interface Slot {
  worker: Worker | undefined;
  current?: Pending;
  timer?: NodeJS.Timeout;
  generation: number;
}

export interface PoolStats {
  respawns: number;
  watchdogKills: number;
  outOfMemory: number;
  deadlineHit: boolean;
}

const fail = (items: ParseItem[], status: 'timeout' | 'failed'): ParseOutcome[] =>
  items.map((i) => ({ index: i.index, parse: { status, imports: [], loc: 0 } }));

export class ParsePool {
  private readonly slots: Slot[] = [];
  private readonly queue: Pending[] = [];
  private nextId = 0;
  private closed = false;
  private granted: number;
  private deadlineTimer: NodeJS.Timeout | undefined;
  readonly stats: PoolStats = { respawns: 0, watchdogKills: 0, outOfMemory: 0, deadlineHit: false };

  private constructor(
    granted: number,
    deadlineAt: number,
    private readonly batchTimeoutMs: number,
  ) {
    this.granted = granted;
    for (let i = 0; i < granted; i++) this.slots.push({ worker: undefined, generation: 0 });
    const left = Math.max(0, deadlineAt - Date.now());
    this.deadlineTimer = setTimeout(() => this.expire(), left);
  }

  static async open(opts: {
    workers?: number;
    deadlineAt: number;
    batchTimeoutMs?: number;
  }): Promise<ParsePool> {
    const granted = await acquireSlots(opts.workers ?? defaultWorkerCount(), opts.deadlineAt);
    return new ParsePool(granted, opts.deadlineAt, opts.batchTimeoutMs ?? 10_000);
  }

  get size(): number {
    return this.slots.length;
  }

  /** Parse a batch. Resolves with one outcome per item (failures become statuses, never rejections). */
  submit(items: ParseItem[]): Promise<ParseOutcome[]> {
    if (this.closed || this.stats.deadlineHit) return Promise.resolve(fail(items, 'timeout'));
    return new Promise((resolve, reject) => {
      this.queue.push({ id: this.nextId++, items, resolve, reject });
      this.pump();
    });
  }

  private pump(): void {
    for (const slot of this.slots) {
      if (slot.current) continue;
      const job = this.queue.shift();
      if (!job) return;
      this.run(slot, job);
    }
  }

  private spawn(slot: Slot): Worker {
    const worker = new Worker(WORKER_URL, {
      resourceLimits: { maxOldGenerationSizeMb: 1024, maxYoungGenerationSizeMb: 64 },
    });
    const gen = ++slot.generation;
    worker.on('message', (m: { id?: number; outcomes?: ParseOutcome[]; fatal?: string }) => {
      if (slot.generation !== gen || m.id === undefined) return;
      const job = slot.current;
      if (!job || job.id !== m.id) return;
      this.finish(slot);
      if (m.outcomes) job.resolve(m.outcomes);
      else {
        process.stderr.write(`[diagram-mcp] parse worker failed: ${m.fatal}\n`);
        job.reject(new DiagramError('INTERNAL', 'source parser failed; see server stderr'));
      }
      this.pump();
    });
    worker.on('error', (e: Error & { code?: string }) => {
      if (slot.generation !== gen) return;
      if (e.code === 'ERR_WORKER_OUT_OF_MEMORY') this.stats.outOfMemory++;
      else process.stderr.write(`[diagram-mcp] parse worker error: ${e.stack ?? e.message}\n`);
      this.lose(slot, 'failed');
    });
    worker.on('exit', () => {
      if (slot.generation !== gen) return;
      this.lose(slot, 'failed');
    });
    return worker;
  }

  private run(slot: Slot, job: Pending): void {
    slot.current = job;
    slot.worker ??= this.spawn(slot);
    slot.timer = setTimeout(() => {
      this.stats.watchdogKills++;
      this.lose(slot, 'timeout');
    }, this.batchTimeoutMs);
    slot.worker.postMessage({ id: job.id, items: job.items });
  }

  private finish(slot: Slot): void {
    clearTimeout(slot.timer);
    slot.timer = undefined;
    slot.current = undefined;
  }

  /** The worker died or hung: its batch is reported as failed/timed out; the next batch gets a fresh worker. */
  private lose(slot: Slot, status: 'timeout' | 'failed'): void {
    const job = slot.current;
    const worker = slot.worker;
    slot.generation++;
    slot.worker = undefined;
    this.finish(slot);
    if (worker) void worker.terminate();
    if (this.closed) return;
    this.stats.respawns++;
    if (job) job.resolve(fail(job.items, status));
    if (this.stats.respawns > MAX_RESPAWNS) {
      // something is badly wrong (every worker dies): stop trying, report everything left as failed
      for (const q of this.queue.splice(0)) q.resolve(fail(q.items, 'failed'));
      this.closed = true;
      return;
    }
    this.pump();
  }

  private expire(): void {
    if (this.closed) return;
    this.stats.deadlineHit = true;
    for (const slot of this.slots) {
      const job = slot.current;
      slot.generation++;
      if (slot.worker) void slot.worker.terminate();
      slot.worker = undefined;
      this.finish(slot);
      if (job) job.resolve(fail(job.items, 'timeout'));
    }
    for (const q of this.queue.splice(0)) q.resolve(fail(q.items, 'timeout'));
  }

  close(): void {
    if (this.closed && this.granted === 0) return;
    this.closed = true;
    clearTimeout(this.deadlineTimer);
    for (const slot of this.slots) {
      slot.generation++;
      clearTimeout(slot.timer);
      if (slot.worker) void slot.worker.terminate();
      slot.worker = undefined;
      if (slot.current) slot.current.resolve(fail(slot.current.items, 'failed'));
      slot.current = undefined;
    }
    for (const q of this.queue.splice(0)) q.resolve(fail(q.items, 'failed'));
    releaseSlots(this.granted);
    this.granted = 0;
  }
}
