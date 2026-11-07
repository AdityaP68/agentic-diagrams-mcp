# Paused restrictions (development period)

Owner decision, 2026-11-07: while the context harness is being developed, the agent may edit freely and run commands
without the Claude Code sandbox. This file records exactly what was turned off, what still holds, and what to check before
turning it back on. Re-check it before any release, merge to `main`, or move into the company environment.

## What was turned off (in `.claude/settings.json`)

| Item             | Before                                                                                     | Now                                                                       | Effect                                                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Write guard hook | `PreToolUse` on `Write\|Edit\|MultiEdit\|NotebookEdit` ran `scripts/hooks/guard-write.mjs` | Removed                                                                   | Nothing blocks edits to `.claude/`, `scripts/hooks/`, `package-lock.json`, `fixtures/**/expected/**`, `docs/ledger/tasks.jsonl`, the context-budget test, or files outside the workspace |
| Edit deny rule   | `Edit(./test/harness/context-budget.test.ts)`                                              | Removed                                                                   | The context budget can be changed by the agent                                                                                                                                           |
| Bash sandbox     | `sandbox.enabled: true`, empty network allowlist, `strictAllowlist: true`                  | `sandbox.enabled: false` (network block kept in the file for re-enabling) | Shell commands can write anywhere the user can and reach any host                                                                                                                        |

The original file is saved as `.claude/settings.json.bak` (the state before both changes). Earlier the same day the
owner also removed the `WebFetch` and `WebSearch` deny rules; that one is permanent (Claude's own research may use the web).

## What still holds

- Deny rules: `Bash(curl*)`, `Bash(wget*)`, `Read(.env*)`, `Read(**/*.pem)`.
- Claude Code's built-in protection of its settings files (edits ask the owner first).
- The project rules in `CLAUDE.md` and `docs/rules.md`: no hand edits to the lockfile, goldens or `tasks.jsonl`; goldens
  change only through `npm run snapshots:update -- --reason "..."`; `.claude/` and the hooks are changed only on the
  owner's request. They are now followed by convention, not enforced.
- The diagram server's own zero-network proof does not depend on the Claude Code sandbox: the in-process guard
  (`scripts/no-network.cjs`), the OS-level run and the traffic capture stay the evidence.
- Other hooks (SessionStart, PostToolUse format and checks, Stop, SubagentStop) are unchanged.

## Risks while paused

- A prompt injection in an analysed repo or a web page could make a shell command write outside the workspace or call
  out; nothing would block it. Prefer working in the harness worktrees, and do not analyse untrusted repos in this mode.
- Protected files can change by accident; `git diff` before every commit is the only check.

## Before turning it back on

1. `git diff main -- package-lock.json fixtures docs/ledger/tasks.jsonl scripts/hooks .claude test/harness/context-budget.test.ts`
   shows only changes the owner asked for.
2. Decide which parts come back: write guard, context-budget deny, sandbox (and whether its network allowlist needs
   hosts for the harness, for example the model API for replays).
3. Restore: `mv .claude/settings.json.bak .claude/settings.json`, then re-apply anything added to settings since
   2026-11-07, then start a new session.
4. Run `npm run check` (hooks tests cover `guard-write.mjs` itself, not whether it is wired in settings).
5. Update the line in `docs/rules.md` and the entry in `docs/decisions.md`.
