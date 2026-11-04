# Fresh verification and performance evidence

Date: 15 October 2026. This document records what actually ran and distinguishes product failures from restrictions in the review environment.

## Snapshot and environment

- Base commit: `983773851abde54c1afa095ceb0cc393ce095ade`.
- Snapshot: `/private/tmp/diagram-review-20261015.SALeOm`, copied from tracked and nonignored untracked files, including unfinished wide-graphs code/spec/tests. `node_modules` links to the installed workspace dependencies; this is not a clean dependency installation or clean Git clone.
- Source fingerprint recorded by the harness: `356bee372df599fd16a1d39d03d65e49febf51620f99e35f367e4994ce2a57cb`. The hashing method is in the measurement script; it is not a Git commit ID.
- Machine: Apple M1, eight cores, 8 GiB RAM, macOS arm64, Node v24.19.0.
- A separate pre-existing test run was active. Review-focused checks also overlapped part of measurement. Timing is therefore **under workstation contention**, not idle performance or a controlled comparison with the old benchmark.
- Review artifacts live in `docs/reviews/`. Production code, existing goldens, dependency files and release configuration were not changed by this review.

## Correctness and build checks

| Check                                         | Fresh result                                                                | Interpretation                                                                                                        |
| --------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| TypeScript + lint in `npm run test:full`      | Passed before the command entered Vitest                                    | Static gates passed for the captured snapshot                                                                         |
| Build used by test global setup               | Passed                                                                      | End-to-end checks and benchmarks used freshly compiled snapshot code                                                  |
| Full suite                                    | Incomplete; interrupted after approximately 14 minutes                      | Concurrent workload and slow progress made this unsuitable as a clean-release run; no full passing count is claimed   |
| Focused contracts and wide-graphs tests       | **56/56 passed**, five files                                                | Covers 26 shared-contract checks and 30 new grouping/prefix/packing checks; not every renderer/analyzer               |
| Targeted type-analyzer stdio integration      | **1 failed**, four unrelated tests excluded by name filter                  | Existing `m7b.types.ts.ir.txt` golden differs at `test/e2e/m7b.e2e.test.ts:119` after the intentional grouping change |
| Schema check                                  | Passed using `node --import tsx scripts/export-schema.ts --check`           | Equivalent script entry avoids the CLI's restricted IPC listener                                                      |
| Formatting                                    | Passed after excluding the review-created root `review-*.json` test reports | The initial full scan flagged only our generated test report, not candidate source; existing ignore rules still apply |
| Parser expired/aborted admission reproduction | Defect reproduced                                                           | A free slot was granted to a request that was already aborted and expired                                             |

Machine-readable results: [focused tests](2026-10-15-focused-tests.json), [type integration](2026-10-15-types-e2e.json).

Focused command:

```sh
npm run test:unit -- test/m12/contracts.test.ts test/wide-graphs \
  --maxWorkers=1 --reporter=json \
  --outputFile=/private/tmp/diagram-review-20261015.SALeOm/review-focused-tests.json
```

Targeted integration command:

```sh
npm run test:unit -- test/e2e/m7b.e2e.test.ts \
  -t 'analyze_types returns' --maxWorkers=1 --reporter=json \
  --outputFile=/private/tmp/diagram-review-20261015.SALeOm/review-types-e2e.json
```

Formatting was checked with `node node_modules/prettier/bin/prettier.cjs --check . '!review-*.json'` in the snapshot. The normal schema npm script initially failed because the review sandbox disallows the `tsx` CLI's Unix-socket listener (`listen EPERM`); invoking the same script through Node's loader succeeded. This is not a schema-generation defect.

The incomplete full suite also reported an OS-denial-test failure. A minimal `/usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' /usr/bin/true` independently failed with `sandbox_apply: Operation not permitted` under the review sandbox. Consequently that environment cannot establish fresh OS-level network-denial evidence. The existing retained evidence is historical; it is not replaced by a new passing result here.

The overlong review Vitest process was interrupted explicitly. A process check found no remaining server processes with this snapshot's launcher path. The unrelated pre-existing test run was not stopped.

### Confirmed parser defect

Using the snapshot's source and `node --import tsx --input-type=module`, the coordinator independently passed an already-aborted signal and a deadline in the past to `ParsePool.open` while capacity was available. Observed:

```json
{ "alreadyAborted": true, "expired": true, "granted": 1, "deadlineHit": false }
```

