# Settings, environment variables and npm commands

**Who this is for:** someone who wants to set the program up for their own project, or a contributor looking for the right command to run.
**Last verified commit:** `abf08cd`

## The settings file

The program looks for a settings file named `diagram-mcp.config.json` in the folder it was started from. If the environment variable `DIAGRAM_MCP_CONFIG` names a file, that file is used instead and it must exist. The file must be JSON, smaller than 64 KB, and may only use known keys: an unknown key at the top level is rejected, but an unknown key inside `limits` is silently ignored and the default applies.

| Key         | What it does                                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------------------------- |
| `readRoots` | Folders the program may read (1 to 32 entries; the default is the current folder).                               |
| `outDir`    | Where pictures are saved (default `diagram-out`).                                                                |
| `outLayout` | `daily` (a new folder per date, the default) or `flat` (everything in one folder).                               |
| `style`     | Look of the drawings: `classic` (default) or `line`.                                                             |
| `limits`    | `maxNodes` (2,000), `maxEdges` (20,000), `maxFiles` (100,000), `maxFileBytes` (2,000,000), `timeoutMs` (30,000). |

A settings file that was merely found in the working folder can only narrow access: its `readRoots` and `outDir` must stay inside the folder that holds it. A file named through `DIAGRAM_MCP_CONFIG`, or an environment variable, is trusted.

## Environment variables

Environment variables beat the settings file. Seven are read (the seventh, `DIAGRAM_MCP_GIT`, names the git program and is read in `src/gitlog/exec.ts:33`):

- `DIAGRAM_MCP_CONFIG`: path of the settings file.
- `DIAGRAM_MCP_READ_ROOTS`: the list of readable folders, separated by the system's list separator (`:` on macOS and Linux, `;` on Windows).
- `DIAGRAM_MCP_OUT_DIR`: where pictures go.
- `DIAGRAM_MCP_TIMEOUT_MS`: time limit in milliseconds; digits only, held to the same bounds as `limits.timeoutMs`.
- `DIAGRAM_MCP_OUT_LAYOUT` and `DIAGRAM_MCP_STYLE`: the same as the `outLayout` and `style` keys.

## The npm commands

`package.json` defines 47 scripts (commands you run as `npm run <name>`). The ones most people need:

- `check`: the quick safety gate: type checks, style checks and the fast tests. `check:changed` runs only what the latest changes touch.
- `test:full`: the quick gate plus the build, the schema check, the formatting check and a check that the docs leak nothing.
- `build` compiles the program; `npm start` launches it.
- `snapshots:update`: the only allowed way to change saved reference outputs (golden files).
- `schema:export` and `schema:check`: write, or verify, the written description of the Graph IR format.
- `showcase`, `gallery`, `trace`: produce sample output.
- `tools:cost`: measures how large the tool definitions are.
- `evidence`, `clean-clone`, `net:capture`: produce proofs, including that the program does not use the network.
- `docs:*` (preflight, budget, scope, leaks, lock, claims, stale, gate): guards for this documentation site.
- `trial:*`: the harness that tests the program with real AI assistants.
- `plugin:pack` and `plugin:validate`: package and check the Claude Code plugin.

## Glossary

- **Config (settings) file:** a text file that holds choices for how the program behaves.
- **JSON:** a plain-text format for structured data, with names and values in braces.
- **Environment variable:** a named setting handed to a program by the system it runs in, not stored in a project file.
- **Working directory:** the folder a program was started from.
- **Read roots:** the folders the program is allowed to read.
- **Timeout:** the longest time the program will work before giving up.
- **Millisecond (ms):** one thousandth of a second.
- **npm script:** a named shortcut command defined in `package.json`.
- **Type check, lint:** automatic checks that find mistakes and style problems in code without running it.
- **Golden file:** a saved correct output that tests compare against; changing one is a deliberate act.
- **Graph IR:** the shared plain format, a list of items and links, used between readers and drawers.
- **Plugin:** an add-on package for Claude Code.

## For maintainers

| Claim                                                    | Source            | Identifier              |
| -------------------------------------------------------- | ----------------- | ----------------------- |
| Config files are capped at 64 KB                         | src/config.ts:8   | MAX_CONFIG_BYTES        |
| The default node limit is 2,000                          | src/config.ts:12  | maxNodes                |
| The default timeout is 30,000 ms                         | src/config.ts:16  | timeoutMs               |
| Unknown top-level config keys are rejected               | src/config.ts:26  | strictObject            |
| readRoots accepts 1 to 32 entries                        | src/config.ts:27  | readRoots               |
| outLayout is daily or flat                               | src/config.ts:29  | outLayout               |
| The default config file name                             | src/config.ts:81  | diagram-mcp.config.json |
| A named config file is read from DIAGRAM_MCP_CONFIG      | src/config.ts:80  | DIAGRAM_MCP_CONFIG      |
| Roots can come from the environment                      | src/config.ts:124 | DIAGRAM_MCP_READ_ROOTS  |
| The output directory can come from the environment       | src/config.ts:144 | DIAGRAM_MCP_OUT_DIR     |
| The timeout can come from the environment                | src/config.ts:172 | DIAGRAM_MCP_TIMEOUT_MS  |
| The style falls back to classic                          | src/config.ts:184 | DIAGRAM_MCP_STYLE       |
| The fast gate is typecheck, lint and unit tests          | package.json:16   | check                   |
| The full gate adds build, schema, format and leak checks | package.json:17   | test:full               |
| Goldens change only through one script                   | package.json:18   | snapshots:update        |
| The docs gate is a script                                | package.json:32   | docs:gate               |
| The server starts from the bin launcher                  | package.json:34   | start                   |
