# Scale and performance (W7)

Product review, Phase 2, 2026-11-09. Question: where does it stop being useful (time, memory, readability), on a normal laptop and a loaded one?

**Method.** `work/review/scale/scale.mjs` (run: `node work/review/scale/scale.mjs 10,1000,10000,50000 --runs 3 --real`) generates TypeScript repositories of 10, 1,000, 10,000 and 50,000 files (folders of 50; each file imports up to 3 earlier files and has an interface, a class that extends or uses another, and two functions that call imported ones), plus three real ones: nest `packages/` (about 2,700 files), fastapi (3,239), this repository's `src`. Each of `analyze_filesystem` (tree PNG), `analyze_imports`, `analyze_calls`, `analyze_types` (all with `render: true`) runs through the real stdio server: **cold** (new server per call, 3 runs, 1 at 50k), **warm** (same server, 3 calls in a row), **parallel** (the four at once in one server). Peak server RSS sampled every 100 ms. Raw results: `work/review/scale/results-2026-11-08T23-23-51-045Z.json`, log `run-loaded.log`. Machine: Apple M1, 8 cores, the same one as `docs/evidence/perf-baseline.json`.

**This is the loaded-machine run**: load average 18 to 112 during the runs (median about 60), with other sessions working. A quiet rerun is an owner step (end of file). Loaded numbers are an upper bound.

## Time and memory (cold and warm together, ms)

| target           | filesystem p50 / p95 | imports p50 / p95 | calls p50 / p95            | types p50 / p95            | peak RSS |
| ---------------- | -------------------- | ----------------- | -------------------------- | -------------------------- | -------- |
| 10 files         | 252 / 276            | 399 / 604         | 764 / 870                  | 543 / 599                  | 294 MB   |
| 1,000            | 812 / 846            | 1,096 / 1,473     | 1,035 / 1,196              | 1,033 / 1,216              | 287 MB   |
| 10,000           | 2,837 / 3,539        | 3,565 / 3,865     | 4,216 / 4,411              | 4,078 / 7,786              | 453 MB   |
| 50,000           | 6,099 / 8,824        | 16,349 / 18,143   | 12,603 / 20,144 (time cut) | 17,857 / 21,272 (time cut) | 874 MB   |
| nest `packages/` | 2,533 / 3,268        | 6,493 / 8,285     | 4,199 / 5,661              | 3,228 / 3,551              | 430 MB   |
| fastapi          | 4,926 / 5,164        | 3,037 / 3,503     | 2,432 / 2,798              | 1,592 / 3,451              | 510 MB   |
| this repo `src`  | 454 / 624            | 864 / 931         | 467 / 536                  | 1,026 / 1,146              | 373 MB   |

- **Up to 10,000 files every tool answers in under 5 s at p50 even on a loaded machine; memory stays under 0.5 GB.** At 50,000 files imports take about 16-18 s and calls and types reach the per-call deadline (the analysis slice of the 30 s budget, about 20 s); peak RSS 874 MB, under the 1 GB budget but close.
- **No call failed** (0 errors in 188 calls). Every cut is reported in `truncated` (`nodes`, `edges`, `members`, `timeout`).
- **Repeated calls re-parse**: warm medians equal cold medians within noise (10k imports 3.6 s cold, 3.6 s warm; 10k calls 4.2 s and 4.3 s). There is no cache, so an agent that asks three questions of one repository pays three full parses. The one exception (fastapi types 3.3 s cold, 1.6 s warm) is the OS file cache.
- **Parallel calls do not overlap at 10,000 files**: the four tools at once took 15.5 s, the same as their cold medians added up (15.3 s). Analysis runs in worker slots, but under this load the machine was the limit. At 50,000 files all three graph analyzers in parallel hit the deadline.
- **Under load, the same call gives different output at 50,000 files**: analyze_types was cut by `timeout` in 2 of 4 runs and not in the other 2; analyze_imports was cut only in the parallel run. The cut is reported, but byte-identical output (a product rule) holds only when the deadline is not reached. That is expected of a deadline, and worth stating in the docs: on large repositories, scope the path.

