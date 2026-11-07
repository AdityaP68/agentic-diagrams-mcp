# Plan: mcp-hardening, round 1 (audit tasks 1, 1b, 2)

Source: `audits/2026-11-07/REVIEW.md` (F1, F2, F8) and `WORKFLOW.md`. Branch `mcp-hardening`, cut from `docs-pilot` (it holds the `src/` changes that `main` lacks). Ledger task `mcp-hardening-1`. No push (no remote). Tool schemas and descriptions must not change: `docs/ledger/tool-surface.json` hash `7bdf801a...c807` still has to match.

**Status: planned, no `src/` file touched yet.** Nothing is implemented before you OK this plan.

Per task, the audit workflow requires a learning document `audits/2026-11-07/changes/<task>.md` (problem, before evidence captured BEFORE the edit, design decision, after, verification and limits, lesson). Each task: test first (from the spec, red), fix, `npm run check:changed`, then an independent Opus review with only the problem and acceptance criteria (the repo rule: never optional for security). One writer for `src/sandbox.ts` and `src/config.ts`.

## Task 1: output confinement survives an ancestor swap (F1)

**Invariant.** Every output write, append, read-back and rollback happens inside the output directory that was authorized when the config was loaded. If any ancestor of that directory is replaced after that, the call fails closed with `PATH_DENIED`; nothing is written outside.

**Cause.** `src/sandbox.ts` checks the output directory for being a symlink (`outBase`, ~line 147) but never remembers what it was. `writeOutFile` compares two paths that are both resolved again at that moment (`realpathSync(dirname(target)) !== join(realpathSync(outDir), day)`, ~line 491), so after `build` becomes a symlink both sides point outside and agree.

**Design.**

1. At `Sandbox` construction, record the trusted identity of the output directory: its canonical path (`cfg.outDir` is already `realPrefix`-resolved at load) plus, once it exists, its device and inode. A directory that does not exist yet is created at first use and its identity recorded then, with `mkdirSync` of each missing component checked as a real directory.
2. `outBase`, `writeOutFile`, `appendLine`, `publishOut` (create and rollback) and the read-back path all call one helper `assertOutRoot()`: `lstat` that no component from the canonical path down is a symlink, and the directory's identity equals the recorded one. The post-open check compares against the RECORDED canonical path, not against a fresh resolve of the configured path.
3. Residual race: between the check and `open()` there is still a window (Node has no `openat`). It is narrowed by checking before and after the open and unlinking a file created in the wrong place, and it is documented as a limit; the supported boundary is "no hostile local process modifies the output ancestors during a call". The docs pages already carry this caveat.

**Tests first** (`test/harness/sandbox-ancestor-swap.test.ts`): (a) the audit reproducer: config `outDir: "build/out"`, rename `build`, symlink it to an outside directory, `writeOutFile` throws and the outside directory stays empty; (b) same for `appendLine`, `publishOut` and read-back (an outside JSON value must not appear in a `loadGraph` error); (c) swap in the middle of a write using the existing injected-interleaving hook if there is one, else an explicit seam; (d) unchanged behavior when nothing is swapped (existing sandbox tests stay green).

**Acceptance.** Reproducer passes (outside stays empty); the 151 focused tests of the audit pass; `docs:preflight` hash match.

## Task 1b: secret policy survives root narrowing (F8)

**Invariant.** A path that was a secret under the original authorization (`.ssh/`, `.git/config`, `.config/gh/...`) is still denied when a config narrows `readRoots` into or below it.

**Cause.** `isSecretPath(relative(root, abs))` is computed against the final configured root, so narrowing a root into `repo/.ssh` removes the `.ssh` segment from what is checked.

