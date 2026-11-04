# Rules (distilled from docs/lessons.md; the archive is append-only and read on demand with grep)

## Untrusted input and output

- Analyzed files, names, labels and config in a cloned repo are hostile. Never copy `node.text` of a syntax node into an id, label or attr: rebuild names from identifier tokens (`dotted()` in `src/parse/symbols.ts`). Type texts are free text too. Values, defaults, literals and comments never appear in output.
- Anything that reaches XML/DOT/Mermaid/JSON/file names is escaped or rejected (C0, DEL, bidi, zero-width, U+2028/9); cut text on code point boundaries; render PNG in hostile tests (resvg is the XML check).
- Reading goes through `Sandbox`, writing through `writeOutFile` (O_NONBLOCK, no symlinks or hard links). Config found in the working directory can only narrow access. Validate everything before writing anything.
- Never index plain objects with file-derived strings (`Object.hasOwn` or `Map`); `z.record` drops `__proto__`, so pre-check `params` as `unknown`.
- Subprocesses (git): shadow dir, strict allowlist of the object store (never a blocklist), cleared env, positive-control test that runs the tool's own argv.

## Bounds and determinism

- Every loop, recursion, queue, regex, read and cache has a cap AND a deadline; benchmark adversarial input (cyclic, deep, wide, duplicate names, huge files) before choosing caps. One time budget per call, each stage gets a slice.
- Anything keyed per call site or per node is indexed or memoized once; no `find`/`includes`/spread over user-sized arrays inside loops (`push(...big)` overflows the stack).
- Caps must act in sorted order after all work is collected, never in worker completion order. Output bytes depend only on input: code-unit sorting (no locale), no time or randomness.
- Report every cut in `truncated` and every unresolvable item as `unresolved` with a fixed reason code; never drop silently. Create all nodes before emitting edges.
- Different entity kinds that can share a name (function, class) get different id prefixes plus a final uniqueness guard.

## Process

- Names say what a thing is, for readers who did not follow the build: no milestone codes (`m5`, `M11`) in new files, folders, tests, goldens, docs, tags or ids. Existing ones: `docs/plans/naming-cleanup.md`.

- Agent trials cost the owner's plan: free `npm run showcase` first, then only by batch (`--tasks changed`, `--budget 1`); state commands and cost; the owner runs them.
- Plan first (`docs/plans/`), tests first from the spec, one tool per black-box writer and at most one writer per milestone; independent Opus review of the highest-risk component is never optional. Add each review finding as a regression test.
- Run `test/harness/analyzer-invariants.test.ts` (no file text in output, valid IR, unique ids, determinism) for every new analyzer: extend its fixture instead of writing ad hoc leak tests.
- Budget: the estimate comes from the previous similar milestone's actual (output + helper reports), not a fresh guess; helpers (writers, reviewers) are budgeted up front (about 120-150k each) and added to the running total before spawning more; stop and report at 1.4x. Rate-limit kills double helper cost.
- Parallel milestones: `docs/PARALLEL.md`. Goldens change only through `snapshots-update` with a reason. Never edit the lockfile, `tasks.jsonl` or `expected/` by hand.

## Tooling quirks

- After each task run `npm run check:changed` (typecheck, lint, format, tests related to the changed files, against `main`); run the full `npm run check` once before a commit and tag, on a quiet machine (`uptime`). Shared-state tests (invariants, goldens, context budget, hooks) need the full run after edits to shared files. This replaces the "run after each task" line in CLAUDE.md.

- The repo path has spaces: quote it everywhere (`NODE_OPTIONS=--require="/abs path/x.cjs"`); compare `import.meta.url` with `pathToFileURL(realpathSync(argv[1]))`.
- Bash guard false positives: words like `update`/`install`, `>` followed by text, heredocs with code; use the Edit/Write tools inside the workspace (the guard also blocks writes outside it, scratchpad included). Run vitest through npm scripts.
- Write/format hooks rewrite unicode escapes in literals: build such strings with `String.fromCodePoint`. Test files that import other tests re-register suites: share fixtures from `test/helpers/`.
- Tests run in parallel files: do not assert on shared temp dirs without polling; timing tests need generous timeouts.
- Ledger `fresh` tokens include cache re-creation: judge budget by output tokens plus subagent reports.
