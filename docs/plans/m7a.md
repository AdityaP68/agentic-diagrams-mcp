# M7a plan: schema, infra, BPMN, OpenAPI and git analyzers

Scope (brief section 6, M7, non-parser half): `analyze_schema`, `analyze_infra`, `analyze_bpmn`, `analyze_openapi`, `analyze_git`. The call and type analyzers (needing tree-sitter) are M7b and out of scope. Live DB introspection is out of scope.

Estimate (output tokens plus helper-subagent tokens): about 380k (the brief's whole-M7 estimate is 450-700k, this half is roughly 60%). STOP and report at 1.4x = 532k. Helper subagents (test-writers, reviewer) are added to the running total before any new spawn. Order of delivery if the budget tightens: schema, openapi, bpmn, infra, git last.

## Layout (seams: `docs/PARALLEL.md`)

- `src/tools/m7a.ts` registers the five tools; `src/catalog-status/m7a.ts` lists the catalog ids.
- Shared, worker-safe code in `src/m7a/`: `text.ts` (sanitizers), `ir.ts` (IR builder with caps, id namespacing, unresolved tally), `files.ts` (discovery through `walk()` + Sandbox reads, BOM/UTF-16 decode, binary and size handling), `safe-yaml.ts` (yaml options, error scrubbing), `pool.ts` + `worker.ts` + `jobs.ts` (killable worker, own copy of the render pool pattern), `run.ts` (common pipeline: discover, read, worker, validate, write `<stem>-<hash>.json`, optional `renderGraph`).
- Analyzer modules (pure, run in the worker): `src/schema/` (tokenizer, DDL parser, graph), `src/infra/` (compose, k8s, helm, terraform HCL parser, ci), `src/bpmn/`, `src/openapi/`. `src/gitlog/` runs on the main thread (subprocess, not a worker).
- Contracts: `docs/knowledge/spec/analyze_{schema,infra,bpmn,openapi,git}.md`; limits and quirks: `docs/knowledge/engine-notes/m7a.md`.
- Tests: `test/m7a/*` (own), black-box ground truth from the spec docs by a Sonnet test-writer (`test/m7a/gt-*.test.ts`), `test/e2e/analyze-*.e2e.test.ts`, goldens `test/golden/m7a.*`.

## Decisions (made on the owner's behalf)

1. **One pipeline, parsers in a worker.** Reading goes through the Sandbox on the main thread; text is posted to a throwaway worker (timeout, `terminate()`, memory ceiling) that parses and builds the IR. Cooperative deadline between files gives a reported partial result; a hard kill gives `TIMEOUT`.
2. **Edge direction convention (all analyzers):** `source` depends on / refers to `target` (FK child to parent, service to its dependency, job to the job it `needs`, consumer to provider). Edge `kind` names the relation. Render with `rankdir: "BT"` to read prerequisite-first.
3. **IDs** are `<scheme>:<scope>:<name>` with hostile characters escaped as `\u{hex}` (never raw), at most 200 chars (longer ones get `~<8 hex>`); groups use `group:` prefixed ids (nodes and groups share one id namespace). Names only, never values.
4. **Unresolved**: `reason` is exactly one code from a fixed per-tool list (documented in each spec), the entity is a real node/edge with `unresolved: true`; summary has `unresolved: { nodes, edges, byReason }`. Statements/constructs that produce no entity are counted in `unsupported: { <construct>: n }`; parse failures are counted in `parseErrors` (count plus at most 20 `{ file, line?, code }`, never source text: yaml/xml library messages quote the source, so only error codes and positions are reported).
5. **Secrets**: only names (service names, env var names, secret names). Values of any key, Secret `data`, `env` values, `.env` content, DEFAULT values, variable defaults and credentials in URLs (userinfo redacted) never reach labels, attrs, errors or summaries. Files matching the sandbox secret policy are skipped and counted.
6. **analyze_git mechanism: hardened `git` subprocess over a SHADOW gitdir** (details and threat model in the spec). The repo's `.git/config`, hooks, attributes, aliases and includes are never read by git: we create a private temp gitdir (clean `config`, our own validated `packed-refs`/`HEAD`/`shallow`, written from `.git` metadata read through the Sandbox) and point `GIT_OBJECT_DIRECTORY` at the repo's objects directory after checking it for symlinks/alternates. On top: absolute git path (never from the repo or relative PATH entries), cleared env, `-c` neutralizers, `--no-ext-diff --no-textconv`, fixed argv (no user text), byte and time caps, SIGKILL. The only scratch write outside `outDir` is that private `mkdtemp` directory (mode 0700, removed after); documented as the single exception to "writes only to outDir". Rejected alternative: a pure-JS pack reader (the Sandbox read cap of `maxFileBytes` makes real packfiles unreadable).
7. **Author privacy (git):** emails are never emitted anywhere (IR, summary, errors, renders). Author names appear only in the summary tables (`authors: "name"` default; `"hash"` gives stable pseudonyms; `"none"` omits). IR commit nodes carry only a pseudonymous `authorKey`. Rendered labels are `<7-hex> <subject>` (subjects can be switched off with `subjects: false`).
8. **XML**: DOCTYPE and entity declarations are refused outright (structured parse error `dtd-not-allowed`), nesting depth and element counts are pre-scanned and capped before fast-xml-parser sees the text, parser entity processing off. **YAML**: core schema, no custom tags, `maxAliasCount` bounded, nesting pre-check, merge keys on. Remote `$ref`s, chart repositories, remote modules, remote workflows and remote includes are never fetched (unresolved, with the credential-stripped location).
9. **Dialects (SQL)**: auto-detected per statement, one parser: PostgreSQL, MySQL/MariaDB, SQLite, SQL Server (T-SQL) constructs (list in the spec).
10. **Helm templates**: Go-template actions are neutralized (whole-line directives dropped, inline actions replaced by a stable token per distinct expression); both branches of `if/else` are kept; templates that still do not parse become `unresolved` nodes (`template-not-parsable`); `_helpers.tpl` files are counted, not analyzed.
11. Catalog ids claimed only when implemented and tested: `schema-dependency`, `openapi-endpoint-tree`, `helm-topology`, `k8s-topology`, `docker-compose`, `terraform-graph`, `ci-cd-dag`, `bpmn`, `swimlane`.

## Tasks

| ID      | Task                                                                                 | Est |
| ------- | ------------------------------------------------------------------------------------ | --- |
| M7a-T1  | Plan; benchmark parser bombs (yaml, fast-xml-parser, deep nesting) to set limits     | 15k |
| M7a-T2  | Shared: text, ir builder, files, safe-yaml, worker pool, run pipeline, tool glue     | 30k |
| M7a-T3  | Spec docs (5) and engine notes                                                       | 30k |
| M7a-T4  | analyze_schema: tokenizer, DDL parser, graph, dependency order                       | 30k |
| M7a-T5  | analyze_openapi                                                                      | 18k |
| M7a-T6  | analyze_bpmn                                                                         | 18k |
| M7a-T7  | analyze_infra: compose, k8s, helm, CI (GitHub, GitLab), Terraform HCL                | 55k |
| M7a-T8  | analyze_git: shadow gitdir, hardened spawn, parsing, IR, summary                     | 28k |
| M7a-T9  | Own tests: fixtures, hostile inputs, bombs, determinism, goldens, e2e + sandbox-exec | 50k |
| M7a-T10 | Test-writer subagents (black box from specs), triage                                 | 60k |
| M7a-T11 | Pre-review checklist, Opus reviewer, fixes with regression tests, `test:full`        | 46k |

## Assumptions and risks

- Limits are chosen after benchmarking adversarial inputs (T1), recorded in the engine notes.
- fast-xml-parser 5.11.2 option names are verified against the installed source, not memory.
- Real `git` is needed only by `analyze_git` and its tests (tests skip without it); the other analyzers have no external dependency.
- Rendering is delegated to `renderGraph` (render caps apply and are reported, the saved IR is never discarded when a render hits a cap).
