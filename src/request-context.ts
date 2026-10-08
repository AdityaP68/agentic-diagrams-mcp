// What the code serving one MCP request needs to know without threading parameters through every layer: the
// request's AbortSignal (the render pool reads it), the tool being served, the day folder chosen for this call and
// the output files written so far (the daily record is built from them). Set up once per tool call.
import { AsyncLocalStorage } from 'node:async_hooks';
import { DiagramError } from './errors.ts';

export interface RecordedFile {
  name: string;
  bytes: number;
  sha256: string;
}

export interface RequestStore {
  signal?: AbortSignal | undefined;
  tool?: string | undefined;
  /** The day folder of this call (decided at its first write, so one call never spans two folders). */
  day?: string | undefined;
  files: RecordedFile[];
}

const store = new AsyncLocalStorage<RequestStore>();

/** Run `fn` as one request: fresh file list, its signal and tool name. */
export const runRequest = <T>(
  init: { signal?: AbortSignal | undefined; tool?: string | undefined },
  fn: () => T,
): T => store.run({ ...init, files: [] }, fn);

/** The store of the request being served (undefined outside one). */
export const requestStore = (): RequestStore | undefined => store.getStore();

/** Make `signal` the current request's signal (starting a request when none is active, as unit tests do). */
export function withRequestSignal<T>(signal: AbortSignal | undefined, fn: () => T): T {
  const cur = store.getStore();
  if (cur) {
    cur.signal ??= signal;
    return fn();
  }
  return store.run({ signal, files: [] }, fn);
}

/** The signal of the request this code is running for (undefined outside a request). */
export const currentSignal = (): AbortSignal | undefined => store.getStore()?.signal;

/** Throw CANCELLED when the request this code runs for has been cancelled by the client. */
export function throwIfCancelled(): void {
  if (currentSignal()?.aborted) throw new DiagramError('CANCELLED', 'the request was cancelled');
}
