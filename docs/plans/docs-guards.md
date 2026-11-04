# Plan: docs-site guards (phase 0.6)

Source: `docs/plans/docs-site-risks.md` sections 2 and 4. Budget about 250k (output plus helper reports, not "fresh"); stop and report at 1.4x. Tool surface stays frozen. No new dependencies, no network, deterministic output, bounded work (caps below). Tests come first from this file; the test-writer never reads `scripts/docs/`.

## Contract shared by every guard

- Scripts: `scripts/docs/<name>.ts`, run as `node scripts/docs/<name>.ts <args>` (type stripping) or through the npm script. Every script takes `--root <dir>` (default: cwd) so tests can run it on a temp tree. Paths in config and output are relative to the root, posix style.
- Exit codes: `0` pass, `1` rule violated (the output names it), `2` cannot decide or bad input (fails closed: missing file, bad JSON, unknown role, unreadable, over a cap, crash). Exceptions: `docs:budget` uses 0 / 10 / 20 (below). A crash is exit 2, never 0.
- Output: one line per violation on stdout, `R<n> <short reason>`, then a last line `docs:<name> FAIL (<count>)` or `docs:<name> ok`. Errors (exit 2) print `R<n> cannot run: <reason>` on stderr (the R-number is the rule the guard serves). Output never contains file contents or matched secrets, and never a timestamp or random value.
- Hostile input: paths with `..`, absolute paths, NUL, control characters, bidi or zero-width characters, symlinks, names starting with `-`, huge files, huge counts. All must fail closed (exit 1 or 2) or be rejected; none may write outside the root.
- Shared helpers: `scripts/docs/lib.ts` (glob matcher with `**`, `*`, `?`; path normalization; sha256; bounded reads). Reuse `scripts/ledger.ts` (`usageForSession`) and `scripts/trace/` (`readCalls`, types); no second transcript reader.

## Guards

### docs:preflight (R9, R10, R13, R16)

`node scripts/docs/preflight.ts [--root d] [--baseline docs/ledger/tool-surface.json] [--tools-file f.json] [--round-tag-glob 'docs-round-*'] [--max-load N] [--load N] [--check-cmd "<cmd>"] [--header-out f]`

Checks, all run and all reported (the check command runs last, only when the others passed):

1. R16: current branch is not `main` or `master`, and `git status --porcelain` is empty.
2. R9: tool surface. Tools come from `--tools-file` (a `tools/list` result: `{tools:[...]}`) or, by default, from the built server (`bin/diagram-mcp.mjs`, same client code as `scripts/tool-cost.mjs`); a missing build is exit 2. `sha256` = hash of the canonical JSON (sorted keys, array sorted by tool name) of `[{name, description, inputSchema, annotations}]`. `tokens` = sum over tools of `round(len(JSON.stringify({name, description, inputSchema, annotations}))/4)` (the `tools:cost` number). Baseline file `docs/ledger/tool-surface.json`: `{"version":1,"sha256":"...","tokens":N,"tools":N}`. Violation when the hash differs, or tokens differ from the baseline by more than 1%. Missing or malformed baseline: exit 2. `--write-baseline` writes the file (refuses if it exists unless `--force`) and prints hash, tokens, tools; it is the only writer.
3. R10: files changed since the latest tag matching `--round-tag-glob` (version-sorted; no tag: no check, printed as `no previous round`) are classed by `scripts/docs/scope.json` `tracks` (`mcp` globs, `workflow` globs). Both classes non-empty: violation.
4. R13: `--header-out` (default `docs/site/_trace/round-header.json`) receives `{node, platform, arch, cpus, load1, loadLimit}`; sorted keys, no time. `load1` is `os.loadavg()[0]` unless `--load N`. Violation when `load1` > `--max-load` (default `cpus * 0.75`). Output is the only place the machine is recorded.
5. R16 again: `--check-cmd` (default `npm run -s check`) must exit 0; failure is a violation. Tests pass trivial commands; never the real check.

### docs:budget and work checkpoints (R3)

`node scripts/docs/budget.ts --phase <id> --limit <tokens> (--transcript <jsonl> [--since iso] | --used <tokens>) [--reported <tokens>] [--progress k/n]`

