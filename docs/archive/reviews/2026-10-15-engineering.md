# Engineering, architecture, and security assessment

Review date: 2026-10-15. Observed HEAD: `983773851abde54c1afa095ceb0cc393ce095ade` (`State: where we left off ...`). The checkout also contained uncommitted wide-graph changes in renderers, type grouping, specifications, and tests. These are assessed separately below. This review did not edit implementation files, install dependencies, run the full suite, or publish anything. Two small, in-memory runtime experiments exercised the current parser queue without parsing files or spawning workers.

## Verdict

The project has a substantial, thoughtfully designed local diagram engine and unusually serious hostile-input testing for a small developer tool. The strongest engineering choices are a common validated graph representation, separation of extraction from rendering, offline execution, explicit uncertainty reporting, and extensive real-protocol tests. It is credible for a controlled single-user pilot on the platform actually exercised: macOS arm64, Node 24, one server per output directory.

It is not yet demonstrated as a dependable cross-platform or shared-service product. Resource controls are uneven between subsystems; cancellation exposes a confirmed parser-queue bug; synchronous directory scans can defeat the promised deadline; release metadata and independent validation remain unfinished. Test count alone does not resolve these issues.

This is a source review with targeted reproductions, not a penetration test, formal verification, coverage measurement, or fresh full-suite certification. There is no evidence from this review of remote code execution or a confirmed filesystem escape. The security concerns below are principally availability and contract reliability.

## Architecture and strengths

The principal path is MCP tool registration → input validation/request context → sandboxed discovery → parsing/extraction → Graph IR → graph query/transform → render workers → publication and a compact tool result. Specialized charts and algorithm traces additionally use their own bounded schemas and render jobs. The split is useful: extraction quality, graph operations, and visual presentation can improve independently.

- **A real contract between components.** `src/ir/schema.ts:84` defines the graph structure; `:98` checks uniqueness, valid references, cycles and group depth using maps and iterative passes. This is stronger than passing arbitrary strings between generators. Strict TypeScript and `noUncheckedIndexedAccess` add useful static protection.
- **Source code is analyzed without executing it.** Tree-sitter operates over bytes supplied by the main process (`src/parse/worker.ts:18`). Parser workers do not receive repository filesystem access through their job payload. SQL/HCL/XML/YAML processing has explicit parsers and hostile-input tests. Static uncertainty is recorded rather than pretending to have compiler-level knowledge.
- **The filesystem policy is substantial.** `src/sandbox.ts:180` rejects lexical traversal and hostile path characters, checks both lexical and resolved roots, and blocks known secret paths. `:227` opens files with no-follow and nonblocking flags and validates the descriptor type/size. Output writes reject symlink and hard-link targets at `:472`. This is an in-process policy layer, not an operating-system sandbox.
- **Offline behavior is implemented, not just advertised.** `bin/diagram-mcp.mjs` installs the network guard before dependencies; workers also install it. The guard, module-load tests, and retained macOS OS-level evidence complement each other. Socket sampling is correctly documented as corroboration rather than proof against every short-lived connection. No new network audit was performed in this review.
- **Good heavy-render isolation.** `src/worker-slots.ts` bounds render/analysis worker admissions and waiting requests. `src/render/pool.ts:56` waits for worker termination before releasing a slot; deadlines cover queue waiting and worker execution, and cancellation removes waiting work. This mechanism should be reused by parsing.
- **Output and agent ergonomics are designed together.** Saved IR/source enables later transformations; content-derived names make repeated runs manageable; small previews avoid emitting enormous SVG text. Error results are structured and graph truncation/unresolved items are visible. Daily records provide a useful starting point for diagnosing retries.
- **The tests cover more than happy paths.** `test/harness/analyzer-invariants.test.ts:115` exercises actual stdio tools with canaries, schema checks and deterministic IR comparisons. `test/fuzz/tools.fuzz.test.ts` combines known-valid seeds, schema-shaped noise, hostile filesystem entries and checks for unexpected INTERNAL failures. Dedicated tests cover FIFO behavior, graph algorithms, worker timeouts, and rendered hostile inputs. Global setup rebuilds the executable used by end-to-end tests, avoiding a common stale-build trap.

