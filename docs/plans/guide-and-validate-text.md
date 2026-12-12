# Plan: guide-and-validate-text (queue row 49, 25k)

Status: done 2026-12-12 (tag `guide-and-validate-text`); planned 2026-12-11 (lead). Contract: `docs/knowledge/spec/guide-and-validate-text.md`. Source:
`work/excalidraw-trial/COMPARISON-3.md` (ranked item 1, friction list) and the helper runs in
`work/excalidraw-trial/retest3/` (04, 08, 14). Branch `guide-and-validate-text` from tag `authored-retest-3` (555758d).

Goal: an agent learns before rendering what the third retest's helpers learned only from a render: that message flows
do not order process columns, which flows become link circles in a wrapped process, which side-panel texts and pairs
titles will be cut, and where the dress format for an ER picture lives. Text and validate-result changes only: no tool
definition changes (`npm run tools:cost` stays 9,003), no picture changes (no golden moves), no always-loaded doc grows.

## Verified facts (2026-12-11, read by the lead)

- Column order: `src/diagrams/process-lower.ts:19-31` `rankChildren` skips every flow whose kind is not `sequence`
  (`:24`), so `message` and `rework` flows never rank; `placeProcess` (`:61-91`) puts a node in
  `max(column of ranked predecessors) + 1`, column 0 without any, then the next free column in its lane.
- Guide today: `docs/knowledge/syntax/process.md:51` says a message "counts only for whether a node lies on a path",
  not that it leaves column order alone. There is no ordering key in the process kind (`after` at `:49` is only the
  timer's label text, `src/diagrams/process.ts:67,85`).
- Validate for process: `src/authoring/validate.ts:99-112` returns `stats` = `processStats` plus `bands` from
  `chooseBands` when `layout` is set; comment `:104` "no drawing, so no link count". The guide already says render
  `stats` gain `bands` and `links` (`process.md` Layout section).
- Links are pure: `lowerProcess` (`process-lower.ts:222-238`, `lowerBanded` to `:423`) is pure and worker-safe (`:1-3`),
  returns `wrap.links` and `wrap.linkFlow` (`:161-170`, `:422`); at most `MAX_LINKS` 30 (`:186`). Its cost is already
  bounded by png-scale C14 (worst case under 250 ms average).
- Crossings are not pure-cheap: `stats.crossings` comes from `layoutParts` in `src/render/canvas/layout.ts:1091`
  (`countCrossings(routes)`), after font measuring, gutter routing and track ordering, run in the canvas worker under
  the call's time budget (`src/render/custom/canvas.ts:38`, `src/tools/process-render.ts:37-54`). Running it in validate
  would be the render minus paint, on the main thread, outside the worker timeout. Decision D2: no crossing count.
- Existing contract to amend: `docs/knowledge/spec/png-scale.md:89` (rule 3) and `:118` (C11) say validate gains
  `bands` only, no `links`; `test/png-scale/wrap-bands.test.ts:106-117` asserts the exact stats keys
  `[...STATS, 'bands']`. Both change with this item (rule 2 of the new spec).
- Panel cuts: `src/render/draw/panels.ts` `Ink.wrap` (`:116-134`) counts a cut when `layoutLabel` truncates; keyvalue
  key column `KEY_COL` 160 px (`:30`), one line, minus 12 px on a colour chip (`:206-221`); panel title one line, bold,
  at the inner panel width, panel width clamped 200..420 (`:28-29`, `:161-172`); values 2 lines, notes 3, checklist and
  legend 2, table cells 2 (`:221`, `:333`, `:393`, table `:274`). A panel's width depends only on its own texts
  (`clampW`), so every panel cut is decidable from the spec alone. `layOne` (`:400-413`) lays one panel.
- Render reports panel cuts only as a count: process adds `panelCuts` to `truncatedLabels` (`process-render.ts:68-82`),
  the m6 kinds through `drawDiagram` (`src/diagrams/index.ts:177-187`); the warning text is one generic count
  (`src/tools/m6.ts:121-125`). No path tells the agent which text was cut.
- Pairs title: `src/diagrams/matrix-layout.ts:195-220` `panelMeasures(spec)` wraps `pairs.title` (bold, `FONT`, 3
  lines) at `max(extent x columnW, min(220, title width))` from the spec alone; `Wrapped.truncated`
  (`src/diagrams/common.ts:237-245`) says if it is cut.
- Page title and takeaway are not decidable without the host layout: matrix wraps them at `pageW` from the grid
  (`matrix-layout.ts:268-276`), canvas/process at the grid width, at least 320 px (`layout.ts:456-460`). Decision D4.
- Validate check channels: process/sequence/matrix return `checks` (a `Summary` of fixed-code findings, 100 items);
  findings hold only code, severity, fixed hint and index paths (`src/checks/engine.ts:2-12`). `matrixChecks`
  (`src/diagrams/matrix-checks.ts:164`) and `sequenceChecks` (`src/diagrams/sequence-checks.ts:260`) exist beside the
  summaries, `processChecks` at `process-checks.ts:237`.
- Catalog routing: `src/catalog-tools.ts:130-140` `er-diagram` has `guide: 'analyzers'` and inline
  `{ render_graph, type: component-diagram }`; `test/agent-friction/catalog-inline.test.ts:20,35` pins that guide.
  The dress format is a paragraph inside `## Member rows` of `docs/knowledge/syntax/graph-ir.md:88`, under no heading
  of its own. `docs/knowledge/syntax/analyzers.md` never mentions `draw` or `dress`. The 08 helper found it only by
  asking for `component-diagram` (`retest3/08/cat3.json`).
- `exampleOf` (`src/authoring/guides.ts:53-65`) takes the first fenced json block of a guide as `example` for every
  type of that guide: no json fence may be added to `analyzers.md` (`test/m9/authoring.test.ts:87` expects none for
  `er-diagram`, `class-diagram`, `git-graph`).

Not verified: the helpers' "about 22 characters" key cut and "title caps found only at render" come from helper reports
that were not saved (`retest3/04` and `14` hold requests, not results). 22 is consistent with 160 px at 13 px DejaVu
Sans (about 7.2 px a character); the spec tests with measured-safe strings, never character counts.

## Decisions

- D1 (a) Guide text only: `process.md` states that only `sequence` flows set column order, with the fix (add a
  sequence flow; there is no other ordering key). Exact sentence in the spec, rule 1.
- D2 (b) `stats.links` and `stats.linkFlows` (flow indexes in link-number order) from `lowerProcess`, only with
  `layout`; no crossings (reason above). The guide says crossings come from `render_diagram` only.
- D3 (c) One new validate-only check code `text-cut` (warn, fixed hint) for every side-panel text the panel painter
  would cut, and for `pairs.title` of a matrix. Computed by the renderer's own functions (a dry run of the panel layout
  with a cut recorder; `panelMeasures`), so the limits are the renderer's by construction. Render `checks` do not change.
