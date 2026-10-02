# Lessons (append-only; one line per mistake/correction)

- NODE_OPTIONS with a path containing spaces must quote it: `--require="/path with spaces/x.cjs"`.
- `fetch` guard must return a rejected promise, not throw synchronously, or `.catch` callers never see it.
- Transcript usage repeats per requestId while streaming; dedupe (last wins) before summing.
- Compare `import.meta.url` with `pathToFileURL(process.argv[1]).href`, never `file://${argv[1]}` (spaces get %20-encoded and main silently never runs).
- Hooks must fail closed (bad payload or thrown error means exit 2) and use CLAUDE_PROJECT_DIR as root, not the payload cwd.
- Subagent transcripts are all `isSidechain: true`; sum main plus sidechain when reading the session's subagents folder.
- The bash guard scans heredoc text too (even a stray angle bracket): write such text with Write/Edit, not shell heredocs.
- net.connect passes normalized array args to Socket.prototype.connect; handle `args[0][0]` or tsx (unix socket) breaks.