- `used` = output tokens of the main transcript plus output tokens of its subagent transcripts (via `usageForSession`), plus `--reported` (helper reports). `--used` replaces the transcript for manual and test use. Exactly one of `--transcript` / `--used`; neither is exit 2. `--limit` must be a positive integer or exit 2.
- Prints `phase`, `used`, `limit`, `ratio` (two decimals), `remaining`, and, with `--progress k/n` (1 <= k <= n), `projected` = `round(used * n / k)`. Fresh tokens are never used.
- Exit `0` when ratio < 1.0, `10` when 1.0 <= ratio < 1.4 (prints `R3 warn: ...`), `20` when ratio >= 1.4 (prints `R3 stop: ...`). Kills: `docs/site/_work/kills.jsonl` lines `{"agent":"..."}`; any agent with two or more lines forces exit `20` (`R3 stop: agent killed twice`).
- `node scripts/docs/budget.ts work done <agent> <section>` writes `docs/site/_work/<agent>/<section>.done` (empty, idempotent); `work has <agent> <section>` exits 0 if done, `3` if not; `work list <agent>` prints sorted section names; `work kill <agent>` appends a kill line. `agent` and `section` match `^[a-z0-9][a-z0-9._-]{0,63}$`, else exit 2 (no traversal, no write outside `docs/site/_work`).

### docs:scope (R4, R11)

`node scripts/docs/scope.ts --agent <role> [--section <id>] --since <commit> [--calls calls.jsonl] [--config scripts/docs/scope.json]`

`scope.json`: `{"version":1,"never":[globs],"sectionRoot":"docs/site/sections/{section}/","roles":{"<role>":{"write":[globs, "{section}" allowed]}},"tracks":{"mcp":[globs],"workflow":[globs]}}`.

- Changed files = `git diff --name-only --no-renames -z <since>` plus untracked files (`git ls-files -o --exclude-standard -z`), both relative to the root. `--since` must be a commit-ish: not starting with `-`, it must resolve, else exit 2. Unknown role: exit 2. A role whose globs contain `{section}` needs a valid `--section` (`^[a-z0-9][a-z0-9-]{0,63}$`), else exit 2.
- Violations: R4 for a file matching `never` (checked first, wins over any `write` match), for a file not matching any `write` glob of the role, for a changed path that is a symlink, and for a path with control, bidi or zero-width characters. R11 for a file under `sectionRoot` of a section other than `--section`.
- `--calls`: every call by a role (calls.jsonl lines; `role` equals `--agent`) with tool `WebFetch`, `WebSearch`, or an MCP tool whose name matches `mcp__*__(fetch|search|browse|navigate|http)*` is R4; `Write`/`Edit` calls whose target is outside the role's write globs (after normalization, relative to the root) are R4. A calls line that is not valid JSON: exit 2.
- Caps: 20,000 changed files, 4,096-char paths, else exit 2.

### docs:leaks (R5)

`node scripts/docs/leaks.ts [paths...] [--root d] [--allowlist scripts/docs/leaks-allow.json] [--names a,b]`

- Default scan: all regular files under `docs/site/` except `docs/site/_trace/` (local only); named paths (files or directories) are scanned even under `_trace`. Missing default dir: pass with 0 files; missing named path: exit 2. Symlinks found while scanning, non-UTF-8 binary files over the text check, a file over 2 MB, more than 5,000 files, or a line over 100,000 chars: exit 2 (cannot verify).
- Detects, per line: private key headers (`-----BEGIN ... PRIVATE KEY-----`), AWS access keys (`AKIA` + 16), GitHub tokens (`ghp_`, `gho_`, `ghs_`, `github_pat_`), Anthropic and OpenAI style keys (`sk-ant-`, `sk-` + 20 or more), Slack tokens (`xox[abprs]-`), JWTs (three base64url parts starting `eyJ`), `Bearer <20+ chars>`, assignments `(api[_-]?key|secret|token|passw(or)?d|authorization)\s*[:=]\s*\S{8,}`, email addresses, absolute home paths (`/Users/<name>`, `/home/<name>`, `C:\Users\<name>`), the owner and machine names (from `--names`, `scripts/docs/scope.json`-independent `leaks-allow.json` key `names`, plus the OS user name and host name when 3 characters or longer; case-insensitive whole-word), runs of 32 or more characters from `[A-Za-z0-9+/=_-]` with Shannon entropy of 4.5 bits per character or more, and hidden characters (C0 other than tab and newline, DEL, bidi controls, zero-width, U+2028/9).
- Output: `R5 <path>:<line> <kind>` plus a redaction like `len=40 head=ABCD` (at most 4 characters of the match, none for private keys and hidden characters). Never the full match.
- Allowlist: `{"names":[...],"allow":[{"path":"...","kind":"...","sha256":"<hash of the matched text>"}]}`; a hit is ignored only when path, kind and hash all match. The allowlist holds hashes, not secrets.
- Wired into `npm run test:full` after `format:check`.