## Actionable findings

Priorities: P1 = fix before claiming broad production readiness; P2 = fix before a supported release or explicitly narrow the support contract; P3 = maintainability improvement. These ratings concern engineering impact, not CVSS scores.

### E1 — P2: cancelled parser waiters consume later wakeups; expired/aborted requests can acquire slots

**Status: confirmed runtime reproduction; committed behavior, unaffected by the wide-graph diff.**

Primary location: [src/parse/pool.ts:31](/Users/adityaprakash/Documents/Agentic%20Diagram%20Generation%20Plugin/src/parse/pool.ts:31), especially lines 31–43 and 46–52. `wake()` clears the timer and removes the abort listener but does not remove itself from `slotWaiters`. Only the timeout callback removes the waiter; abort invokes `wake()` directly. When capacity is released, `releaseSlots()` shifts these dead entries rather than waking real requests.

Reproduction: reserve all four slots with `ParsePool.open({workers:4,...})`; enqueue and abort four requests; enqueue a live request with a 350 ms deadline; close the holder. The live request remained pending 40 ms after all slots were free and was finally granted at approximately 353 ms. It was granted after its deadline because the time check exists only inside `while (slotsInUse >= MAX_SLOTS)`.

A second experiment passed an already-aborted signal and a deadline 100 ms in the past while capacity was free. `ParsePool.open()` returned a pool of size 1 with `deadlineHit === false`. This confirms that the fast path skips both checks.

Impact: cancelling a burst of agent calls can delay unrelated subsequent analyses until their parse budgets expire, causing avoidable latency and incomplete results. Existing tests cover `SlotPool` cancellation and `ParsePool` timeout separately, but miss this interaction.

Fix: remove a waiter on every exit path, check cancellation/deadline before any acquisition, and add a regression for aborted predecessors followed by a live waiter. Prefer one shared admission implementation. Estimate: **1–2 engineer-days**, including focused integration validation.

### E2 — P1 for shared/high-load claims, P2 for local pilot: resource admission and cancellation do not cover every heavy path

**Status: verified source facts; worst-case aggregate resource exhaustion is an inference, not a load-test result. Committed behavior.**

`src/worker-slots.ts:131` declares a server-wide pool of two active jobs and four queued jobs. Separately, `src/parse/pool.ts:15` allows four parse workers and keeps an unbounded `slotWaiters` array. Imports, calls and types all use this second subsystem (`src/imports/analyze.ts:99`, `src/symbols/load.ts:159`). Thus up to **six heavy worker threads** can coexist in steady state, before considering the main process and git subprocesses. This is not the same as six gigabytes of measured usage: each worker's 1,024 MB old-generation setting is a ceiling for that V8 heap, not a reservation or a process RSS limit.

Additional gaps:

- `ParsePool.close()` and worker replacement call `worker.terminate()` without awaiting it (`src/parse/pool.ts:186`, `:220`), then release slots at `:226`. Under rapid cancellation/retry or watchdog failures, replacement workers can overlap terminating workers.
- Parsing only consults the request's abort signal while waiting for slots. Running `ParsePool` jobs have no request-abort listener. The import/source-loading loops also do not check cancellation. Cancelling active parsing therefore need not stop it until the watchdog or analysis deadline.
- `src/gitlog/exec.ts:137` bounds one subprocess's output/time but has no admission semaphore or AbortSignal handler. Concurrent `analyze_git` requests can start concurrent git children outside both worker pools.
- Node worker `resourceLimits` limits V8 heap space; it should not be presented as an aggregate RSS/WASM/process guarantee. The runtime uses WASM and byte buffers extensively.

Impact: responsive sequential usage can coexist with poor behavior under bursts, retries or overlapping analyses. Do not advertise a fixed two-worker/1 GB process guarantee or multi-user capacity from the current implementation.

