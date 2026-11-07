# Runtime views

**Who this is for:** a developer debugging a slow, failed or cancelled call.
**Last verified at commit:** `abf08cd`

## One call, start to finish

![A5: analyze, render in a worker, write](diagrams/A5)

Diagram A5 shows a typical call such as `analyze_imports` with rendering on:

1. The client sends the tool call. The handler checks the input.
2. The analyzer reads files only through the sandbox. Each path is checked before it is opened (`resolveReadPath`, `src/sandbox.ts:180`).
3. The analyzer returns a Graph IR.
4. The handler asks for a worker slot. A "slot" is permission to run one heavy worker thread.
5. A worker thread lays out the graph and makes the PNG, under a time limit.
6. The handler writes the result files with `publishOut`, which validates every file name before writing any file (`src/sandbox.ts:558`).
7. The client gets file paths, statistics and a small preview, not the big image data.

## Worker pool and timeouts

![A6: worker pool and timeouts](diagrams/A6)

Diagram A6 shows how a render waits for and uses a slot.

- The server has 2 slots and a queue of at most 4 waiting calls (`src/worker-slots.ts:119`). A fifth waiting call fails at once with `LIMIT_EXCEEDED`, so a stuck pool cannot pile up requests (`src/worker-slots.ts:43`).
- Waiting counts against the call's deadline. If the deadline passes while queued, the call fails with `TIMEOUT` (`src/worker-slots.ts:76`).
- A nested use of the pool inside a call reuses the slot already held, so the layout step and the PNG step of one render do not queue twice (`src/worker-slots.ts:93`).
- Each render runs in a new worker with a heap limit of 1024 MB (`src/render/pool.ts:53`). A timer is set to the time left in the call (`src/render/pool.ts:64`). When it fires, the worker is terminated and the call fails with `TIMEOUT`.
- A cancelled request (the client aborts) terminates the worker and fails with `CANCELLED` (`src/render/pool.ts:50`).
- The slot is released only after the worker is gone, so cancelling and retrying cannot stack up workers (`src/render/pool.ts:62`).
- If a worker fails, details go to standard error and the client gets a short `INTERNAL` error (`src/render/pool.ts:83`).

## Writing is all or nothing

`publishOut` writes a group of files as one unit. If one write fails, the files this call created are removed; files that already existed are kept (`src/sandbox.ts:579`). It is not crash-safe, only error-safe.

## Claims

| Claim                                                        | Source                    | Identifier             |
| ------------------------------------------------------------ | ------------------------- | ---------------------- |
| Read paths are resolved and checked by resolveReadPath       | `src/sandbox.ts:211`      | resolveReadPath        |
| publishOut validates all names before writing the first byte | `src/sandbox.ts:539`      | resolveOutPath         |
| On a failed write, files created by the call are removed     | `src/sandbox.ts:528`      | unlinkSync             |
| The pool has 2 slots and a queue of 4                        | `src/worker-slots.ts:119` | workerSlots            |
| A full queue fails immediately                               | `src/worker-slots.ts:43`  | maxQueue               |
| A nested hold reuses the held slot                           | `src/worker-slots.ts:93`  | heldBy                 |
| Waiting too long for a slot gives TIMEOUT                    | `src/worker-slots.ts:76`  | TIMEOUT                |
| A worker is started per render job                           | `src/render/pool.ts:51`   | Worker                 |
| The worker heap is limited                                   | `src/render/pool.ts:53`   | maxOldGenerationSizeMb |
| A timer enforces the remaining time                          | `src/render/pool.ts:64`   | setTimeout             |
| The worker is terminated before the slot is released         | `src/render/pool.ts:62`   | terminate              |
| Worker failures are logged to stderr                         | `src/render/pool.ts:83`   | stderr                 |