### trace --assert-isolation (R6)

`npm run trace -- --assert-isolation scripts/docs/isolation.json (--session <t> | --calls calls.jsonl) [--root d]`

`isolation.json`: `{"version":1,"roles":[{"role":"<exact role>" | "contains":"<substring, case-insensitive>", "tools":[tool-name globs], "read":[globs], "deny":[globs], "write":[globs], "bash":false, "readOutsideRoot":false}]}`; first matching rule wins; a call whose role matches no rule is a violation (R6, `unknown role`). Checked per call:

- Tool not matching `tools` globs: R6 (an empty `tools` allows nothing). Network tools (`WebFetch`, `WebSearch`, network-named MCP tools as in docs:scope) are R4.
- `Read`, `Grep`, `Glob`, `NotebookEdit` targets: normalize (`posix.normalize`, absolute paths under the root made relative; outside the root is a violation unless `readOutsideRoot`); the path must match a `read` glob and no `deny` glob; `deny` and `read` match case-insensitively, and the realpath is checked too when the file exists. A call with a null target (no path, so whole tree) is a violation unless `read` contains `**`. `Bash` is a violation unless `bash` is true. `Write`/`Edit` targets must match `write`.
- `--calls` lines are `calls.jsonl` records (`scripts/trace/types.ts`). Bad JSON line: exit 2. With `--session`, the normal trace outputs are written first, then the assertion runs on those calls.
- Output `R6 <role> <tool> <target> <reason>` per violation; exit 1 on any, 0 otherwise, 2 on bad rules or input.

### docs:lock (R7)

`node scripts/docs/lock.ts [--check] [--force] <file>`: writes `<file>.sha256` containing `<64 hex>  <basename>\n`. If a lock exists and the hash differs: `R7 locked bank changed`, exit 1, file untouched (unless `--force`). Same hash: idempotent. `--check` verifies and never writes (missing lock: R7, exit 1). Rejects symlinks, non-regular files and files over 10 MB (exit 2).

### docs:claims (R1, R7)

`node scripts/docs/claims.ts [--root d] [--json] <page.md>...`

A page's claim table is the markdown table whose header cells are exactly `Claim | Source | Identifier` (case-insensitive). Row: claim text, `path:line` or `path:start-end` (backticks allowed), identifier (backticks allowed). Per row: path relative, no `..`, regular file inside the root after `realpath` (symlink that leaves the root: fail), line within the file, and the identifier occurs on that line (or in the range), with word boundaries when it is made of word characters. A page with no claim table, an empty table, an empty identifier or any miss: R1, exit 1 (`R1 <page>:<row> <reason>`). `--json` prints `{"pages":[{"page","verified","total"}],"verified":N,"total":N}` (coverage counts only verified claims; sorted by page). Caps: 500 pages, 5,000 rows per page, 2 MB per cited file, else exit 2.

### docs:stale (R2)

`node scripts/docs/stale.ts [--root d] [--manifest docs/site/manifest.json]` and `node scripts/docs/stale.ts --record <page>...`

Manifest: `{"version":1,"pages":[{"page":"...","cited":[{"path":"...","sha256":"..."}]}]}` (sorted, no time). Check: a page is stale (R2, exit 1) when a cited file's hash differs or the file is missing; the page file itself missing is also stale. Missing or malformed manifest: exit 2. `--record` reads each page's claim table (as docs:claims), hashes the cited files and (re)writes the manifest entries for those pages, keeping the others; it refuses a page that has no valid claim table (exit 2).

### docs:gate (R10, R12, R15 and the red flags of all guards)

`node scripts/docs/gate.ts --phase <id> --input <gate-input.json> [--root d] [--out docs/site/_gate/<phase>.md] [--seed s]`

Input: `{"version":1,"phase":"...","metrics":[{"id":"M1","name":"...","value":0.97,"n":30,"op":">=","target":0.97,"previous":0.9,"noise":0.03}],"findings":[{"id":"F1","severity":"HIGH|MEDIUM|LOW","owner":"mcp|workflow","title":"...","status":"open|closed"}],"cost":{"estimate":250000,"used":200000},"banks":["docs/site/questions.json"],"manifest":"docs/site/manifest.json","isolationReport":"docs/site/_trace/isolation.txt","diagrams":["docs/site/img/a.png"],"overrides":[{"key":"R5:leaks","reason":"...","by":"owner"}]}`.

