# STATE

**v1 is built.** Everything through the milestone tags (`m0` to `m13`) and the later pieces below is committed and tagged. Overview and install: `README.md`.
**Status:** `main` has 18 tools (list in `README.md`). 3,169 tests green (`npm run check`; one Linux-only test skipped on macOS). Tool definitions cost about 8,800 tokens (`npm run tools:cost`).

## Owner actions (what could not be done inside a session)

1. Install the coverage and mutation dev tools (commands in `docs/evidence/exit-criteria.md`, criteria 2 and 3), run `npm run coverage` and `npm run mutation`, record the numbers there.
2. From a normal terminal: `npm run evals` (40 prompts, tool selection and skill triggering; it cannot run inside a session), and `npm run net:linux` on a Linux machine.
3. Decide the tool-surface question (`docs/plans/tool-surface.md`: 18 tools now; the next saving, moving render options out of the analyzers, changes behavior and should be decided with eval numbers).
4. Optional: retrospective Opus reviews of M4, M5, M6, M8 (exit criterion 8 is PARTIAL), ledger calibration (criterion 9), dogfooding (`docs/evidence/dogfood.md`).
5. Plugin install from the local path: steps in `README.md`.

## Done since v1

Charts (`m11`), hardening (`m12`), daily output folders (`m13`), line style, explicit use, wide graphs A-C: one line each with tags and plans in `docs/history/since-v1.md`. Why-we-chose records: `docs/decisions.md` (read on demand). The always-loaded files are capped by `test/harness/context-budget.test.ts`; history goes to `docs/history/`, never here.

## Current work (update at each step; this survives compaction)

**Product review** on branch `product-review` (plan `docs/plans/product-review.md`, verdict `docs/reviews/product-verdict.md`): **Phase 6 build** in the order of `docs/plans/phase6-design-review.md`, owner-decision defaults in force. Done: truth pass, milestones 1-10 (last: shapes-and-ends), all merged here. On branch `member-rows` (tag `readable-pictures`, not yet merged): picture-quality fix after owner feedback (readable collapse limits lines to 40, counts takeaway on small pictures, path-tail labels and file counts). Done: member-rows, lifecycle-kind, canvas-core, canvas-routing, sequence-frames, agent-friction, matrix-styling, process-kind, routing-and-labels, authored-retest, authored-kind-fixes, side-panels, png-scale, atomic-output-writes and state-machine-readability (same-name tags; member-rows owner acceptance batch pending; agent-friction skill text parked, `docs/loop/parked/agent-friction-text.md`; owner choices from authored-kind-fixes in `docs/loop/parked/authored-kind-fixes-decisions.md`). Autonomous loop running: `docs/loop/queue.md` (untracked during the run); retest verdict and next-item proposals in `work/excalidraw-trial/COMPARISON-2.md` (git-ignored); routing leftovers: `docs/loop/parked/routing-picture-leftovers.md`.

## Checks and open trial question

Showcase (free) and agent trial batches (`--budget 1`, owner-run), the last class-diagram batch and its open flask `TYPE_CHECKING` question, gate-run notes: `docs/history/since-v1.md` (last section).

## Next steps after that

0. Cleanup: quick wins from `docs/plans/cleanup-audit.md` are done; the rest of it (dead code, duplication, stale docs) is the work list, in the order given there.
1. Naming cleanup: replace milestone codes (`m5`, `M11`) in paths, goldens, tags and docs, plan `docs/plans/naming-cleanup.md` (owner decisions listed there).
2. Other planned catalog rows with a reason in `docs/knowledge/diagram-catalog.md` (react-component-tree: the extractor already records JSX usage; data-lineage, petri-net and others have no plan).
3. Tool-surface consolidation if the eval numbers support it.

## Process

- Rules are in `docs/rules.md` (loaded every session); `docs/lessons.md` is the append-only archive (grep it). Every milestone: plan in `docs/plans/`, tests first from the spec, `ledger start`, pre-review checklist (including `test/harness/analyzer-invariants.test.ts`), an INDEPENDENT Opus review (found HIGH issues every time), regression test per finding, `npm run test:full`, commit and tag. Budget: stop and report at 1.4x of output plus helper reports.
- Parallel runs: `docs/PARALLEL.md`.

## Known follow-ups

- `SvgResult.stats` lacks a typed `truncatedLabels` field (M6 casts it).
- Mermaid export is validated by our structural checker (pinned Mermaid 11.4 subset), not by Mermaid; risks in `docs/knowledge/engine-notes/m8.md`.
- `analyze_git` leaves its scratch dir in the OS temp dir if the server is killed mid-run (no startup sweep yet).
