# Efficient repair and development workflow

This is a proposed follow-on backlog; the audit did not implement these changes.

## Model allocation

Use Astra for threat-model decisions, ambiguous semantics, architectural seams and final adjudication. Use Sol 6.1 for bounded implementation, reachability checks, reproduction, regression tests and routine refactors. Use Luna only for mechanical inventories or renames with a complete mapping and deterministic checks; its setup overhead is not worthwhile for a small one-off task. No extra model is needed for grep, compiler output, manifests, hashing or test execution: let tools do that work.

This is a task-based recommendation, not a proven global optimum or guarantee of accuracy. Official guidance describes Astra for demanding analysis and Sol 6.1 for complex work with cost/latency constraints: https://developers.openai.com/api/docs/guides/model-selection . The audit used two fresh-context Sol 6.1/high agents for inventory and verification and one Astra/high agent for adversarial review. The coordinator independently reran the main security probes and reconciled findings.

**Sol 6.1 is appropriate now for the implementation queue.** Keep Astra on design/review of the filesystem boundary fix and URL privacy policy. A manual switch of the main chat is unnecessary when the coordinator can assign the bounded work directly. No measured token totals were available for this audit; do not present predicted savings as actual savings.

## Tasks and acceptance

| Order / task                                                    | Owner model                                  | Independent check                                                                | Done means                                                                                                                                     |
| --------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Define filesystem security boundary and fix ancestor changes | Astra design; Sol 6.1 implementation         | Astra adversarial reviewer with narrow fresh context                             | Existing output escape and read-error disclosure probes fail closed; read/write/append/publication/rollback covered; race limitations explicit |
| 1b. Preserve secret policy through root narrowing               | Sol 6.1; Astra reviews trust assumptions     | Real filesystem analyzer fixtures                                                | Implicit roots inside secret subtrees remain denied; contextual exclusions survive narrowing without blocking legitimate allowed roots         |
| 2. Define URL redaction and identifier policy                   | Astra policy review; Sol 6.1 implementation  | Separate reviewer checks artifacts, not just helper output                       | Query/userinfo/fragment credentials absent from IDs, attrs, labels, previews and persisted IR; safe distinguishing metadata retained           |
| 3. Repair parser waiter lifecycle                               | Sol 6.1                                      | Focused cancellation/fairness test and Astra review if semantics remain disputed | Canceled waiters removed; live request wakes promptly; expired/aborted requests never receive capacity; limits remain bounded                  |
| 4. Make evaluator failure meaningful                            | Sol 6.1                                      | Independent fake-runner tests                                                    | Valid wrong selections, invalid runs and empty corpus fail as specified; thresholds explicit and reported                                      |
| 5. Clean and reproducible package staging                       | Sol 6.1                                      | Exact manifest/source-to-output comparison                                       | Renamed/deleted source cannot survive in package; stale-output fixture caught; clean temp install launches all 18 tools                        |
| 6. Restore release checks                                       | Sol 6.1                                      | One full quiet-tree run after fixes                                              | Format/schema/type/lint/tests pass; coverage/mutation tooling vetted and measured; scope matches agreed criteria; macOS/Linux checks recorded  |
| 7. Correct live capability/version metadata                     | Sol 6.1                                      | Catalog-to-registry contract tests                                               | Actual renderer/output kinds, planned statuses, engine caps and versions agree across tools/docs/package                                       |
| 8. Prune exports and optional scripts                           | Sol 6.1; tools for enumeration               | Compile + focused consumers + command checks                                     | Each removal has reachability rationale; manual entrypoints/worker/assets retained; no shotgun deletion                                        |
| 9. Rename by domain in isolated batches                         | Sol 6.1; optional Luna for a fixed mapping   | Manifest, references, build/package and targeted tests                           | Source/test/doc/script references migrated together; output bytes stable; no unrelated behavior changes                                        |
| 10. Refactor lifecycle and error primitives                     | Astra defines seams; Sol 6.1 implements      | Review behavior differences before sharing code                                  | Cancellation, deadlines, memory and diagnostic contracts preserved; less duplication with unchanged output/semantics                           |
| 11. Establish independent quality benchmark                     | Astra rubric; Sol 6.1 harness                | Human-verified corpus and independent reviewer                                   | Precision/recall and unresolved coverage by language; visual readability cases; first-call valid spec rate and total retries measured          |
| 12. Product expansion                                           | Astra product/architecture; Sol 6.1 features | Evidence-based acceptance per feature                                            | Add provenance/change-impact/architecture rules before broad unsupported catalog expansion                                                     |

