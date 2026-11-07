# 0001 Hook events and transcript usage fields

**Context:** Brief §7.3/§8 told us to verify against Claude Code 2.1.236 rather than assume.
**Verified:**

- Transcript (`~/.claude/projects/<proj>/<session>.jsonl`): lines with `message.usage` carry `input_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`, `output_tokens`; lines also have `requestId`, `isSidechain`, `timestamp`. Streaming repeats a requestId, so `scripts/ledger.ts` dedupes (last wins).
- Hook payload (stdin JSON): `session_id`, `transcript_path`, `cwd`, `hook_event_name`, plus `tool_name`/`tool_input` (tool events), `stop_hook_active` (Stop). Exit 2 blocks PreToolUse and feeds stderr back on PostToolUse/Stop. Events used: SessionStart, PreToolUse, PostToolUse, Stop, SubagentStop, PreCompact. Smoke-tested live in M0 (see lessons if any differ).
- Subagent usage: read from `<session>/subagents/*.jsonl` when present and from `isSidechain` lines; SubagentStop payloads are also logged to `docs/ledger/.subagent-events.jsonl` (gitignored) for reconciliation.
  **Decisions:** Serena/code-review-graph are not installed here, so the "graph-before-search" PreToolUse hook is deferred (`.mcp.json` is empty until they are installed). Dev deps (typescript 6.0.3, vitest 5.0.3, eslint 10.11.0, typescript-eslint 8.71.0, prettier 3.9.9, tsx 4.23.15, @types/node 26.6.4, @eslint/js 10.0.1) are exact-pinned; install-script packages in the tree are `esbuild` and `fsevents` only (dev-only, scripts disabled by `.npmrc`; esbuild uses its prebuilt platform binary).

**Review follow-up (M0 reviewer pass):** guards fail closed, use the workspace root (not the payload cwd), resolve symlinks, normalize quoting and backslashes, and also check shell redirects and `tee`. Known limits: the bash guard scans whole command text, so it can false-positive on heredocs that merely mention blocked words (write such text with the Write tool); the in-process network guard cannot stop native addons or `process.binding`, so the OS-level sandbox (M10) is the hard proof; a task spanning several sessions keeps only the last session's tokens in the ledger (use a new task id per session or `ledger record --since`).
