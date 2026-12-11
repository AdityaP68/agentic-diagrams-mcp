# Atomic output writes (contract)

Plan: `docs/plans/atomic-output-writes.md`. Scope: `Sandbox.writeOutFile` and `Sandbox.publishOut` (`src/sandbox.ts`). Every output file name and byte is unchanged; no tool input changes. All codes below are `DiagramError.code`; assert codes, not message texts. Tests run in both layouts (`outLayout: 'flat'` and `'daily'` with a fixed `now`) unless a rule says otherwise; "the folder" is the output directory (flat) or today's day folder (daily).

## 1. What a reader sees

1. At every instant, an output name that exists holds either the complete bytes of some finished write or nothing (it did not exist yet). A reader in another process never sees 0 bytes, a prefix, or a mix of two writes.
2. A successful write replaces the name with a new file: after `writeOutFile(name, B)` over an existing file, `lstat(name).ino` differs from before, and a file descriptor opened on the old file before the write still reads the complete old bytes.
3. After any call returns (success or error), the folder contains no entry whose name starts with `.` and ends with `.tmp` created by that call (checked with `readdirSync` of the folder).
4. The returned path, the file bytes, and the recorded file (name, bytes, sha256) are as today.
5. File mode of a written file is `0o644 & ~umask`, also when it replaced a file with another mode.

## 2. Temp files