## Readability by size (what the agent gets back)

| target           | imports picture                                                      | calls picture                                          | types picture         | folder tree PNG                          |
| ---------------- | -------------------------------------------------------------------- | ------------------------------------------------------ | --------------------- | ---------------------------------------- |
| 10 files         | 10 nodes, 18 edges, readable                                         | 30 nodes, readable                                     | 20 nodes, readable    | 337 x 336, readable                      |
| 1,000            | **collapsed to depth 1: one box, 121 x 101 PNG, status `rendered`**  | skipped: 3,000 nodes over the render cap (with advice) | skipped: 2,000 nodes  | **66 x 3,945**                           |
| 10,000           | one box                                                              | skipped                                                | skipped               | **17 x 3,818**                           |
| 50,000           | one box                                                              | skipped                                                | skipped               | **17 x 3,858**                           |
| nest `packages/` | collapsed to depth 3: 197 nodes, 877 edges, **2,400 x 318** hairball | skipped (4,583 nodes)                                  | skipped (1,664 nodes) | 91 x 3,972                               |
| fastapi          | 227 nodes, 388 edges, 2,400 x 137                                    | skipped                                                | 663 nodes, rendered   | 33 x 3,920                               |
| this repo `src`  | 188 nodes, 637 edges, 2,400 x 152                                    | skipped (1,011 nodes, 2,486 edges; caps 1,000 / 2,000) | 319 nodes, rendered   | 385 x 4,000, readable as a scrolled list |

Findings:

1. **Skipped renders are honest and helpful** (calls and types): the result says why and suggests `mode` with an entry and a smaller depth. This is the behaviour to copy everywhere.
2. **Import auto-collapse can collapse to nothing**: on a repository whose files sit under one top folder (`src/pkgN/...`), collapsing to depth 1 leaves a single box, reported as `rendered`. The collapse should pick the deepest depth that fits the cap, and never return fewer than about 5 nodes without saying so.
3. **"Rendered" is not "readable"**: between about 60 and 1,000 nodes the graph is drawn into a 2,400-pixel-wide strip (aspect ratio up to 16:1) with no warning: nest, fastapi and our own `src`. This is the same silent-failure class as in `agent-cost.md` (a 300-node graph at 1341 x 4000). The readability threshold from Phase 1 (general graph layout drops to doc-ready 2 or less above about 20 nodes) and this run agree: **a readability guard belongs at about 60 nodes**, not at the 1,000-node render cap.
4. **Large folder trees are shrunk into a sliver**: the tree PNG is scaled to the 4,000-pixel height limit, so 1,000 or more files become a strip 17 to 91 pixels wide with unreadable text, no `truncated` entry and no warning. A tree above about 150 rows should be cut by depth (and say so) or switch to the treemap.

## Proposal for `docs/evidence/perf-baseline.json` (not edited; the baseline changes only through `npm run perf -- --update-baseline`)

Keep the current five budgets. Add, measured by `npm run perf` on a quiet machine, once the owner agrees:

| new metric                                                                                                                   | budget                  | today (loaded)       |
| ---------------------------------------------------------------------------------------------------------------------------- | ----------------------- | -------------------- |
| `calls10000Ms`, `types10000Ms` (generator above)                                                                             | 10 s                    | 4.2 s, 4.1 s         |
| `imports50000Ms`                                                                                                             | 30 s (no `timeout` cut) | 16-18 s              |
| `peakRssMb` at 50,000 files                                                                                                  | 1 GB                    | 874 MB               |
| readability: no `rendered` result with fewer than 5 nodes from a non-empty repository, none wider than 4:1 without a warning | 0                       | fails (finding 2, 3) |

## Owner step

Quiet rerun (load average under about 5, Mac awake, nothing else running): `node work/review/scale/scale.mjs 10,1000,10000,50000 --runs 3 --real`, then compare with this file. Generated repositories stay in `work/review/scale/gen/` (about 61k files, 238 MB; delete with `rm -rf work/review/scale/gen` when done).