Fix: define one process-level admission policy, bounded pending queues, explicit parse/git cancellation, and awaited teardown. Then measure process-tree RSS and timeout recovery under mixed imports/render/git traffic. Estimate: **3–6 engineer-days**, overlapping E1. Shared-service support additionally needs deployment-level memory/process limits and isolation; this repository currently targets local stdio usage.

### E3 — P2: directory enumeration can block the main thread before limits take effect

**Status: verified control flow; no large/adversarial directory benchmark run in this review. Committed behavior.**

`src/sandbox.ts:302` calls `readdirSync(..., {withFileTypes:true})` before checking a deadline in the per-entry loop. The entire directory listing is allocated first; later sorting also runs synchronously. The `maxFiles` walker policy cannot bound the initial directory enumeration. `listKinds()` has the same eager pattern at `src/sandbox.ts:262`.

Git is a sharper case: `src/gitlog/analyze.ts:115` calls `readRepo()` synchronously before checking the remaining budget at `:133`. `src/gitlog/repo.ts:66` enumerates and validates the object store with no passed deadline. Its two-million-entry check happens after each directory is already loaded, and the nested commit-graphs loop at `:97` is not included in that counter.

Trigger: a very large loose-object store or a single directory with huge entry count, especially on a slow/network-mounted filesystem. Impact: the stdio event loop cannot respond to other requests or cancellation while enumeration is blocked, and the configured timeout is not a hard upper bound.

Fix: use bounded incremental directory enumeration and a deadline/cancellation policy for metadata scanning; move potentially blocking repository scans off the protocol thread. Document unavoidable filesystem syscall latency. Add a wide-directory test plus a responsiveness test. Estimate: **2–4 engineer-days**.

### E4 — P2: the uncommitted renderer changes do not invalidate render artifact fingerprints

**Status: source-verified integration issue in the observed working tree; not attributed to committed HEAD.**

`src/render/model.ts:156` now shortens shared group-label prefixes; `src/render/jobs.ts:74` can render a graph a second time with component packing; `src/render/elk.ts:117` can produce packed layouts and a different source-document shape. These intentionally change output bytes for the same graph and options.

However, `src/render/index.ts:17` still sets `RENDER_VERSION = 1`, despite the preceding comment requiring a bump when output changes. The name hash incorporates that version, dependencies, fonts, graph and options; it does not incorporate implementation source. A caller rendering the same existing grouped graph after this upgrade can therefore overwrite the same filename with different content. The type-analyzer grouping change often changes IR itself and thus its hash, but that does not fix the renderer case for identical supplied IR.

Fix: bump the renderer fingerprint as part of finishing this change; cover artifact naming across intentional renderer revisions. Recheck the custom packed ELK source representation against its advertised consumer expectations. Estimate: **0.5–1 engineer-day**, excluding visual validation of the overall feature.

The new fallback performs additional layout work: Graphviz renders twice when packing activates; ELK first lays out the full graph and then each disconnected component. Existing deadlines still limit workers, but new percentile and adversarial performance measurements are needed. No regression magnitude is claimed here.

## Reliability and maintainability risks

