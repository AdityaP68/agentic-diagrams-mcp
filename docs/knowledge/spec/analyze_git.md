# analyze_git

Commit and branch graph plus churn and ownership tables for a git repository inside the read roots. Common behavior: `analyze_common.md` (no `respectGitignore`; there is no file selection).

## Input

`{ path? ("."), maxCommits? (1..5000, default 500), top? (1..100, default 20), authors? ("name" | "hash" | "none", default "name"), subjects? (true), render?, theme?, rankdir?, preview?, name? }`. `path` must be a directory containing a plain `.git` directory (an ordinary clone) or be a bare repository directory (`HEAD`, `objects/`, `refs/`). Refused with `INVALID_INPUT`: `.git` as a file or symlink (worktrees, submodules), `commondir`, `reftable`, `objects/info/alternates`, symlinks or special files in `objects/`, `objects/pack/`, `objects/info/`, SHA-256 repositories. No repository: `INVALID_INPUT`. No trusted git binary: `NOT_IMPLEMENTED` with a hint.

## Mechanism and threat model

A repository can contain configuration that makes `git` execute programs (`core.fsmonitor`, `core.pager`, `diff.external`, textconv/filter drivers, `core.hooksPath` hooks, `core.sshCommand`, aliases, `include`/`includeIf`, `uploadpack.packObjectsHook`, `gpg.program`, ...). Running `git -C <repo> log` on an untrusted clone is therefore unsafe. This tool uses `git` as a subprocess but git NEVER reads the analyzed repository's config, hooks, attributes or aliases:

1. All metadata is read through the Sandbox by our own code: `HEAD`, `packed-refs`, loose refs under `refs/heads|tags|remotes`, `shallow`. (`.git/config` is a secret path in the sandbox and is never read.) Ref names are validated (letters, digits, `._/+@#=,-`, no `..`, no `.lock`, no leading dots); invalid or symbolic refs are skipped and counted (`skippedRefs`).
2. A private temporary directory (`mkdtemp`, mode 0700, removed afterwards, the only write outside the output directory) becomes the git directory (`GIT_DIR`): clean `config` (`[core] bare = true`), our `HEAD` and `packed-refs` built from the validated refs, optional `shallow`. Git borrows only the object store (`GIT_OBJECT_DIRECTORY` = the repository's real `objects` path, after the symlink and alternates checks above).
3. Hardened invocation: absolute git path (taken from trusted PATH entries that are absolute and outside the read roots and the working directory, or fixed system directories; `DIAGRAM_MCP_GIT` may name one); `spawn` without a shell; fixed argument lists with no user text (`--no-pager`, `-c core.fsmonitor=false -c core.hooksPath=/dev/null -c protocol.allow=never -c core.pager=cat -c core.sshCommand=false -c diff.external= -c credential.helper= ...`, `--no-ext-diff --no-textconv --no-renames`, `--` separator); cleared environment (`PATH=/usr/bin:/bin`, `HOME` and `XDG_CONFIG_HOME` = the private directory, `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_TERMINAL_PROMPT=0`, `GIT_PAGER=cat`, `GIT_OPTIONAL_LOCKS=0`, `GIT_NO_REPLACE_OBJECTS=1`, `GIT_ALLOW_PROTOCOL=`); working directory = the private directory (never the repository); output capped at 64 MiB and the call at the time budget (SIGKILL, partial results reported in `truncated`: `outputBytes`, `timeout`); stderr discarded (git messages can quote paths). No network access is possible or attempted.
4. Not covered: a concurrent writer changing `objects/` entries during the run, symlinked loose-object files inside the 2-hex fan-out directories (git would read the target as an object and fail to parse it).

Two git invocations run: `git log --all --topo-order --numstat -z --max-count=<n>` and `git for-each-ref` (ref types and peeled tag targets).

## IR

- Commit node: id `commit:<40 hex>`, `kind: "commit"`, label `<7 hex>` followed by ` <subject>` when `subjects` is true (subject: first line, whitespace collapsed, hidden characters escaped, at most 60 code points). Attrs: `shortHash`, `date` (author time, ISO-8601 UTC), `parents` (count), `merge: true` (more than one parent), `authorKey` (pseudonym `author-<8 hex>` derived from the lower-cased author email; the email is never output), `filesChanged`, `insertions`, `deletions` (numstat; merge commits have none), `refs` (comma list of branch/tag names pointing at it, at most 5), `shallow: true` for commits listed in `.git/shallow`.
- Ref node: id `ref:<full ref name>` (`ref:refs/heads/main`), `kind` `branch` | `tag` | `remote-branch`, label = name without the `refs/heads/`, `refs/tags/`, `refs/remotes/` prefix, attrs `ref` (full name), `annotated: true` for annotated tags. Annotated tags point to the commit they peel to. HEAD: node `ref:HEAD` (`kind: "head"`, label `HEAD`, attr `detached: true` when it is a commit hash) when HEAD resolves.
- Edges: `commit -> parent commit`, `kind: "parent"`; `ref -> commit`, `kind: "points-to"`; `HEAD -> branch ref` (or commit when detached), `kind: "points-to"`.
- Commits outside the window (`maxCommits`, or hidden parents) are placeholder nodes `unresolved:commit:<40 hex>` (`kind: "commit"`, label `<7 hex> (older)`), reason `beyond-limit`; refs whose target is not a commit: `non-commit-object`; refs whose object is missing: `missing-object` (edge unresolved too).
- No groups. Commit count is also bounded by `limits.maxNodes` minus the number of refs (`window.applied`).

## Summary fields

`commits`, `merges`, `branches`, `tags`, `remotes` (counts of refs), `head: { ref } | { detached }`, `shallow` (boolean), `window: { requested, applied, returned }`, `firstDate`, `lastDate` (ISO or null), `authors`, `paths`, `skippedRefs: { symbolicRefs, hostileRefs, unreadableRefs, tooManyRefs }`, `skippedSecretPaths` (changed paths that match the sandbox secret policy are neither listed nor named).

`authors`: with `"none"` only `{ total }`; otherwise `{ mode, total, top: [{ author, commits, insertions, deletions, filesChanged, firstDate, lastDate }] }`, at most `top` rows sorted by commits descending then name. Authors are grouped by lower-cased email; `author` is the most frequent name (`"name"`) or `author-<8 hex>` (`"hash"`, the same pseudonym as `authorKey`). Emails never appear in any output, error or rendered file.
`paths`: `{ total, top: [{ path, commits, insertions, deletions }] }` sorted by commits, then insertions plus deletions (descending), then path. Binary files count a commit and no lines. At most 50,000 distinct paths are tracked (`truncated` has `paths`).

`truncated` values: `maxCommits` (the window was filled: older history exists or may exist), `shallow`, `outputBytes`, `timeout`, `paths`, `maxNodes`, `maxEdges`. `parseErrors` code `GIT_BAD_RECORD` (a log record that did not parse).
