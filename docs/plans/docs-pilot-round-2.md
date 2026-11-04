# Plan: docs-pilot round 2 (workflow track only)

Parent: `docs/plans/docs-pilot.md` (sections 4, 6, 8). Source: gate packet `docs/site/_gate/docs-pilot.md` (round 1, FAIL). Branch `docs-pilot`, never `main`. Ledger task `docs-pilot-round-2`. MCP track is done (tags `docs-pilot-mcp-fixes`, `pie-other-bucket`); this round changes no `src/`, no tool schema or description (`docs/ledger/tool-surface.json` hash `7bdf801a...c807` must still match).

**Status: planned, nothing spawned.** No agent starts before the owner's OK on this plan.

Files this round does not touch (another session may have edits): `CLAUDE.md`, hooks, `.claude/settings*.json`. Commits use explicit paths.

## Steps (in the owner's order; each ends with `npm run check:changed` and a line in `docs/STATE.md`)

### 1. F1 (HIGH): five wrong security sentences. Orchestrator only, no agent, free.

Fact-checker found 5 wrong security-relevant sentences in the pages (plus 4 more `security: true` wrongs of the same kind). For each, open the code, fix the sentence, then fix its claim-table row; nothing is rewritten from memory.

| page                       | wrong sentence                                      | check against                                                         | fix direction                                                                                                                                       |
| -------------------------- | --------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `overview/index.md`        | the guard throws on any non-loopback address        | `scripts/no-network.cjs:1-10`                                         | JS-level APIs only; native addons and `process.binding` are not covered; the test is the proof                                                      |
| `architecture/context.md`  | writes go through one function (`writeOutFile`)     | `src/sandbox.ts` (`writeOutFile`, `publishOut`, `appendLine`)         | two paths: `writeOutFile` for files, `appendLine` for the two index logs; both inside the output folder, no symlinks                                |
| `architecture/concepts.md` | code touches the filesystem only via Sandbox        | `src/render/index.ts:3`, `src/authoring/guides.ts:3`, `src/config.ts` | "every path supplied by a user or found in a repo"; the server reads its own shipped files (fonts, WASM, syntax notes) and the config file directly |
| `architecture/concepts.md` | secret files are not even named in listings         | `src/sandbox.ts` `listDir`, `listDirDetailed`, `listKinds`            | the listing methods used for output hide them; `listKinds` does not (used for the git store check)                                                  |
| `parts/modules.md`         | Sandbox is the only way code touches the filesystem | same as above                                                         | same wording as `concepts.md`                                                                                                                       |

The same pass fixes the other wrong claims the fact-checker flagged (2,000-node default is not for `query_graph`/`transform_graph`, which use the hard IR caps; `limits` keys are not strict; `DIAGRAM_MCP_READ_ROOTS` splits on `path.delimiter`; ELK is plain JavaScript, not WASM), because they sit on the same pages. A regression test is not applicable (pages, not code); the check is re-running `docs:claims` and, in step 5, the fact-checker on the changed rows only.

### 2. F2 + C4: agent definitions that enforce the tool lists

`.claude/agents/docs-<role>.md` for each role in `docs-pilot.md` section 3 (frontmatter `name`, `description`, `model`, `tools`; body = the prompt file text, so one source). `tools` is an allowlist, so Bash is absent for writers and readers. Roles: `docs-inventory-writer`, `docs-page-writer`, `docs-structure-reader`, `docs-fact-checker`, `docs-question-writer`, `docs-answerer`, `docs-lay-reader`, `docs-critic`.

- Test first (`test/docs-guards/agents.test.ts`): every file under `.claude/agents/docs-*.md` has a `tools` list that is a subset of its role's tools in `scripts/docs/isolation.json`, never contains `Bash`, and the two files agree (one role table drives both).
- The trace isolation assertion stays; it is the evidence that the definition held.
- Note: the `description` of the Agent call is still the role name for the trace; the agent definition name is passed as `subagent_type`. Checked with one dry spawn-free read of how `trace` takes the role (no agent run).