- **Tests are strong but assurance is incomplete.** The retained evidence explicitly says coverage and mutation scores are unmeasured and live selection/authoring evals are not complete. Coverage configuration excludes `src/index.ts` and worker entry files; critical worker behavior still needs integration tests. Fuzzing uses a reproducible seed and 60 cases per tool; useful smoke coverage, not exhaustive input exploration.
- **A green historical suite is not a release certificate.** `docs/evidence/exit-criteria.md` records one of three clean-clone runs failing at an older revision with lost failing-test names. The current full gate must be captured without truncation at the actual release commit. This reviewer did not run it.
- **Output publication is deliberately not crash-atomic.** `src/sandbox.ts:552` cleans up newly created files after failures, but rewrites existing ones in place. The threat model already accepts possible corruption during disk errors and cross-instance publication races. One server per output directory is the supported deployment. This is a known limitation, not a newly discovered exploit.
- **Global mutable render style constrains reuse.** `src/render/style.ts:7` and `src/tools/context.ts` keep style process-wide. Two independently configured servers embedded in one process can interfere. This is harmless under the current one-server-per-process launcher but should be changed before library/multi-tenant reuse.
- **Recording depends on private SDK internals.** `src/tools/recording.ts:89` accesses `_requestHandlers`. Pinning and the dedicated end-to-end test reduce immediate risk, but an SDK upgrade can silently stop recording schema rejections if the private table changes. Prefer a public interception interface when available, or fail an explicit compatibility check.
- **Naming and repeated pool plumbing increase maintenance cost.** Files such as `m4.ts`, `m7a`, and `m12` require project history to navigate. The duplicated parser/render/analysis queue implementations have already diverged in cancellation behavior. Consolidating lifecycle policy is more valuable than purely cosmetic renaming.
- **The metadata contract deserves attention.** Arbitrary graph attributes are validated as scalar records but have no key-count cap (`src/ir/schema.ts:32`). Saved graphs can be up to 64 MiB and are parsed/validated on the main thread (`src/graph/io.ts:47`). The installed MCP SDK does have a 10 MiB default stdio buffer cap, so the transport is not unbounded; the remaining concern is processing time and object amplification within accepted inputs, not an absent wire cap.

## Platform, dependencies, and release evidence

WASM layout/rasterization and pure TypeScript are good portability foundations. They are not equivalent to platform certification. macOS arm64 is the only retained fully exercised platform; Linux namespace and Windows validation remain outstanding.

Native Windows needs concrete work: `src/gitlog/exec.ts:40` searches for a file named `git`, not `git.exe`; its environment and `/dev/null` settings are POSIX-oriented. `test/fuzz/tools.fuzz.test.ts:107` unconditionally invokes `mkfifo`. Several tests rely on Unix paths and symlink facilities. An explicit `DIAGRAM_MCP_GIT` override can address binary discovery but does not establish the rest of the runtime/test contract. WSL should be treated as a Linux target, not native Windows coverage. Validate Node 24 and the actual production bundle on each supported architecture.

Release metadata is unfinished: `package.json` says `0.0.0` and `private: true`, whereas `src/server.ts:8` advertises `0.1.0`; no repository license or checked-in CI workflow was found. The bundled font has its license. The project also retains an SBOM and dependency-license report; ELK's selected EPL option and resvg's MPL license are documented owner choices. Before external distribution, select project licensing and verify the shipped package's notices/source-obligation handling with the appropriate owner; this review makes no legal-compliance determination.

Exact pins, lockfile integrity, disabled install scripts, and dependency vetting are strengths. The production tree still contains SDK HTTP/auth dependencies even though the stdio path does not load them. These affect bundle size and maintenance/advisory inventory, not proof of runtime networking. No fresh vulnerability/advisory scan was performed.

## Suggested engineering acceptance plan

1. **Stabilize the actual release candidate:** finish/review the current layout changes, invalidate their artifact version, retain visual before/after fixtures, and run/capture the full gate at one commit. Estimated **2–4 engineer-days** beyond completed implementation, depending on visual failures.
2. **Repair queue lifecycle and overload behavior:** E1/E2, then mixed-workload saturation, cancellation/retry recovery, and process-tree RSS checks. Estimated **3–6 engineer-days**, including the overlapping E1 work.
3. **Close main-thread availability gaps:** E3 plus bounds for graph metadata/validation and representative slow/wide filesystem cases. Estimated **3–5 engineer-days**.
4. **Make release evidence reproducible:** CI for supported macOS/Linux targets, coverage/mutation measurements, version consistency, packaged-install smoke tests, license/notice inventory and retained machine-readable reports. Estimated **3–6 engineer-days** after access to runners/tools and decisions is available.
5. **Treat native Windows as a separate support milestone:** fix path/git/test assumptions and run the packaged runtime on Windows. Preliminary estimate **4–8 engineer-days**; uncertainty is high until the first native test run.