1. A write first creates `.<name>.<pid>.<threadId>.<seq>.tmp` in the folder, where `pid` is `process.pid`, `threadId` is `worker_threads.threadId` of the writing thread, and `seq` is a counter per loaded `src/sandbox.ts` module instance, starting at 0 and incremented by 1 for every creation attempt (across all `Sandbox` instances of that module).
2. The temp is created exclusively and never through a symlink: when any entry (regular file, symlink, directory, FIFO) already has that name, the attempt counts and the next `seq` is tried; the planted entry is left untouched (a symlink's target keeps its bytes).
3. After 64 failed attempts in one write the call fails `PATH_DENIED`; nothing was written.
4. `readOutFile` of a temp name (with or without the day prefix) is `PATH_DENIED` (name rule).

## 3. Target checks (before any byte is written)

1. Name rules, symlinked output directory, symlinked or non-directory day folder, changed output directory: `PATH_DENIED`, as today.
2. Target is a symlink: `PATH_DENIED`; the symlink and its target unchanged.
3. Target is a directory (empty or not), a FIFO, or another non-regular file: `PATH_DENIED`; the entry still there unchanged; a FIFO is refused in under 2 s.
4. Target is a regular file with more than one hard link: `PATH_DENIED`; both links keep their bytes.
5. `publishOut` checks every target (rules 1-4) before creating any temp: with any refused target, no file in the set is created or changed and no temp exists afterwards.
6. A symlink or hard link planted at the target after the checks (for example from a `data` getter that runs during the call): either the call succeeds and the name is now a regular file with the new bytes, or it fails `PATH_DENIED`; in both cases the symlink's target and the other hard link keep their bytes.

## 4. Failures

1. Folder replaced (an ancestor of the output directory swapped for a symlink) at any point of the call, including just before the rename (use a `data` getter or swap between two files of a `publishOut`): `PATH_DENIED`; nothing is created, changed or deleted outside the output directory; an outside file with the same name keeps its bytes (existing `test/security/output-ancestor-swap.test.ts` cases must pass unchanged).
2. A `publishOut` whose data for a later file throws (getter) after earlier files were prepared: the error propagates (the thrown error itself, not wrapped); every target that existed before keeps its old bytes and inode; every target that did not exist does not exist; no temp is left; the request's recorded files are as before the call.
3. A directory created at a later target of a `publishOut` between the checks and the renames: `PATH_DENIED`; targets of the set that did not exist before do not exist; no temp is left.
4. Write errors other than refusals (for example disk full) propagate as today (not a `DiagramError`; the tool reports `INTERNAL`); the temp is removed and the target is unchanged.

## 5. Concurrency tests (must be red on commit b1e3b35, green after)

Child processes import `src/sandbox.ts` with `node --experimental-transform-types --no-warnings` (Node 24; plain `--experimental-strip-types` cannot load it); readers are plain JS (`node -e` or an `.mjs` in `test/helpers/`). Each test uses its own temp folder, timeouts of at least 20 s, and fails as inconclusive (not passes) when the reader logged fewer than 20 complete reads.

- C1 writer vs reader: payload A = 2,000,000 bytes of `0x41`, B = 3,000,000 bytes of `0x42`. Write A, start a reader process that for 1.7 s reads `race.png` in a loop and counts reads that are not exactly A or exactly B; the test process (or a writer child) calls `writeOutFile('race.png', A|B)` alternately for 1.5 s. Expect `bad === 0`. (On b1e3b35 the lead measured 18 bad of 62.)
- C2 identical calls: two writer processes, same output folder, each calling `publishOut([{ name: 'same.svg', data: S }, { name: 'same.png', data: P }])` (P about 2 MB) in a loop for 1.5 s, plus a reader of both names. Expect `bad === 0`, both writers exit 0, and the folder lists exactly `['same.png', 'same.svg']` at the end.
- C3 failed publish keeps the earlier file: `writeOutFile('a.svg', A)`; `publishOut([{ name: 'a.svg', data: B }, { name: 'b.png', get data() { throw new Error('boom') } }])` throws `boom`; `a.svg` is exactly A with the same inode; `b.png` absent; no temp.
- C4 old descriptor: open `a.png` (A, 2 MB) for reading, `writeOutFile('a.png', B)`, read the old descriptor from offset 0: exactly A; `lstat` inode changed; reading the name gives B.

## 6. Hostile filesystem tests

- H1 entries planted at temp names: after `vi.resetModules()` load a fresh `src/sandbox.ts` (counter 0); plant at `.x.svg.<pid>.<threadId>.<seq>.tmp` for seq 0-9 a symlink to an outside victim, a FIFO, a directory and regular files; `writeOutFile('x.svg', ...)` succeeds, every planted entry and the victim are unchanged. Plant seq 0-63 in another fresh module: `PATH_DENIED`, `x.svg` not created; the next call (seq 64) succeeds.
- H2 every rule of section 3 in both layouts, plus rule 3.6 via a `data` getter that plants the symlink or hard link.
- H3 no temp after every error case of sections 3-4 (rule 1.3), and the folder listing after a successful call equals the target names only.
- H4 determinism: the same inputs give the same returned paths and bytes as on b1e3b35 (goldens unchanged; no `snapshots:update`).

## Clarifications (lead, 2026-12-11, after the red tests)

1. After the rename only the folder is re-checked (`realpath` still the real one). If the name then holds another inode (a parallel identical writer renamed over it) and the folder is real, the call succeeds and returns the path as usual. C2 must not fail on that.
2. Rule 1.3 after an ancestor swap: the check covers the folder the output path resolves to when the call returns, plus the outside folder. A temp left in the original folder, which is no longer reachable by its path, is accepted.
3. `publishOut` prepares files in input order. File k's `data` is read when file k is prepared, after files 1..k-1 are prepared and before any rename. All renames come after the last file is prepared.
4. Rule 4.3 (directory planted at a later target before the renames): `PATH_DENIED`; the planted directory stays (empty); every other target that did not exist before is absent; no temp is left; a target that existed before holds either its complete old bytes or the complete new bytes (never partial).
5. A regular file at the target without the owner-write bit (`0o444`) is `PATH_DENIED` and keeps its bytes, mode and inode (checked from `lstat` mode, so also as root). Add this test.
6. Sockets and devices are not tested (no-network guard); FIFO and directory cover the non-regular rule.
7. On success under rule 3.6 the name is a regular file with `nlink === 1`: correct, keep it.
8. The request's recorded files are unchanged after any failed `publishOut`, including the write errors of rule 4.4: correct, keep it.
9. Implementation constraint: file bytes are written with `writeSync` from `node:fs` (named import, as today), so the disk-full simulation (patch plus `syncBuiltinESMExports`) reaches it. No streams, no `writeFileSync` on a path.
10. A worker thread that loads its own `src/sandbox.ts` has its own counter (starting at 0) and its own `threadId` (> 0): temp names differ from the main thread's. Correct, keep it.
11. Accepted (review L3): a rename-phase rollback can remove a file that a parallel identical call created and already returned; the name is then absent until the next write, never partial.
12. Accepted (review L5): temp names are predictable (pid, threadId, seq); a planted entry only costs attempts (`O_EXCL`, `O_NOFOLLOW`, at most 64, then `PATH_DENIED`), never a write through it.
13. Review M1/L4: a rename refused with `EPERM` or `EACCES` (an immutable target) and a target owned by another user (`lstat` uid differs from `process.getuid()`) are `PATH_DENIED`, as the old in-place open was.

Existing tests:

- a. `test/m12/contracts.test.ts:360-388` ("a write that fails AFTER creating its file (disk full)") is reworked, not kept. Two-phase `publishOut` no longer calls `writeOutFile` per file, and overriding a public method is an implementation detail. Edit: delete `class Full` and its config; on the plain `sandbox` (flat layout, `out`), use the disk-full helper from `test/helpers/atomic-output-writes.ts` to make `writeSync` throw an `ENOSPC` error only for the PNG's bytes (the 1-byte buffer); call the same three-file `publishOut`; keep `.toThrow(/ENOSPC/)` and `expect(readdirSync(out)).toEqual([])` (this also proves no temp is left); restore the patch in `finally`. Keep the test title.
- b. `test/m13/review.test.ts:211-229` stays unchanged: `outBase` stays `protected` and is still used to resolve the target folder; the check after the temp is opened throws `PATH_DENIED` with a message containing `changed during the write`; the temp created through the symlinked day folder is removed (`elsewhere` stays empty).