Tasks 1–3 can be designed in parallel, but only one writer should own shared sandbox/request/worker infrastructure at a time. Task 2 mostly touches format analyzers and can be isolated. Tasks 4–5 are independent tooling work. Perform broad naming and consolidation only after security/correctness fixes have stable regression tests.

## Per-task contract

### Before-and-after design reviews — owner requirement

When implementation resumes, create a learning review document for **each repair or cleanup task** under `audits/2026-11-07/changes/<descriptive-task-name>.md`. Capture the before evidence **before editing**; complete the after evidence when the change is verified. This requirement was recorded on 7 November 2026; implementation is deferred until the owner resumes it.

Each document must include:

1. **Problem and invariant:** the concrete trigger, impact, and behavior the design must guarantee.
2. **Before:** baseline commit/worktree state, relevant code excerpts or architecture sketch, exact input/reproducer, and observed output. Keep original evidence immutable and link it.
3. **Design decision:** explain why the old design failed, the alternatives considered, the chosen approach, and its tradeoffs in plain language.
4. **After:** corresponding code/diff and the result of running the same input under comparable conditions. For visual changes, include matching before/after images; for cleanup, include reference/manifests or dependency-graph differences.
5. **Verification and limits:** regression evidence, commands/results, compatibility or performance effects where relevant, and anything still unproven. Label environment differences and pending checks explicitly.
6. **Design practice learned:** a transferable principle, when to apply it, and how a future review or automated check can catch this class of mistake.

Use a short before/after comparison table where it improves clarity. Keep one coherent document per task and link it from the task's completion record. A diff alone is insufficient: the document should teach the reasoning behind the change without requiring this chat. Never invent baseline measurements or describe an unverified after state as complete.

Give each helper: exact files it owns, the defect and reproducer, invariant/acceptance criteria, forbidden scope expansion, required evidence, and a short report format. Do not fork the entire conversation unless necessary. Require the result to include files changed, commands executed, observed results, unresolved questions and practical impact.

The reviewer receives the problem and acceptance criteria before the implementation narrative. An independent reproduction or counterexample is worth more than two agents agreeing with the same summary. Escalate to Astra on conflicting evidence, unclear security assumptions, or semantic changes; do not escalate grep and mechanical edits.

Use focused tests while iterating. Run the full gate once for the integrated change on a quiet tree, and repeat only for new failures or changes. Mark environment failures separately from code failures. Never bless a check because a process returned zero without verifying what was exercised.

## Token and time discipline

- Start with scripts for inventories, counts, hashes and dependency graphs; send summaries and small relevant snippets to reviewers.
- Use at most three helpers plus the coordinator; avoid multiple agents reviewing the entire repository independently.
- Keep one machine-heavy test/performance lane. Parallel reasoning is cheap in CPU; multiple compiler, fuzz and benchmark processes can invalidate timing evidence.
- Store evidence in files once and cite it; do not repeatedly paste large logs into agent contexts.
- Agree a task budget from measured comparable work when available. This audit has no defensible per-model actual-token accounting, so collect it in future runs before claiming efficiency improvements.
- Gate completion by evidence and explicit remaining limitations, not number of agents, total test count, or “AI generated” assumptions.
