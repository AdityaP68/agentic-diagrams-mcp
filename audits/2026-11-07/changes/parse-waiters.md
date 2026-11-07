# Task 3: canceled parse waiters no longer starve live work (audit F3)

## Problem and invariant

`acquireSlots` (`src/parse/pool.ts`) queued a wake callback per waiter. A canceled waiter's callback stayed in `slotWaiters`, so `releaseSlots` woke dead callbacks instead of a live request; the live request waited for its own deadline although slots were free. Invariant: a waiter that ends (released, timed out or canceled) is always removed from the queue, a canceled request never takes a slot, and a release wakes a live waiter.

## Before (captured before the edit)

`test/parse/pool-waiters.test.ts` against the old code: with 4 slots held, 4 canceled waits, then a live wait and release of all slots, the live request waited the full 10 s deadline (test timeout, red); an already-aborted request acquired a free slot (red). The "timed-out waiter leaves nothing behind" case was already correct (green).

## Design decision

One idempotent `settle` closure per wait handles all three endings (release, timeout, abort): it clears the timer, removes the abort listener, removes itself from `slotWaiters` and resolves. `throwIfCancelled()` runs at the top of every loop turn, so it also covers the free-slot path and the turn after a wake. The deadline is deliberately NOT checked when a slot is free: an expired deadline with a free slot opens a pool whose own deadline timer reports every item as timed out, which is the documented partial-result path (`test/imports/adversarial.test.ts`, 1 ms budget). A first attempt that threw TIMEOUT at entry broke that contract and was reverted; the test now pins the intended behavior (`pool-waiters.test.ts`).

## After

4 of 4 pool tests pass; `test/parse test/imports test/m7b` (206 tests) pass; typecheck and eslint clean.

## Verification and limits

Not changed: the render and format-analysis pools (`src/render/pool.ts`, `src/m7a/pool.ts`) have their own waiter logic with different lifecycles; the audit warns against merging them blindly, and they were not reproduced as defective here. Listed for the shared-primitive task (audit task 10).

## Design practice learned

Every way a wait can end must undo what the wait registered, in one place. And a "stricter" check at a boundary can silently remove a documented degraded-mode contract: run the neighbouring suites before keeping it.
