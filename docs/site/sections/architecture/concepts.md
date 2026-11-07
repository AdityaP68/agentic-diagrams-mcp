# Cross-cutting concepts

**Who this is for:** a developer or reviewer checking what the server can read, write and spend.
**Last verified at commit:** `abf08cd`

## Sandbox

The sandbox is the `Sandbox` class in `src/sandbox.ts`. It is deny-by-default: every path that a user, a tool call or an analyzed repository supplies goes through it. The server also reads its own shipped files directly (fonts: `src/render/font.ts`; WebAssembly: `src/render/jobs.ts:104`; syntax notes: `src/authoring/guides.ts:11`) and its config file (`src/config.ts`). The daily record also reads the working folder's `.git` files without the `Sandbox`, to note the branch and commit, and follows a `gitdir:` path written in one of them if it points to a folder under a `.git` segment that has a HEAD (`src/record.ts:320` to `src/record.ts:398`).

**Reads.** A path must be a non-empty string, short, without control characters, look-alike dot or slash characters, percent-encoded separators, backslashes or `..` segments. It must be inside a read root, both as written and after symlinks are resolved. Secret files (for example `.env`, `*.pem`, `id_rsa`, `.ssh/`) are not readable (also judged from the config file's directory, so a repository config that narrows a read root into `.ssh` does not lift the protection, tag `secret-anchor`; an explicit environment or `DIAGRAM_MCP_CONFIG` root is the owner's choice and is judged from the root only) and the listing methods used for output hide them. One method, `listKinds`, returns every name unfiltered; it is used only to check the git object store (`src/sandbox.ts:262`). Files are opened with `O_NOFOLLOW` (do not follow a symlink in the last path part) and the size cap is checked on the open file, not on the name.

**Writes.** A name must be a plain file name with a known extension (`.svg .png .pdf .dot .mmd .d2 .json .md`), no path. The target is refused if it is a symlink or has more than one hard link, and the folder is re-checked after opening so a swap of the file during the write is caught. The output folder is resolved once when the server starts; if a parent folder is swapped for a symlink afterwards, the call is refused (audit finding F1, fixed in tag `output-confinement`). The gap between the check and the open remains: the boundary is that no hostile local process changes those folders during a call.

**Config can only narrow.** A config file found in the working directory may come from an untrusted repository, so its roots must stay inside its own folder (`src/config.ts:72`).

## Determinism

The same input must give the same bytes. The code sorts listings by code unit (no locale) and takes the clock as a parameter so tests can fix it (`src/sandbox.ts:139`). Rendering has its own tests (golden files); this page only verified the sandbox and schema side.

## Bounds

Every loop and wait has a cap and a deadline.

- `withTimeout` rejects when work takes too long, but it cannot interrupt synchronous CPU work, so long loops also call a cooperative `deadline` check (`src/sandbox.ts:605`, `src/sandbox.ts:629`).
- Directory listing stops at a deadline and sets `timedOut` (`src/sandbox.ts:315`).
- Defaults: 2,000 nodes, 20,000 edges, 100,000 files, 2,000,000 bytes per file, 30,000 ms per call (`src/config.ts:12`, `src/config.ts:16`). `assertWithin` throws `LIMIT_EXCEEDED` with a hint to collapse or filter the graph (`src/sandbox.ts:596`).
- Worker count and queue are bounded (see `runtime.md`).
- The config file itself may not exceed 64 KiB (`src/config.ts:8`).

## Unresolved is first-class

When an analyzer cannot resolve something (a dynamic call, a missing import target), it does not drop it. The IR has an `unresolved` flag and a `reason` text on nodes and edges (`src/ir/schema.ts:56`, `src/ir/schema.ts:57`), and tool summaries count them. Example from this documentation run: `analyze_calls` on `src/tools` reported 531 unresolved call sites, 447 of them "dynamic-receiver".

## Network

See `context.md`. The guard script blocks non-loopback network use at the JavaScript level when loaded; it is defense in depth, not a proof (`scripts/no-network.cjs:6`).

## Claims

| Claim                                                  | Source                     | Identifier       |
| ------------------------------------------------------ | -------------------------- | ---------------- |
| Secret directories such as .ssh are denied             | `src/sandbox.ts:44`        | SECRET_DIRS      |
| Secret file names are matched by pattern               | `src/sandbox.ts:56`        | isSecretPath     |
| Parent-directory segments are refused                  | `src/sandbox.ts:222`       | parent-directory |
| Containment is re-checked after symlink resolution     | `src/sandbox.ts:208`       | symlink          |
| Files are opened without following symlinks            | `src/sandbox.ts:257`       | O_NOFOLLOW       |
| The output extension allow list is fixed               | `src/sandbox.ts:50`        | OUT_EXT          |
| A hard-linked output target is refused                 | `src/sandbox.ts:561`       | nlink            |
| withTimeout cannot interrupt synchronous work          | `src/sandbox.ts:696`       | synchronous      |
| The clock can be injected                              | `src/sandbox.ts:109`       | now              |
| Directory listing can report a timeout                 | `src/sandbox.ts:358`       | timedOut         |
| Default node limit is 2,000                            | `src/config.ts:12`         | maxNodes         |
| Default call timeout is 30,000 ms                      | `src/config.ts:16`         | timeoutMs        |
| A config in the working directory is untrusted         | `src/config.ts:77`         | Trust            |
| The IR marks unresolved items instead of dropping them | `src/ir/schema.ts:56`      | unresolved       |
| Each unresolved item carries a reason                  | `src/ir/schema.ts:57`      | reason           |
| The network guard is not a proof                       | `scripts/no-network.cjs:7` | proof            |
