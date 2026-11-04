# diagram-mcp

Fully local MCP server (stdio) + Claude Code plugin that generates diagrams, focused on code-derived ones
(folder trees, import/call graphs, class/ER, data structures, infra). Full spec (read on demand, 28 KB, do not import): docs/PROJECT_BRIEF.md.
`docs/STATE.md` is printed by the SessionStart hook: do not Read it again; update it at each step.

## Hard constraints

- Zero network at runtime (no fetch/http/net/dns/telemetry in runtime path or deps). Proven by test.
- No heavyweight binaries by default: Graphviz via WASM, ELK/dagre, resvg for PNG. Chromium path is v1.1, off by default.
- Pinned deps, committed lockfile, `npm ci --ignore-scripts`. New dep => run the `dep-vetting` skill, get owner OK.
- Analyzers are read-only; sandbox = allowlisted roots + one output dir, symlink/traversal checks, `.gitignore` respected, secrets skipped, no file contents in labels, timeouts and node caps.
- Deterministic output (byte-identical). TypeScript strict, Node LTS (`.nvmrc`). Python only for dev scripts.
- Analyzers never draw; renderers never parse code; the Graph IR (zod + JSON Schema) is the only contract.
- Tool results return path + stats + small PNG, never big inline SVG. Save source (.dot/.mmd/.json) beside renders.

## Commands

- `npm run check` fast gate (typecheck + lint + unit). Run after each task.
- `npm run test:full` check + format check (grows each milestone). `npm run typecheck|lint|test:unit`.
- `npm run snapshots:update -- --reason "..."` the ONLY way to change goldens.
- `npm run ledger -- start <task-id>` / `ledger:report` token ledger (see `token-ledger` skill).
- Network guard: `NODE_OPTIONS='--require="<abs>/scripts/no-network.cjs"'` (quote it: the repo path has spaces).

## Rules

- Plan before coding any task over ~50 lines. One milestone at a time; acceptance criteria in brief §6.
- Write the test first, from the spec (`docs/knowledge/spec.md`). Prefer the `test-writer` subagent for it.
- Never edit `package-lock.json`, `fixtures/**/expected/**`, `docs/ledger/tasks.jsonl` by hand (hooks block it).
- Delegate "where is X" exploration to `explorer`; milestone-end review goes to `reviewer`.
- After any user correction, append one line to `docs/lessons.md` in the same turn; if it is a rule that should always apply, also add it to `docs/rules.md` (keep that file under 45 lines).
- Budget: each task has an estimate in the ledger. Past 1.4x, stop and report why.
- Git: local only, no push. One commit per piece of work titled by what it is (`Charts: ...`) + a descriptive tag
  (`charts`), after criteria pass and `npm run check` is green. End commits with the Co-Authored-By trailer.
- Decisions (brief §10): config file `diagram-mcp.config.json` + `DIAGRAM_MCP_*` env overrides; Chromium path in v1.1;
  no Serena/code-review-graph adapters in v1 (own Tree-sitter); plugin installed from a local path.

- Parallel milestones (worktrees): follow `docs/PARALLEL.md` (file ownership seams, no shared-file edits, merge protocol).

## Pointers

@docs/rules.md @docs/knowledge/ir-schema.md @docs/knowledge/pitfalls.md

Read on demand (not loaded every session): `docs/lessons.md` (append-only archive, grep it), `docs/decisions.md` (why we chose X; add one line per non-obvious decision), `docs/knowledge/engine-notes.md` and `engine-notes/m*.md`, `docs/knowledge/spec/*.md`.
