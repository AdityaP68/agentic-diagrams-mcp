# M13 plan: a daily record of every diagram (owner request, 2026-10-07)

Owner request: one folder per day, every image written there, plus one metadata file listing the details of every diagram made that day, so diagrams can be linked to development work. The server does all of it; the agent's context must not grow (no new tool parameters, no new result fields).

## Design

- **Layout** (`outLayout`, config file key or `DIAGRAM_MCP_OUT_LAYOUT`): `daily` (new default) writes into `<outDir>/YYYY-MM-DD/` (machine's local date, decided once per tool call so one call's files share a folder across midnight); `flat` is the v1 layout without a record (kept for tests and for anyone who wants it). File names stay content-hash names, so file bytes and names are unchanged; only the folder differs.
- **Everything goes through `Sandbox`**: `writeOutFile`, `publishOut` and `resolveOutPath` pick the day folder; the folder is a plain directory the sandbox creates and re-checks (never a symlink); the day string is generated, never user text.
- **Reading back** (`graphFile` names, `readOutFile`): a plain name is looked up today first, then the newest day folders (at most 60), then the flat directory; `YYYY-MM-DD/name` is also accepted. Tool results keep returning the plain name plus the full path, so nothing the agent sees changes except the path containing the date.
- **The record**: `<outDir>/<day>/index.jsonl`, one JSON line per tool call that wrote files, appended by the server (O_APPEND, no symlinks, best effort: a failing record never fails the call). Each line (bounded to 4 KB): `v`, local time with offset, `tool`, `ok`, `ms`, `client` (name and version from the MCP handshake), `cwd`, `repo` (`branch` and `commit` read from the working directory's `.git` files without running git and validated strictly, absent outside a repository), `input` (the call's short scalar arguments, never graphs, specs or sources), `files` (name, kind, bytes, short sha256), `stats` (the call's own `stats` and counters such as kind, engine, unresolved, truncated, copied from its result, bounded). No file contents, no labels.
- **Context cost for the agent: none.** No tool definition changes, no new parameters, no new result fields; the index is never returned or read by a tool.
- **Capture point**: one wrapper around `registerTool` in `createContext` (sets the request context: tool name, signal, day, files written; builds the record after the handler returns). Tools are not edited.

## Out of scope (stated)

Retention or cleanup of old day folders; a Markdown report (a one-line script can render the JSONL later); recording calls that wrote no files (analyses with `render: none` and no saved graph); linking by an agent-supplied note (would add a parameter).

## Tasks

| ID     | Task                                                                                  | Est |
| ------ | ------------------------------------------------------------------------------------- | --- |
| M13-T1 | Plan, ledger, tests first (`test/m13/*.test.ts`)                                      | 20k |
| M13-T2 | Config `outLayout`; Sandbox day folder, lookup across days, index append              | 25k |
| M13-T3 | Request context (tool, day, files), `registerTool` wrapper, record builder, repo ref  | 20k |
| M13-T4 | Existing tests (flat default in the test environment), e2e under the daily layout     | 15k |
| M13-T5 | Gate, independent review (the sandbox is security-relevant), fixes, commit, tag `m13` | 70k |

Estimate about 150k including the review; stop and report at 1.4x.

## Review outcome (independent Opus review, 2026-10-08)

No HIGH findings. Fixed with regression tests (`test/m13/review.test.ts`): a day folder dated in the future could shadow or push out real days (only days before today are searched, newest 60, scan capped at 5,000 entries and done lazily after today's folder); a failed publication left its files in the call's record and a rewritten file was listed twice; the 4 KB bound is now in bytes and also trims files, free-text fields (client, cwd) are checked for control, line-separator and bidi characters, cuts are on code points; `gitdir` and `commondir` pointers must lead to a real `.git` directory; a regular file where a day folder should be gives a structured error on write and is skipped on read; the folder written into is re-verified after the open (symlink swap); the repository reference is cached by file times and the record is not built in the flat layout; tools without an input schema are wrapped correctly; an empty environment variable means unset; tests no longer depend on the time zone or on midnight.
Accepted and documented: two servers sharing one output directory; old day folders are never deleted.
