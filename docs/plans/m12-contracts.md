# M12 plan: contract hardening (runtime limits that actually hold)

Source: an independent analysis by another agent (Codex), each claim re-checked against the code on 2026-10-07. Goal: every configured limit and deadline holds on every path, with the cheapest fix; no new tools, no new tool-definition tokens.

## Findings and decisions

| #   | Finding (verified in code)                                                                                         | Severity | Decision                                                                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `withSlot` waits for a worker slot before the timeout timer starts; the queue is unbounded (`src/render/pool.ts`)  | MEDIUM   | Slot wait shares the call's budget (`endAt`); at most 4 callers wait, the next one fails fast with `LIMIT_EXCEEDED` and a retry hint                                                                                     |
| 2   | Client cancellation never reaches the work                                                                         | MEDIUM   | `safe()` stores the request's `AbortSignal` (AsyncLocalStorage); the pool dequeues a waiting call and terminates a running worker; new error code `CANCELLED`                                                            |
| 3   | `query_graph` and `transform_graph` build their deadline after loading, and `query.ts` checks it in only one place | LOW-MED  | Deadline created before the load; checks after load, after view build, after SCC and every 8,192 steps of a BFS. All algorithms are linear and capped by the hard IR limits, so this is about fairness, not runaway cost |
| 4   | `render_graph` with `graphFile` skips the configured `maxNodes`/`maxEdges` (inline graphs obey them)               | LOW-MED  | Render applies the configured limits to files too. `query_graph` and `transform_graph` deliberately keep the hard IR cap only: reducing a big analyzer graph is their job                                                |
| 5   | `finishRender` writes svg, source, png one by one; a failure in between leaves files while a comment promises none | LOW      | `Sandbox.publishOut` writes the set and removes the files THIS call created if any write fails (all-or-nothing on error; not crash-atomic, stated)                                                                       |
| 6   | The skill still says charts are planned                                                                            | MEDIUM   | Fix the text; add a test that fails when the skill names a type the catalog lists as supported while calling it planned                                                                                                  |
| 7   | The threat model does not say that tool results reach the model's context                                          | LOW      | One paragraph in `docs/evidence/threat-model.md`                                                                                                                                                                         |

Not done, with reasons: tool `outputSchema` (adds tokens to every tool definition for little gain with LLM hosts); server `instructions` (also tokens; revisit in the multi-host phase, where hosts without skills need them); a render cache or index (v1 non-goal).

## Tasks

| ID     | Task                                                               | Est |
| ------ | ------------------------------------------------------------------ | --- |
| M12-T1 | Plan, ledger, tests first (`test/m12/*.test.ts`)                   | 25k |
| M12-T2 | Pool: `SlotPool` (deadline, bounded queue, abort), request context | 20k |
| M12-T3 | Query and transform deadlines; render `graphFile` limits           | 15k |
| M12-T4 | `publishOut`; skill text and test; threat-model paragraph          | 15k |
| M12-T5 | Gate, independent review (budgeted), fixes, commit and tag `m12`   | 60k |

Estimate about 135k output plus the reviewer; stop and report at 1.4x.

## Review outcome (independent Opus review, 2026-10-07)

Fixed: a two-phase render re-queued for its PNG behind newcomers and timed out (a render now holds one slot from layout to PNG, `SlotPool.hold`); the failing write's own partial file was not removed (`publishOut` registers a new target before writing); the analysis pool (schema, infra, bpmn, openapi) had the old unbounded queue (now the shared bounded pool; the parse pool stops waiting on cancel); configured limits now apply inside `renderGraph`, so transform and analyzer renders obey them; an expired deadline or aborted signal is refused before a worker is spawned; a slot is released only after its worker is gone; query and transform deadlines also fire on cancel; a cancelled batch stops; the retry hint survives in analyzer `skipped` reasons; tests now count deadline checks on a 20,000-node graph, inject a failure after file creation, and cover the convoy.
Documented, not fixed: parse workers and the git subprocess ignore cancellation (they stop at the deadline); existing files are overwritten in place; two servers sharing an output directory (see the threat model).