### 3. F3 + F11: isolation gaps and leak false positives. Free.

63 hits split into three groups; each gets a test first (`test/docs-guards/isolation.test.ts`, extending the existing file):

- **Harness pseudo-tools** (`SubagentHandback`, `ToolSearch`, `mcp__ccd_turn__*`): a top-level `harness` list, allowed for every role and neutral to R4 (they touch neither network nor files). Test: a role still fails on `Bash`.
- **Missing tool/read entries**: `transform_graph` for the inventory writer; read of `scripts/no-network.cjs`, `plugin/.mcp.json`, `plugin/server.mjs`, `diagram-out/**` for page writers and the fact-checker (they are code the pages describe); the structure reader's repo-root `Glob`; the orchestrator's reads of `~/.claude/projects/**` and writes to `scripts/**`, `package.json`, `.claude/agents/**`. Added by file, not by wildcard widening; the 5 real out-of-list reads are decided one by one (allow if the page needs them, else the prompt tells the writer not to).
- **The 11 Bash hits** are not allowed: they stay as findings in the round-1 record; round 2 must show 0 through the agent definitions (step 2).
- **F11**: `scripts/docs/leaks-allow.json` allowlists the 5 graph file names by exact name (the names are generated by the server: `<kind>-<hash>.json`), not by pattern. Test first: the 5 names pass, a name one character off still fails, a graph file name with file content in it still fails.

Acceptance: `npm run trace -- --assert-isolation` on the round-1 trace goes from 63 hits to only the 11 Bash hits.

### 4. F4/F5: writer prompts carry the skill; parts pages for a non-technical reader

- `scripts/docs/prompts/page-writer.md` gains: the text of `plugin/skills/diagrams/SKILL.md` (6.9 KB) embedded verbatim, copied by a script (`scripts/docs/build-prompts.ts`) so the two cannot drift; a test checks the prompt contains the file's current hash.
- Rules added to the prompt: no milestone codes (`m7a` etc.) or internal ids in text, node names, labels or captions; a glossary section at the end of each page defining every term first used (sandbox, golden, WASM, stdio, loopback, worker pool, ...); the claim table moves to the end under the heading "For maintainers"; pictures are embedded as `![alt](../../img/<id>.png)` with the caption under it, so a reader sees them; for each diagram name the question it answers.
- A lint (`docs:claims` extension, test first): milestone codes `\bm\d+[a-z]?\b` (case-insensitive) in page text, captions and `diagrams.json` fail.
- `lay reader` prompt: also reads the glossary and the embedded images by caption; the 5-point scale and "list every term you did not understand" stay.

Agent runs for this step: see section "Agent runs" below (parts only, plus the architecture diagrams that the skill text changes).

### 5. F6 + F12: critic rubric and per-agent budgets

- `scripts/docs/prompts/critic.md` rubric becomes a checklist with fixed thresholds, one verdict per criterion, `pass` only if all pass: (a) kind fits the caption's question (name the kind and the question); (b) nodes at most 40 (count them); (c) rendered width at most 1600 px, or text height at least 10 px at page width 900 (the orchestrator measures width and puts it in the critic's input, so the critic does not guess); (d) no label cut and no overlap (list any); (e) caption names something visible in the picture; (f) no internal code (milestone code, hash) visible. The critic returns the six booleans plus one reason; the pass is computed by the gate, not by the critic.
- Agreement is measured with the same two-critic repeat; target disagreement 0 of 14 diagrams on criteria (b), (c), (f) (measurable) and at most 2 on (a), (d), (e).
- F12: per-agent budgets in `docs/plans/docs-pilot-round-2.md` below and in each prompt file, from round 1 actuals (question writer 1.5x, inventory 1.4x); no estimate is cut, the cap is set at 1.2x of the new estimate and the agent is told its cap.

## Agent runs (state before spawning; the owner runs nothing, the orchestrator spawns after OK)

Re-run only what the changes touch. Round 1 used 201k of the 1.0M limit.