The gate itself runs the checks (in process, same code as the guards): leaks over `docs/site`, stale over the manifest (when given), claims over the manifest's pages, lock check over `banks`. `isolationReport` is a file whose last line must be `docs:isolation ok` (a missing file or a different last line is a flag).

- Refusals (exit 2, nothing written): a finding without `owner` mcp or workflow (R10); a metric that is a rate or has `value` with no `n` (R12: every metric needs integer `n >= 0`); invalid JSON; unknown version; a generated packet over 100 lines or 8,000 bytes (R15).
- Red flags, each with a key: `R1:claims` (any unverified claim), `R2:stale`, `R3:budget` (used >= 1.4 x estimate), `R5:leaks`, `R6:isolation`, `R7:bank` (unlocked or changed bank), `R10:finding:<id>` (open HIGH or MEDIUM finding), `R12:metric:<id>` (metric `n` = 0), `R15:missing:<path>` (listed diagram missing). Status is `PASS` with no flags, `PASS (overridden)` when every flag has an override with a non-empty reason (listed in the packet), else `FAIL`. Exit 0 for PASS, 1 for FAIL. A metric not meeting its target is shown, not a flag; a delta against `previous` smaller than `noise` is printed `no change`.
- Packet order: status and red flags, metrics (each with `n` and the noise floor), cost, findings split into `mcp` and `workflow` lists (HIGH and MEDIUM listed, others counted, at most 12 lines each), 10 claims and 5 diagrams chosen by sorting sha256(seed + item) (default seed: phase id), so the same input gives the same packet.

## Config files

| file                            | content                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------ |
| `scripts/docs/scope.json`       | roles to write globs, `never`, `sectionRoot`, `tracks` (docs:scope, preflight) |
| `scripts/docs/isolation.json`   | per-role read, deny, write, tools (trace)                                      |
| `scripts/docs/leaks-allow.json` | `names` and hashed allowlist (docs:leaks)                                      |
| `docs/ledger/tool-surface.json` | frozen tool-surface baseline (hash, tokens, tools); written once with owner OK |

## Roles used in the configs

`inventory writer`, `page writer` (writes only its `docs/site/sections/{section}/**` plus `docs/site/_work/page-writer/**`), `fact-checker` (only `docs/site/_reports/**`), `question writer` (reads `src/**`, `test/**`, `docs/knowledge/**`, never `docs/site/**`), `answerer` (reads `docs/site/**` only), `critic` (PNG and caption only), `orchestrator` (the main thread; owns manifest and index). Nobody writes `src/**`, `package-lock.json`, `fixtures/**/expected/**`, `docs/ledger/tasks.jsonl`.

## Order of work

1. Plan (this file), ledger `docs-guards` started. 2. One test-writer for all guards (`test/docs-guards/*.test.ts`, helpers in `test/helpers/docs-guards.ts`). 3. Implementation. 4. Independent reviewer on `docs:scope` and `docs:leaks`; each finding becomes a regression test. 5. Baseline hash shown to the owner; the file is committed only after the owner's OK. 6. `npm run check`, commit, tag `docs-guards`. 7. Dry round (no agents): preflight and gate, then each guard against a seeded fault, output shown.

## Decisions made while building (after the tests and the independent review)

- Agent and section names: `^[a-z0-9][A-Za-z0-9._-]{0,63}$` (no all-caps first letter; mixed case such as `toString` is valid).
- docs:leaks skips an image only when its magic bytes say PNG, JPEG, GIF or WEBP; a PDF is exit 2; text with an image name is scanned. The 4-character `head=` is printed only for matches of 16 or more characters and never for names. Hidden characters include C1 controls, soft hyphen, fillers, tag characters and variation selectors (not U+FE0F, emoji). Scan has a 60 s deadline and caps printed hits at 1,000.
- docs:scope review fixes: the guard config files (`scope.json`, `isolation.json`, `leaks-allow.json`, `tool-surface.json`) are never writable whatever the config says; git runs with a cleared environment and no fsmonitor, hooks or excludes file; `.git/info/exclude` is not honoured; skip-worktree or assume-unchanged entries are exit 2; ignored files newer than the `--since` commit are checked against `never`; `--since` may not be `HEAD` or `@`, and the root must be the repository top level; `--calls` matches roles by case-insensitive description, every `mcp__` tool except `mcp__diagram-mcp__*` counts as foreign (R4), `MultiEdit` and `NotebookEdit` get the target check, and a calls file with no line for the role is exit 2. Known limit: the ignored-file check uses file time, not a hash snapshot.
- Baseline file: `docs/ledger/tool-surface.json` (hash, tokens, tools), written with `docs:preflight --write-baseline`.