These are planning ranges for one experienced engineer, not elapsed delivery promises. They overlap and must not be added mechanically to other reviewers' estimates. Reaching a stable, honestly scoped macOS/Linux beta is a smaller project than certifying a hostile, concurrent shared service. Prioritize lifecycle correctness and measurable user success before adding more diagram kinds.

## Reproduction appendix

Run these snippets from the repository root with the existing `tsx` dependency, using `node --import tsx --input-type=module -e '<snippet>'`. They only allocate queue objects and timers: no batches are submitted, so no workers or filesystem writes occur. They should be run in a fresh process, not alongside other code using the same module singleton. Exact millisecond values vary; ordering and failure to grant promptly are the relevant result.

### Aborted waiters delay the next live request

```js
import { ParsePool } from './src/parse/pool.ts';
import { withRequestSignal } from './src/request-context.ts';
const occupied = await ParsePool.open({ workers: 4, deadlineAt: Date.now() + 3000 });
for (let i = 0; i < 4; i++) {
  const c = new AbortController();
  const cancelled = withRequestSignal(c.signal, () =>
    ParsePool.open({ workers: 1, deadlineAt: Date.now() + 1000 }),
  ).catch((e) => e.code);
  c.abort();
  console.log('aborted waiter', i, await cancelled);
}
let status = 'pending';
const t = Date.now();
const live = ParsePool.open({ workers: 1, deadlineAt: Date.now() + 350 }).then(
  (p) => {
    status = 'granted';
    p.close();
    return 'granted';
  },
  (e) => {
    status = e.code;
    return e.code;
  },
);
occupied.close();
await new Promise((r) => setTimeout(r, 40));
console.log('after releasing all four slots', status);
console.log('final', await live, 'elapsedMs', Date.now() - t);
```

Observed output:

```text
aborted waiter 0 CANCELLED
aborted waiter 1 CANCELLED
aborted waiter 2 CANCELLED
aborted waiter 3 CANCELLED
after releasing all four slots pending
final granted elapsedMs 353
```

The four cancelled calls leave four stale queue callbacks at `src/parse/pool.ts:31–43`; releasing four slots consumes those callbacks at `:50–52`. The actual live waiter is left asleep until its own timer. It is then granted a slot without a post-wakeup deadline check at `:46–48`. No real parser speed, disk latency, or external dependency is involved.

### Free capacity skips an expired deadline and an already-aborted signal

```js
import { ParsePool } from './src/parse/pool.ts';
import { withRequestSignal } from './src/request-context.ts';
const c = new AbortController();
c.abort();
const p = await withRequestSignal(c.signal, () =>
  ParsePool.open({ workers: 1, deadlineAt: Date.now() - 100 }),
);
console.log(
  JSON.stringify({
    alreadyAborted: true,
    deadlineAlreadyExpired: true,
    grantedSlots: p.size,
    deadlineHitAtReturn: p.stats.deadlineHit,
  }),
);
p.close();
```

Observed output:

```json
{
  "alreadyAborted": true,
  "deadlineAlreadyExpired": true,
  "grantedSlots": 1,
  "deadlineHitAtReturn": false
}
```

The checks at `src/parse/pool.ts:23–28` are inside the saturated-pool loop, so an empty pool bypasses them.

### Renderer artifact-version example (source reasoning, not executed across revisions)

Use the same explicit Graph IR before and after the current renderer patch: two groups labelled `packages/service-a` and `packages/service-b`, each with nodes and an edge, with identical Graphviz engine/theme/rankdir options. The old renderer writes full group labels; the new `buildModel()` trims `packages/` and emits it once as a caption (`src/render/model.ts:156–181`). The graph input, dependencies and fonts stay identical, and `RENDER_VERSION` stays 1 (`src/render/index.ts:17`), so `contentHash()` at `:150–173` produces the same basename while output bytes change. This example uses caller-supplied IR and therefore does not depend on the changed type-analyzer grouping IDs. No old/new output comparison was performed in this review.
