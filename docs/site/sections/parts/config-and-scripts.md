# Config keys, environment variables and npm scripts

**Who this is for:** someone setting up the server for their own repo, or a contributor looking for the right npm script.
**Last verified commit:** `abf08cd`

## Config file

The server looks for `diagram-mcp.config.json` in the working directory. If `DIAGRAM_MCP_CONFIG` names a file, that file is used instead and must exist. The file must be JSON, under 64 KB, and may only use known keys (an unknown top-level key is rejected; an unknown key inside `limits` is silently ignored and the default applies, `src/config.ts:10`).

| Key         | Meaning                                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------------------- |
| `readRoots` | Directories analyzers may read (1 to 32 entries; default is the current folder).                                 |
| `outDir`    | Where renders are written (default `diagram-out`).                                                               |
| `outLayout` | `daily` (a folder per date, default) or `flat`.                                                                  |
| `style`     | `classic` (default) or `line`.                                                                                   |
| `limits`    | `maxNodes` (2,000), `maxEdges` (20,000), `maxFiles` (100,000), `maxFileBytes` (2,000,000), `timeoutMs` (30,000). |

Trust rule: a config file merely found in the working directory can only narrow access. Its `readRoots` and `outDir` must stay inside the folder that holds it. A file named with `DIAGRAM_MCP_CONFIG`, or an environment variable, is trusted.

## Environment variables

Environment values win over the file. Six are read: `DIAGRAM_MCP_CONFIG` (path of the config file), `DIAGRAM_MCP_READ_ROOTS` (list of roots, split on the platform list delimiter, `:` or `;`), `DIAGRAM_MCP_OUT_DIR`, `DIAGRAM_MCP_TIMEOUT_MS` (digits only, checked against the same bounds as `limits.timeoutMs`), `DIAGRAM_MCP_OUT_LAYOUT` and `DIAGRAM_MCP_STYLE`.

## npm scripts

`package.json` defines 47 scripts. The ones most people need:

- `npm run check`: typecheck, lint and unit tests. `npm run check:changed` does a changed-files version.
- `npm run test:full`: check, build, schema check, format check and the docs leak check.
- `npm run build` compiles with `tsconfig.build.json`; `npm start` runs `bin/diagram-mcp.mjs`.
- `npm run snapshots:update`: the only way to change golden files.
- `npm run schema:export` and `schema:check`: write or verify the Graph IR JSON Schema.
- `npm run showcase`, `gallery`, `trace`: produce sample output.
- `npm run tools:cost`: measure the size of the tool definitions.
- `npm run evidence`, `clean-clone`, `net:capture`: evidence and no-network proofs.
- `npm run docs:preflight`, `docs:budget`, `docs:scope`, `docs:leaks`, `docs:lock`, `docs:claims`, `docs:stale`, `docs:gate`: the docs-site guards.
- `npm run trial:*`: the agent trial harness (setup, probe, run, report, sheet, rescore, pictures).
- `plugin:pack` and `plugin:validate`: package and check the Claude Code plugin.

## Claims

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
