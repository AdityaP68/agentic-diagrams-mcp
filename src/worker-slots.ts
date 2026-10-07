// Bounded worker slots: a call waits for a slot only until its own deadline, at most `maxQueue` calls wait (the next
// one fails at once so a stuck pool cannot pile up requests), and an aborted request leaves the queue.
import { AsyncLocalStorage } from 'node:async_hooks';
import { DiagramError } from './errors.ts';

interface Waiter {
  grant(): void;
  reject(e: Error): void;
}

const cancelled = (): DiagramError =>
  new DiagramError('CANCELLED', 'the request was cancelled', {});

/** The pool whose slot the running code already holds (a nested call then takes no second slot). */
const heldBy = new AsyncLocalStorage<SlotPool>();

const expired = (what: string): DiagramError =>
  new DiagramError('TIMEOUT', `the time budget ended ${what}`, {
    hint: 'the server is busy with other work: retry, or reduce the input',
  });

export class SlotPool {
  active = 0;
  private readonly queue: Waiter[] = [];

  constructor(
    readonly max: number,
    readonly maxQueue: number,
  ) {}

  get waiting(): number {
    return this.queue.length;
  }

  /** Resolves with an idempotent release function; rejects with TIMEOUT, LIMIT_EXCEEDED or CANCELLED. */
  acquire(endAt: number, signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) return Promise.reject(cancelled());
    if (endAt <= Date.now()) return Promise.reject(expired('before a render slot was free'));
    if (this.active < this.max) {
      this.active++;
      return Promise.resolve(this.releaser());
    }
    if (this.queue.length >= this.maxQueue)
      return Promise.reject(
        new DiagramError(
          'LIMIT_EXCEEDED',
          `${this.maxQueue} renders are already waiting for a slot`,
          {
            hint: 'the server is busy: retry in a few seconds',
          },
        ),
      );
    return new Promise<() => void>((resolve, reject) => {
      const leave = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        const i = this.queue.indexOf(waiter);
        if (i >= 0) this.queue.splice(i, 1);
      };
      const waiter: Waiter = {
        grant: () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          resolve(this.releaser());
        },
        reject,
      };
      const onAbort = (): void => {
        leave();
        reject(cancelled());
      };
      const timer = setTimeout(
        () => {
          leave();
          reject(
            new DiagramError('TIMEOUT', 'timed out waiting for a render slot', {
              hint: 'the server is busy with other renders: retry, or reduce the graph',
            }),
          );
        },
        Math.max(0, endAt - Date.now()),
      );
      signal?.addEventListener('abort', onAbort, { once: true });
      this.queue.push(waiter);
    });
  }

  /**
   * Run `fn` holding one slot from start to end. Calls to `hold` nested inside `fn` (the layout step and the PNG
   * step of one render) reuse that slot instead of queueing again behind newcomers with their deadline running.
   */
  async hold<T>(endAt: number, signal: AbortSignal | undefined, fn: () => Promise<T>): Promise<T> {
    if (heldBy.getStore() === this) return fn();
    const release = await this.acquire(endAt, signal);
    try {
      // a slot granted after the deadline or after an abort is of no use
      if (signal?.aborted) throw cancelled();
      if (endAt <= Date.now()) throw expired('while waiting for a render slot');
      return await heldBy.run(this, fn);
    } finally {
      release();
    }
  }

  private releaser(): () => void {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const next = this.queue.shift();
      if (next)
        next.grant(); // the slot passes to the next waiter
      else this.active--;
    };
  }
}

/** The server-wide limit on heavy worker threads (each may use ~1 GB): render, fs and analysis jobs share it. */
export const workerSlots = new SlotPool(2, 4);