The engineering reviewer separately reproduced stale cancelled waiters delaying a later live request past its deadline. Full reproduction steps and source references are in the [engineering appendix](2026-10-15-engineering.md#reproduction-appendix). These checks allocate admission slots without real parser workers, so the finding does not depend on parsing speed or machine load.

## Fresh local benchmark

[Raw measurements](2026-10-15-measurements.json) retain every sample, result status, dimensions, error, payload size, source fingerprint and machine information. [Harness](2026-10-15-measure.mjs), [instrumented launcher](2026-10-15-measure-server.mjs).

Method: real MCP stdio calls to a freshly built snapshot; default 30-second server deadline; small fixed synthetic fixtures; no model inference or external network calls. Three samples per sequential case, with the renderer doing SVG+PNG and a preview. Cold start includes process startup, connection, tool listing and a selected catalog lookup. Fixture generation is excluded from operation timing. RSS is sampled every 50 ms in the server using `process.memoryUsage.rss()`; it includes server worker threads, excludes the client and other processes, and may miss brief peaks or periods when the event loop is blocked.

**All timings below are under contention. Do not divide them by the historical baseline and call the result a software regression.** The fixture shapes, preview choices, default timeout and sampling method also differ from the historical benchmark.

| Operation                                              |           Samples | Min / median / max      | Sampled peak server RSS | Outcome                                                                    |
| ------------------------------------------------------ | ----------------: | ----------------------- | ----------------------: | -------------------------------------------------------------------------- |
| Cold start → catalog                                   | 3 fresh processes | 2.000 / 2.032 / 2.399 s |           87.9–90.8 MiB | All succeeded                                                              |
| Graphviz, 50-node binary tree, 49 edges                |                 3 | 2.714 / 3.779 / 4.407 s |               193.4 MiB | All succeeded; PNG 2400 × 411                                              |
| Graphviz, 500-node binary tree, 499 edges              |                 3 | 3.472 / 3.482 / 4.353 s |               202.0 MiB | All succeeded; PNG **2400 × 57**                                           |
| ELK, 100 nodes/99 edges in 10 groups                   |                 3 | 3.255 / 3.963 / 4.908 s |               263.0 MiB | All succeeded; PNG 2400 × 841                                              |
| Analyze 5,000 TS files, one import per file, no render |                 3 | 3.093 / 3.893 / 5.138 s |               233.6 MiB | All 5,000 sources/edges; no truncation, parse errors or unresolved imports |

The imports fixture forms a large cycle and produced about 896 KB of saved IR while returning about 1,090 text characters. This is a concrete example of the file-handle approach keeping model-facing output compact. It is not representative of every TypeScript project or compiler-level resolution.

The 500-node binary-tree PNG is technically valid but essentially unreadable at fitted-screen scale. The source SVG can be zoomed; that does not make the bounded preview/full PNG a useful overview. This connected graph is outside the disconnected-component packing fix. Preserve a clear distinction between renderer completion, topology correctness and usability. [Observed PNG](2026-10-15-500-node-tree.png), [SVG](2026-10-15-500-node-tree.svg).

### Burst handling and recovery

Each row is one burst in a new server, using the same 500-node sparse tree, SVG+PNG, no preview. A catalog probe was issued alongside the render calls; then a small SVG render tested recovery. These bursts do not establish steady-state throughput or percentile latency.

| Simultaneous render requests | Completed | Structured rejections | Burst duration | Catalog probe | Recovery render |
| ---------------------------: | --------: | --------------------: | -------------: | ------------: | --------------: |
|                            1 |         1 |                     0 |        4.270 s |         97 ms |  Passed, 652 ms |
|                            2 |         2 |                     0 |        3.725 s |         94 ms |  Passed, 613 ms |
|                            4 |         4 |                     0 |        7.501 s |        189 ms |  Passed, 800 ms |
|                            8 |         6 |                     2 |       16.259 s |        864 ms |  Passed, 458 ms |

The two rejected calls in the eight-call burst returned `LIMIT_EXCEEDED` in approximately 815/865 ms, explaining that four renders were already waiting. The six accepted calls completed within the default deadline. This matches two active plus four queued slots. It supports the render admission/recovery design; it does **not** validate the separate parser/Git paths. No INTERNAL errors were recorded in this harness.

A 1,001-node Graphviz request was rejected in about 45 ms with the expected node/edge limit and a suggestion to reduce the graph. The benchmark's expected overload/cap errors are intentional outcomes, not counted as crashes.

### Context measurement

Fresh discovery returned 18 tools and 37,523 serialized definition characters. Dividing the aggregate by four and rounding gives 9,381 estimated tokens; summing individually rounded tool estimates gives the existing script's 9,382. Both should be described as approximately **9.4k full-surface tokens**. There are 173 top-level parameters. Actual tokenization and host loading differ; the [agent appendix](2026-10-15-agent-experience.md) explains those limitations and the much larger avoidable catalog response.

## Reproduction and outstanding evidence

After building an isolated snapshot, run from this repository:

```sh
node docs/reviews/2026-10-15-measure.mjs \
  /absolute/path/to/isolated-snapshot \
  /absolute/path/to/new-results.json
```

Use a new results file to preserve this run. The harness writes fixtures/artifacts only under the supplied snapshot's `work/review-measurements` plus the explicit results file. It does not change production source. Check available memory and competing workloads before treating any rerun as a baseline.

Still needed before release claims: an uninterrupted full gate at the actual release commit, a clean installation, OS-denial checks in a suitable environment, native platform/host tests, sustained mixed-load measurements, image/readability acceptance, coverage/mutation numbers, a valid live selection eval and a fair repeated model comparison. The review provides a concrete findings list and measured limits; it does not substitute historical green counts for those missing checks.
