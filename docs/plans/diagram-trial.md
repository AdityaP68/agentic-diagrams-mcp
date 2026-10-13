# Plan: a trial that tests diagram creation, and folders that say what they hold (owner request, 2026-10-12)

The first trial (155 runs, `docs/trials/results.jsonl`) mostly asked questions about code: 16 of 26 tasks cannot use a diagram tool, the diagram tasks were scored by names appearing in a text file, the three conditions ran in a fixed order (so prompt caching made later conditions look cheaper), and nothing looked at the picture. This plan fixes the trial to measure the product, and separates the folders.

## Folders (done in this change)

- `diagram-out/` holds only what the server writes for users: one folder per day (`2026-10-12/`) with the diagrams, their source files, `index.jsonl` (diagrams) and `failures.jsonl` (failed calls).
- `work/` (gitignored, outside lint and format) holds everything made while developing: `work/trial/` (repositories, run folders, raw streams, artifacts), `work/evals/` (`results/`, `cwd/`), `work/previews/` (style, charts, kit, mock), `work/perf/`, `work/scratch/` (test copies, evidence regeneration, clean-clone), `work/coverage/`.
- `npm run gallery` (new) writes `diagram-out/index.html`: every day, newest first, with a thumbnail, tool, name, time and links to the SVG and the source of each diagram, and the number of failed calls per day. Offline, escaped, built from the records; the server and the agent are not involved.

## What the trial measures

Primary question: is a diagram made with diagram-mcp better, or cheaper, than the agent's own best effort, for the diagrams people need in the SDLC? Control questions: does installing it cost anything when it is not needed, and does it ever fail?

