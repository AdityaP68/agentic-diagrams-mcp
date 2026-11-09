# Repository-scale comparison round (product review, extra to W5)

Status: planned 2026-11-10, run in Phase 4b before Phase 5. Research only: no `src/` edits, no product dependency, rivals and reference tools run locally (`docs/reviews/review-tools.md`).

Why: the Phase 3 bake-off (`docs/reviews/market-comparison.md`) tested small authored scenarios, where an agent drawing by hand beats us 82-91% to 64-66%. It did not test the claim the code pillar rests on: **a picture of a real repository (hundreds of files), built from the code**. This round tests that, against (a) an agent with no plugin that must read the code itself and draw by hand, and (b) the standard reference tools for that repo.

## Design

- **Repos (5, shapes differ)**: `nest` (large TypeScript monorepo), `fastapi` (Python package), `flask` (Python, small core), `spring-petclinic-microservices` (Java services), `pagila` (SQL schema). All in `~/trial-repos/` at pinned commits. Check file counts first; swap one for `express` or `django` if a repo is too small to need a tool.
- **One task per repo, the same text for every condition**: "Draw the structure of this repository for a developer new to it: what the main parts are and how they depend on each other." Makers never see the questions.
- **Conditions (3)**:
  - **ours**: an agent with the diagram-mcp tools (and nothing else drawing), told to answer the task with the tools.
  - **hand**: an agent with Read, Grep and Bash only, no plugin, free to write Mermaid, D2 or Excalidraw (its choice, rendered locally with `work/review/bakeoff/render.mjs`).
  - **ref**: the reference tool's own output rendered locally (madge or dependency-cruiser for JS/TS, pydeps or grimp for Python, jdeps or an import map for Java, sqlglot-based ER for the schema), made by a script, no agent judgment, default settings plus a single readability retry if the picture is empty.
- **Questions**: 5 per repo, written from the **reference tools' output** by a helper, fixed before any picture exists. Mix: which part is the biggest or most depended on, does A depend on B directly, name the parts in a cycle (or "none"), what is the top-level layout, one question that needs a number from the picture. Each question has a checkable answer, computed by script where possible.
- **Judging**: neutral file names, one blind judge per condition (as Phase 3) answers from the picture alone, one grader compares answers with the key, conditions relabelled. Count answers "in full", as in W13h.
- **Recorded per picture**: calls, tokens, wall time, picture size in pixels, whether any cut was reported.

## Success reading

Report all three scores plus cost. The code pillar claim holds only if **ours beats hand by at least 10 points** on this set (hand must read hundreds of files; if it still wins, the claim is wrong and the plans change). Beating ref matters less (ref pictures are usually unreadable at this size) but is reported.

## Budget

About 1.0M tokens in total: question builder 100k, 15 makers about 45k each (about 680k; `hand` is the heaviest), 3 judges 60k each, one grader 60k. Stop and report at 1.4x. Ledger task `review-repo-scale`.

## Human panel (second part)

After the round, a kit for 5-10 raters: blind A/B pairs from this round plus the Phase 4 look mocks, a one-page form that exports one JSON file, a key file kept apart. Built in `work/review/panel/`; the owner sends it out and collects the files. Nothing is run by raters inside the session.

## Not covered (stated up front)

One run per cell, AI judges, 5 repos. Differences under about 10 points are noise.
