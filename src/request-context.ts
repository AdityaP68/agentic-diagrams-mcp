// The AbortSignal of the MCP request being served, visible to the work it starts without threading a parameter
// through every layer: `safe()` stores it, the render pool reads it.
import { AsyncLocalStorage } from 'node:async_hooks';
import { DiagramError } from './errors.ts';

const store = new AsyncLocalStorage<{ signal?: AbortSignal | undefined }>();

/** Run `fn` with the request's signal as the current one. */
export const withRequestSignal = <T>(signal: AbortSignal | undefined, fn: () => T): T =>
  store.run({ signal }, fn);

/** The signal of the request this code is running for (undefined outside a request). */
export const currentSignal = (): AbortSignal | undefined => store.getStore()?.signal;

/** Throw CANCELLED when the request this code runs for has been cancelled by the client. */
export function throwIfCancelled(): void {
  if (currentSignal()?.aborted) throw new DiagramError('CANCELLED', 'the request was cancelled');
}
