# Errors: what they mean and what is measured

The tools are deterministic (the same input gives byte-identical output), but their input is written by a model, and a rejected input is the tool working. What must be zero is the other kind: a fault in the server.

| Class          | Codes                                                                            | Whose it is                                  | Target                                  |
| -------------- | -------------------------------------------------------------------------------- | -------------------------------------------- | --------------------------------------- |
| Server fault   | `INTERNAL`                                                                       | a bug in diagram-mcp                         | **0**, always; any occurrence is fixed  |
| Resource limit | `TIMEOUT`, `LIMIT_EXCEEDED`, `CANCELLED`                                         | the input was too big or too slow for budget | rare; a TIMEOUT on small input is a bug |
| Caller input   | `INVALID_INPUT`, `INVALID_PARAMS`, `PATH_DENIED`, `NOT_FOUND`, `NOT_IMPLEMENTED` | the agent's request                          | falling over time, by fixing the cause  |

A caller error is still ours to reduce when the interface invited it: two of the trial's failed calls were `edges` written with `from` / `to` (the sequence spec's names) where a graph wants `source` / `target`. The description now names the fields, the edge alias reads the common slip, and every error names the `path` and what was `expected`.

## What is measured

- **Fuzzing, every release gate** (`test/fuzz/tools.fuzz.test.ts`, seeded): for each of the 18 tools, schema-shaped, noisy and valid-seed-mutated inputs over real stdio against a hostile filesystem; the only accepted outcomes are a result or a structured error that is not `INTERNAL`, without a stack frame, and a server that still answers. A second group (the usual agent mistakes) takes every valid seed and applies one slip at a time: a key renamed to its usual synonym, a key dropped, a value of the wrong type (up to 120 calls per seed, deterministic).
- **Trial runs** (`docs/trials/results.jsonl`): `diagramErrors` and `diagramErrorCodes` per run; `npm run trial:report` prints the codes and the server-fault count. First trial, saved streams of 84 runs: 16 results from our tools, 2 errors, both `INVALID_INPUT` on `render_graph` (the `from` / `to` slip), 0 `INTERNAL`, 0 `TIMEOUT`.
- **Real use** (`npm run usage:report`): the server records every failed call (tool, code, normalized issue patterns, no values) in the day's `failures.jsonl`; the report prints failures by cause, the most repeated mistakes, recoveries on retry and the trend per day. A non-zero server-fault count there is the first thing to look at.

## Limits of this evidence

The trial has few diagram calls, one model and one repetition: it shows no fault, not that none exists. Fuzzing finds crashes and hangs, not wrong pictures. The record counts only failures and calls that wrote files, so rates for tools that write no files read high (stated in the report).
