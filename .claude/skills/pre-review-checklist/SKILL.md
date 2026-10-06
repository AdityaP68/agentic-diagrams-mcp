---
name: pre-review-checklist
description: Self-check to run on your own diff BEFORE calling the reviewer subagent. Built from recurring reviewer findings (docs/lessons.md). Run it, fix what it finds, then review.
---

Walk the diff once per item and write down the answer; do not skim.

1. **Untrusted text to output.** Every string from input (ids, labels, kinds, names, paths) that reaches SVG/XML/DOT/Mermaid/JSON/stdout/filenames: is it escaped or sanitized for that sink, and are control characters (C0, DEL, U+2028/9) rejected or stripped? Test it through every engine AND the PNG step (resvg is the XML well-formedness check).
2. **Bounded everything.** For each loop, recursion, queue, regex and file read: what is the cap (count, depth, bytes, time), where is it enforced, and what happens at the cap (structured error or reported truncation, never silent)? Is the cap measured on adversarial input (random cyclic graphs, deep nesting, wide directories, huge files), not just friendly input?
3. **Complexity.** Any `[...arr, x]` in a loop, `indexOf`/`find` inside a loop, or nested scans over user-sized data? Use maps and in-place push.
4. **Filesystem.** All reads through `Sandbox.readFile/listDir`; all writes through `writeOutFile`. Symlinks not followed, secrets skipped per entry, FIFOs/devices refused, hard links refused for writes.
5. **Partial failure.** Validate everything before writing anything; failures leave no orphan files; one time budget for the whole call.
6. **Determinism.** Sorted iteration (code-unit order, not locale), no time/random/env in output bytes, hash covers everything that changes bytes and nothing that does not.
7. **Unresolved is reported.** Anything not analyzable is emitted as `unresolved` with a reason, and counted in the summary.
8. **Concurrency.** Can two calls run at once? Shared mutable state, worker/process counts, memory ceilings.
9. **Errors.** Structured code/path/expected/got; no stack traces, file contents or absolute roots leaked to the client.
10. **Tests.** Hostile-input test per sink; test at the configured maximums; tests not derived from reading the implementation (use the `test-writer` subagent for analyzer ground truth).

Mechanical first: add the new analyzer to `test/harness/analyzer-invariants.test.ts` (fixture with canary text in comments, literals, defaults; asserts valid IR, unique ids, no canary in output, determinism) and make it pass before walking the list.

Then run `npm run test:full`, then spawn the narrow reviewer (about 25 tool calls, only the changed files).