**Design.** Keep the check anchored at a fixed point: add `secretAnchor` to the sandbox config (the config file's directory for a config found in the working directory; the unmodified root list otherwise) and check `relative(secretAnchor, abs)` as well as the root-relative path (both, either one denies). The anchor is set where `src/config.ts` already computes `containment`. A root that is itself a secret directory is refused at load with a clear error rather than at first read.

**Tests first**: root narrowed to `.ssh`, `.gnupg`, `.config/gh`, and `.git` in a fixture repo: `.ssh/config`, `.git/config`, `.config/gh/hosts.yml` stay denied through `resolveReadPath`, `analyze_filesystem` (`skipped.secret` counts them) and `readFile`. Unnarrowed behavior unchanged (existing secret tests).

## Task 2: URL query secrets stay out of graph artifacts (F2)

**Policy (owner chose an allowlist, option B).** For any URL-like text that reaches an id, label or attribute: keep scheme, host and path; drop userinfo (already done), the fragment and `;params` always. Keep a query pair only when BOTH hold: the key, after percent-decoding and lowercasing, is on a fixed short allowlist (`ref`, `version`, `v`, `rev`, `tag`, `branch`, `depth`, `subdir`, `format`), AND the value is short (at most 64 characters) and made only of `[A-Za-z0-9._/-]` (so a pasted token, a base64 blob or an encoded value is dropped even under an allowed key). Every other pair is dropped, and the result ends with a fixed `?…` marker if anything was dropped. Path segments that look like long opaque tokens (24+ characters of `[A-Za-z0-9_-]` containing a digit and a letter, signed-URL style) are replaced by `…`; normal paths (`/v1/users/{id}`) are untouched. One place, `redactUrl` in `src/m7a/text.ts`; every id is built from the redacted text. Known tradeoff, accepted by the owner: a secret placed under an allowed key with a short plain value is kept, so the allowlist stays small, is changed only with a test, and the hostile-input test below includes every key on it.

**Scope check before editing.** `redactUrl` has 10 call sites (OpenAPI `$ref`, Terraform module sources, Helm repository, Compose image, k8s image, CI `uses`). Each already passes through `redactUrl`; the fix is therefore in the function plus one audit step: grep for URL-bearing fields that do not go through it (OpenAPI `servers`, `externalDocs`, Terraform `source` in other attributes, Compose `build.context`, git remote) and list them in the learning document; fix those found, record the rest.

**Tests first** (`test/m7a/units-goldens.test.ts` additions plus an artifact-level test): allowed keys kept (`?ref=v1.2`, `?version=2`), unknown keys dropped (`sig`, `key`, `auth`, `token`, `X-Amz-Signature`), encoded key names (`%74oken`), repeated keys, an allowed key with a long or encoded value dropped, case variants (`REF`); synthetic `?token=SECRET123`, `#access_token=...`, `?X-Amz-Signature=...`, and `;jsessionid=...` in an OpenAPI unresolved ref and a Terraform module source: run the real analyzer path to the published IR and assert that the secret strings appear in no id, label or attr. Existing expectations (`https://example.com/a@b` unchanged, userinfo removed) stay. Goldens: if a golden contains a query string it changes only through `npm run snapshots:update -- --reason "..."`.

## Order, cost, model

1 then 1b (same files, one writer), 2 in parallel (analyzers only, different files). Model: design and review on Opus; implementation and tests on Sonnet. Estimate: about 150k tokens in all (task 1: 60k, 1b: 30k, 2: 40k, reviews 20k). Report at 1.4x. After the three: `npm run check` once, commit per task with explicit paths (`Sandbox: ...`, `Privacy: ...`), tags `output-confinement`, `secret-anchor`, `url-redaction`.

## Not in this round

Audit tasks 3 to 12 (parse-pool cancellation, evals exit code, clean packaging, release checks, catalog metadata, export pruning, renaming, refactors). Each gets its own short plan after this round.

## Decisions taken

1. Residual check/open race: documented boundary, no hostile local process modifies the output folder's parents during a call (owner agreed).
2. URL queries: allowlist of harmless keys with value-shape check (owner chose option B).
