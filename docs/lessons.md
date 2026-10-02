# Lessons (append-only; one line per mistake/correction)

- NODE_OPTIONS with a path containing spaces must quote it: `--require="/path with spaces/x.cjs"`.
- `fetch` guard must return a rejected promise, not throw synchronously, or `.catch` callers never see it.
- Transcript usage repeats per requestId while streaming; dedupe (last wins) before summing.
- Compare `import.meta.url` with `pathToFileURL(process.argv[1]).href`, never `file://${argv[1]}` (spaces get %20-encoded and main silently never runs).
- Hooks must fail closed (bad payload or thrown error means exit 2) and use CLAUDE_PROJECT_DIR as root, not the payload cwd.
- Subagent transcripts are all `isSidechain: true`; sum main plus sidechain when reading the session's subagents folder.
- The bash guard scans heredoc text too (even a stray angle bracket): write such text with Write/Edit, not shell heredocs.
- net.connect passes normalized array args to Socket.prototype.connect; handle `args[0][0]` or tsx (unix socket) breaks.
- Config found in the working directory is untrusted (a cloned repo can ship it): it may narrow access, never widen it; outDir is never a symlink.
- Sandbox: a missing path under an escaping symlink must be PATH_DENIED, not NOT_FOUND (existence oracle); secrets must be re-checked per directory entry.
- zod z.record silently drops an own `__proto__` key; reject reserved names on the raw input (preprocess). Use strictObject so typos fail loudly.
- Cycle checks on user-sized inputs must be linear (memoized walk), not O(n^2).
