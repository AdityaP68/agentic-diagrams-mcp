# Task 1b: secret policy survives root narrowing (audit F8)

## Problem and invariant

`isSecretPath(relative(root, abs))` judged paths below the narrowed read root, so a repository config with `readRoots: [".ssh"]` removed the `.ssh` segment from what was checked and `.ssh/config` became readable (the filesystem analyzer returned its name and size). Invariant: a path that is secret under the original authorization stays denied however the roots are narrowed.

## Before (captured before the edit)

New `test/security/secret-anchor.test.ts` against the old code: 5 of 7 failed. Narrowing to `.ssh`, `.gnupg`, `.config/gh`, `.git` made `config`, `pubring.kbx`, `hosts.yml` and `.git/config` pass `resolveReadPath` and `readFile`, and listing the narrowed `.ssh` returned the `config` entry unhidden.

## Design decision

`Config.secretAnchor` is set in `loadConfig` to the config file's directory when the config comes from the working directory (the untrusted case, the same `containment` value that already stops it widening access); explicit `DIAGRAM_MCP_CONFIG` and `DIAGRAM_MCP_READ_ROOTS` leave it unset because they are the owner's choice. A private `Sandbox.isSecret(root, abs)` denies when the path is secret relative to the root OR relative to the anchor; it replaces the three root-relative checks (two in `resolveReadPath`, one in `listDirDetailed`). A narrowed root that is itself a secret directory is therefore refused at first use with `PATH_DENIED` (the folder itself is secret), which is stricter than the plan's load-time error and simpler. Rejected: moving the check to absolute paths for every root (would refuse an owner who deliberately places a root under a folder named like a secret directory).

## After

7 of 7 tests pass. `test/security fs graph m13 e2e m7a m7b explicit-use harness` (1,503 tests) pass except the two context-budget tests, which fail because of another session's uncommitted `docs/rules.md` edit (they fail on that file at `HEAD` plus its change, not on this work). Typecheck and eslint clean.

## Verification and limits

Context-dependent patterns covered: `.ssh`, `.gnupg`, `.config/gh`, `.git/config`. Not covered: a repository whose config sits above the secret directory by a symlink (read roots are resolved first, then compared), and the name-only filter in `Sandbox.listDir` (names only; the detailed listing used by the analyzers is the path-aware one).

## Design practice learned

A deny rule that is evaluated relative to something the caller can change (the root) is a rule the caller can disable. Evaluate it against a fixed point that comes from the trust decision, and add a test for each way the caller can move the reference.

## Independent review and what changed

- **L3 (fixed):** `listDir` judged secrets by entry name; it now uses `isSecret(root, path)`.
- **L4 (fixed):** `SECRET_PATHS` now covers `.git/modules/<name>/config` and `.git/config.worktree` (submodule configs can hold remote URLs with tokens).
- **L5 (not changed, owner's call):** with an explicit `DIAGRAM_MCP_CONFIG` or `DIAGRAM_MCP_READ_ROOTS` there is no anchor, so a root set to `~/.config` makes `gh/hosts.yml` readable. Checking secret directory names against the absolute real path would close it but would also refuse a root that lives under a folder with such a name; decision recorded for the owner.