1. **Task groups** (`group` in `tasks.json`): `diagram` (24 tasks, the primary set), `analyzer` (6 questions where an analyzer should beat reading: cycles, impact, dependents, class and call structure), `control` (4 prompts that need no picture). The old fact tasks that no tool can help with are dropped from the default run (`--tasks default` runs the three groups; the old ids stay runnable).
2. **Range of diagrams.** Code-derived at three sizes (about 10, 25 and 70 files: axios `lib/core`, this project's `src/render`, axios `lib`), class and ER diagrams, a Kubernetes map, a CI pipeline, a folder tree. Described in words: flowchart, org chart, mind map, state machine, timeline, SWOT, architecture, sequence, Gantt, comparison matrix, chart, sankey. Data structure and algorithm trace. Two **edit** tasks (a diagram file in the workspace plus a change request: add a service, remove a step; the new diagram is scored).
3. **Score from the artifact, not from the answer.** `scripts/trial/artifacts.mjs` reads what the run left behind (our Graph IR `.json`, SVG titles, Mermaid text, DOT) into nodes and edges, matches them to the truth by entity name (basename without extension, as before), and scores edge precision and recall and node coverage. The `ANSWER:` line (what the agent claims) stays as a second, separate score; a gap between the two is itself a finding. Also: an image exists, number of files, first-try validity (`diagram errors`).
4. **Order and noise.** The order of conditions is shuffled per task with a fixed seed and recorded, so prompt caching no longer favours one condition; the report compares output tokens, turns and retries first (cache-independent) and cost second. Diagram tasks default to 3 repetitions, and the report shows the median and the range.
5. **Readability by people.** `npm run trial:sheet` builds `work/trial/rating/sheet.html`: for each diagram task the pictures of A and C side by side under random labels, a 1 to 5 score for four questions (labels readable, nothing overlaps, structure clear, usable as is) and a JSON export; the key to the labels is kept in a separate file until the ratings are imported (`npm run trial:ratings -- file.json`). Pictures made by A (Mermaid text) are shown as source unless `--mermaid-cdn` is given, which loads Mermaid from a CDN in your browser at viewing time (a dev aid, never in the product; the default is offline).
6. **Report** (`npm run trial:report`): diagram tasks, A against C, first; then analyzer questions; controls (over-triggering, fixed overhead); errors by class (server faults must be 0); ratings when imported. B (not told to use the tools) is a separate flag; tool selection is measured by `npm run evals`.

## Tests

Artifact parsing (IR, Mermaid flowchart, class, ER and sequence syntax, DOT, SVG titles; hostile text; large inputs bounded), edge scoring (exact, missing, extra, direction, duplicates), the seeded shuffle (deterministic, a permutation, differs between tasks), group selection, the sheet (labels random with a fixed seed, key separate, all text escaped), gallery (escaping, bounded, thumbnails relative, flat layout gives a clear message), task truths (`trial:selftest` computes every truth and scores a perfect and an empty answer).

## Steps

| Step | What                                                       | Est  |
| ---- | ---------------------------------------------------------- | ---- |
| 1    | Folder split (done), gallery with tests                    | 25k  |
| 2    | Artifact parser and edge scoring with tests                | 35k  |
| 3    | Shuffle, groups, repeats, report restructure               | 25k  |
| 4    | New fixtures and tasks (12 diagram, 2 edit) with truths    | 45k  |
| 5    | Rating sheet and import                                    | 25k  |
| 6    | Independent review, regression tests, gate, commit and tag | 55k  |
| Sum  |                                                            | 210k |

The owner runs the trial (it needs `claude -p` and the owner's plan quota). A full default run is about 24 diagram tasks x 2 conditions x 3 repetitions plus 10 other tasks x 2 conditions: roughly 170 runs, notionally $15 to $25 at the observed per-run cost.

## As built

22 diagram tasks (10 earlier ones plus 12 new: import graphs of 16 and 40 edges, a folder tree, JPA classes, a binary search tree, flowchart, org chart, state diagram, architecture, mind map, two edit tasks), 6 analyzer questions, 3 controls, 7 plain questions outside the default run. Artifact scoring in `scripts/trial/artifacts.mjs`, checked on the 155 existing runs: it reproduces the answer scores on the import graphs, and shows that the tool's class diagram has recall 0.95 at precision 0.34 because it draws every relation, not only inheritance. Seeded shuffle and groups in `scripts/trial/lib.mjs`, report in `scripts/trial/summary.mjs` and `report.mjs`, rating sheet in `scripts/trial/rating.mjs` and `sheet.mjs`, gallery in `scripts/gallery.ts`. Five tasks whose pictures are not graphs (`mtg-action-items`, `plan-release-gantt`, `demo-metrics-chart`, `doc-adr-matrix`, `dia-retro-mindmap`) are scored by entity coverage only. The default run is 31 tasks x 2 conditions x 3 repetitions, about 186 runs.

## Review of the trial work (independent, Opus)

HIGH: the server's own Mermaid class source read as junk edges; correct hand-written Mermaid scored zero (`A-->B`, ids starting with a digit, state aliases, `A -- text --> B`, `A & B`, `<-->`, keyword prefixes, front matter); the rating sheet was not blind (A always on the left, A as text against C as picture); old runs mixed into the new report. All fixed with regression tests (`test/trial/artifacts-review.test.ts`, `final-docs.test.ts`, `rating.test.ts`, `summary.test.ts`). MEDIUM: only the files of the last render call plus the agent's own files are scored, and each diagram is read from one form (Graph IR, else DOT, else Mermaid, else SVG); matching is one to one; coverage of SVG uses its words, not its coordinates; edit prompts say where to write the result; prompts forbid start and end markers where the truth has none; the Python inheritance truth no longer contains a class extending itself. LOW: gallery refuses hard links and says when it cut a day, linear scanning of hostile DOT and SVG, sorted file order, the reason a run was killed is recorded, the sheet has an identity and a second import of it is refused.

Known limits, stated in the report's readers' terms: (1) two nodes with the same label in a picture are one name to the scorer (it costs A 0.02 on `doc-self-render-graph`: two files called `index.ts`); (2) `dia-axios-folders` cannot be answered precisely with the tools today because `analyze_filesystem` has no folders-only option, so its tree includes files (a product gap the trial will show); (3) the rating sheet loads Mermaid from a pinned CDN version only with `--mermaid-cdn`, without an integrity hash; (4) without it, A's Mermaid is shown as source and the sheet is not fully blind for those tasks (the command says how many).

## Scope correction (owner, 2026-10-13)

The first run of the default set (about 190 runs, two conditions, three repetitions) exhausted the plan limit. The job of the plugin is to draw a diagram on demand; how the agent behaves without it is not a concern. The usual check is therefore `--tasks smoke` (12 tasks, condition C only, one run each); the comparison with condition A is optional. The runner stops the whole batch, recording nothing, when a run fails on the plan limit or the login. What the check tells: quality of the diagram against the truth, failed calls (retries), turns and output tokens, and, by looking, whether it looks good.

What it showed so far (63 plugin runs of the redesigned trial, 27 of which used the tools): 42 diagram-tool calls, 2 failed, both the same mistake (a comparison matrix written with `rows[].values` as numbers instead of `cells` as text), now read as intended (`src/diagrams/spec-aliases.ts`). Small and medium pictures (ER, sequence, matrix, chart, process graphs) look clean. A dense graph (flask inheritance: 52 nodes, 53 edges, 18 file clusters) is hard to read in both orthogonal and polyline routing, and tried variants (merged edges, polyline) did not help; without the file clusters it is shorter and clearer. The remedy is to reduce the graph (`transform_graph`: filter or collapse) or ungroup it, which the skill says for large graphs.
