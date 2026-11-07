# Task 1: output confinement survives an ancestor swap (audit F1)

## Problem and invariant

`outBase` checked that the output directory itself was not a symlink, but nothing bound its ancestors to what was authorized at start; `writeOutFile` compared two freshly resolved paths, which agree once an ancestor points outside. Invariant: every write, append, publish and read-back uses the output directory exactly as it resolved when the server started; if any ancestor changes afterwards the call fails with `PATH_DENIED` and nothing is written or read outside.

## Before (captured before the edit)

New tests `test/security/output-ancestor-swap.test.ts` (config `build/out`, sandbox created, `build` renamed and replaced by a symlink to an outside directory): 6 of 7 failed against the old code (`writeOutFile` flat and daily, `publishOut`, `readOutFile`, `appendRecord`, a not-yet-created output directory). The control test (no swap) passed. Audit reproducer: `audits/2026-11-07/security/`.

## Design decision

Resolve once, compare always. The `Sandbox` constructor stores `outCanon = realPrefix(outDir)` (symlinks in ancestors followed once, at start). A new private `outRoot()` is the only way to get the output directory: it keeps the old symlink refusal on the configured path, then requires `realPrefix(outCanon) === outCanon`, else `PATH_DENIED "output directory changed since the server started"`. `outBase`, `olderDays`, and the post-open folder check in `writeOutFile` use it (the last compares against `outCanon + day` instead of a fresh resolve). `readOutFile` calls it first so the error is `PATH_DENIED`, not a misleading "not found". Rejected: remembering device and inode (does not add protection here: replacing a directory by another real one at the same canonical path does not leave the folder), and refusing config loads with symlinked ancestors (legitimate setups such as macOS `/var` use them).

## After

All 7 tests pass; the outside directory is untouched in every case. `test/security`, `test/graph`, `test/fs` (198), `test/m13 m7a e2e explicit-use` (1,037) pass; typecheck and eslint clean.

## Verification and limits

Not closed: the time between the check and the `open()` (Node has no `openat`/directory descriptors). It is narrowed by the post-open check, which removes a file created in the wrong place, and the owner accepted it as the documented boundary: no hostile local process modifies parents of the output folder during a call. Config-time resolution (`src/config.ts`) is unchanged. Read roots have the same shape of race (`resolveReadPath` resolves, then opens with `O_NOFOLLOW` on the last component only); not changed here, listed for the next round.

## Design practice learned

A check that compares two values computed from the same mutable input proves nothing: compute the trusted value once, at the moment of authorization, and compare every later use against that stored value.

## Independent review (Opus, commits f13927b, 6de7ba7, 4fe24f1) and what changed

- **H1 (HIGH, fixed):** rollback after a failed write (`publishOut` catch, `writeOutFile` mismatch branch) called `unlinkSync(path)`, which resolves through the swapped ancestor and deleted same-named files in the outside directory. Now the file's device and inode are taken at creation and `unlinkIfSame` removes a path only if it is still that file; when the identity is unknown the removal happens only while `outRoot()` still passes. Regression tests: rollback and mismatch-branch cases in `test/security/output-ancestor-swap.test.ts` (red on the earlier code).
- **L6 (fixed):** `appendLine` now has the same post-open folder check and removes a file it created in the wrong place.
- Lesson added: a check that guards a write must also guard its undo; cleanup paths are writes.