- D4 Page `title` and `takeaway` cuts are not reported by validate (need the drawn width); render's `truncatedLabels`
  keeps counting them. Parked, conservative.
- D5 (d) Text only: `analyzers.md` gains one "Dressing a saved IR" paragraph that names `diagram_catalog` with
  `type: "component-diagram"` and the graph guide paragraph that starts "Dressing a saved analyzer IR". `graph-ir.md`
  is not touched (a heading there would put the general bullets after it under the wrong title). `er-diagram` keeps
  `guide: analyzers` (changing it would move `validateKind`, the generated catalog doc and the pinned test).
- D6 The panel syntax sections of `process.md`, `sequence.md`, `comparison-matrix.md` gain the same sentence on the
  key width and `text-cut`; `comparison-matrix.md` one more on `pairs.title`.

## Tasks (estimates in output tokens)

1. Tests first, from the spec (test-writer, one writer): `test/guide-and-validate-text/*.test.ts` (rules 1-6 and the
   T-table). 7k.
2. `src/render/draw/panels.ts`: `Ink` takes an optional cut recorder; `wrap` takes an optional path; export
   `panelTextCuts(panels): string[]` (paths, spec order) that lays each panel without painting the host.
   `attachPanels` bytes unchanged. 4k.
3. `src/diagrams/matrix-layout.ts`: export `pairsTitleCut(spec): boolean` from `panelMeasures`. 0.5k.
4. `src/authoring/validate.ts`: `text-cut` findings concatenated with the kind's findings into one `summarize(.., 100)` (engine sort, spec C5)
   (process, sequence, comparison-matrix); process `links`/`linkFlows` from `lowerProcess` when `layout` is set. Use
   the check engine (one rule, cap, the same deadline slice) so `checks-incomplete` covers it. 3k.
5. Guide text: `process.md` (rule 1 sentence, Layout sentence, panel sentence), `sequence.md`, `comparison-matrix.md`,
   `analyzers.md`. 2k.
6. Contract amendments (not always-loaded): `png-scale.md` rule 3 and C11, `process.md` spec line 80 ("process codes
   only" plus `text-cut`), `side-panels.md` T3 ("no new findings" when texts fit); update
   `test/png-scale/wrap-bands.test.ts` keys to `[...STATS, 'bands', 'links', 'linkFlows']`. 1.5k.
7. `npm run check:changed`, then full `npm run check` on a quiet machine, `npm run tools:cost` (9,003), goldens
   untouched (`git status fixtures test/golden` clean), `docs/decisions.md` one line, STATE, commit + tag
   `guide-and-validate-text`. 3k.

Total about 21k; stop and report at 35k (1.4x). Review: the highest-risk part is task 2 (renderer code that must keep
bytes); a short Opus review of the panels diff plus the golden run is enough.

## Acceptance

- All spec rules and T-rows pass; `npm run check` green; no file under `test/golden/` or `fixtures/**/expected/**`
  changes; `npm run tools:cost` prints 9,003; `CLAUDE.md`, `docs/rules.md`, `ir-schema.md`, `pitfalls.md` unchanged
  in size (STATE.md may only be rewritten at the same or smaller size).
- For every T-row panel spec, render `truncatedLabels` (host texts short) equals the number of `text-cut` findings.

## Risks

- Task 2 touches the painter: a recorder that changes wrap order or widths would move goldens. Mitigation: recorder is
  a side channel only; the full golden run is the gate.
- Existing tests that assert validate `checks` for specs with long panel texts may gain `text-cut` items; fix only by
  confirming the text really is cut (then update the expectation with a one-line note), never by weakening the rule.
- The 22-character figure is unverified; the guide states the 160 px limit, not a character count.
- `src/render/*` runs in workers under type stripping (`src/render/font.ts:3`: no enums, no parameter properties), yet
  `Ink` already has one (`panels.ts:107`, works through the worker's loader). The recorder must not add another; plain
  `node --experimental-strip-types` cannot load `panels.ts` (the lead used `--experimental-transform-types`).
- Lead's dry runs (2026-12-11, panel painter on a blank host): T7-T12 each give the expected cut count, T18 gives 160,
  a 24-character key "Provisional credit dates" is not cut (so "about 22 characters" is not a rule); the matrix
  example draws with 0 cuts and 1 with a W(60) pairs title; CHAIN(10) gives the T2-T4 link indexes.