| order     | role (agent definition)                    | scope                                                                                                                                         | model  | est. output tokens (cap 1.2x) |
| --------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------- |
| 1         | `docs-page-writer` parts                   | rewrite the 4 parts pages and their 4 diagrams (P1 to P4), plain-words rules, glossary, images embedded                                       | Sonnet | 60k (72k)                     |
| 2         | `docs-page-writer` architecture            | diagrams only: redo A1, A2, A3 (A4/A7 stay: owner decision 3), skill text applied; pages untouched except image embedding by the orchestrator | Sonnet | 35k (42k)                     |
| 3         | `docs-fact-checker` (changed rows)         | rows changed by steps 1, 4: about 60 claims                                                                                                   | Opus   | 40k (48k)                     |
| 4         | `docs-lay-reader`                          | overview and parts                                                                                                                            | Sonnet | 30k (36k)                     |
| 5         | `docs-critic`, `docs-critic` repeat        | all 14 diagrams (changed and unchanged, so the noise floor is comparable)                                                                     | Sonnet | 30k each (36k)                |
| -         | orchestrator (steps 1 to 5, grading, gate) |                                                                                                                                               | Opus   | 100k                          |
| **total** |                                            |                                                                                                                                               |        | **about 325k (390k cap)**     |

Cumulative with round 1: about 525k of the 1.0M limit. This is more than the 60k "round 2 reserve" in `docs-pilot.md` section 7, because the parts rewrite and the re-draw are real generation, not patching; the limit itself is not raised. Warn at 1.0M cumulative, stop at 1.4x of this table (455k for round 2) and report.

Not re-run: question writer (the bank stays locked), inventory writer, structure reader, `answerer` (M3 stays at its round-1 value, 0.567; the narrow-coverage cause in F4 needs wider pages and a wider bank, which is round 3 or phase 2 and an owner decision), overview writer (the overview text is fixed by hand in step 1; its images are embedded by the orchestrator).

Commands, in order (each agent preceded by the budget command; `<transcript>` is this session's jsonl):

```bash
uptime
npm run docs:preflight
npm run docs:budget -- --phase docs-pilot --limit 1000000 --transcript <transcript> --reported <sum of reports> --progress <k>/<n>
# spawn one agent (Agent tool, subagent_type = docs-<role>), then after it:
npm run trace -- --session <id>
npm run docs:scope -- --agent "<role>" --section <id> --since docs-round-1 --calls docs/site/_trace/calls.jsonl
npm run docs:leaks
```

After the round:

```bash
npm run trace -- --session <id> --assert-isolation scripts/docs/isolation.json > docs/site/_trace/isolation.txt
npm run docs:claims -- docs/site/sections/*/*.md
npm run docs:stale -- --record docs/site/sections/*/*.md
npm run docs:gate -- --phase docs-pilot --input docs/site/_gate/docs-pilot.input.json --require M1,M2,M3,M4,M5,M7,M8,M10,M11,M12,M13
npm run check
```

Then commit `Docs pilot: round 2 ...` with explicit paths and tag `docs-round-2`.

## Targets for the gate (expected, not promised)

M1 at least 0.97 and 0 wrong security claims (step 1 plus checker on changed rows); M4 at least 0.8; M5 with disagreement under the thresholds above; isolation: only the 11 historical Bash hits, 0 new; leaks: 0. M3 (0.567), M8/M11 and the three MCP-side red flags stay as they are and are named as such in the packet. A round-2 HIGH or MEDIUM finding that recurs is a stop (pilot plan section 8): no round 3 without the owner.

## Decisions for the owner

1. OK to spawn the five agent runs in the table (about 325k tokens, cap 390k)?
2. Redo A1, A2, A3 in the architecture section (adds 35k) or leave the architecture diagrams as they are for round 2?
3. M3 and the wider question bank (F4): defer to round 3 / phase 2 (proposed) or add a wider-coverage writer now (adds about 120k and unlocks the bank)?
4. Full-suite status: the request left the "green or failing names" field unfilled. I will run `npm run check` at the start of step 1's gate and report the real result.
