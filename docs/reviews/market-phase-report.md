# Product review, Phase 3 (market): report

Branch `product-review`, 2026-11-09. Plan: `docs/plans/product-review.md` (W5 market matrix and bake-off, W8 trust spot audit). Owner direction for this phase: rivals run completely locally, each at its best output; sign-ins only when needed (none were); research without sign-in first.

## What was delivered

| workstream          | deliverable                                                                                                               | headline                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup               | `docs/reviews/review-tools.md` (Phase 3 section); renderer `work/review/bakeoff/render.mjs`                               | Local rival engines in `~/review-tools/`: Mermaid 11.17 with mermaid-cli and headless Chrome, D2.js 0.1.33 (WASM), Graphviz WASM, nomnoml, Excalidraw export (`@excalidraw/utils`, bundled locally). Every render runs with network requests blocked and logged (none were made). Not installed: PlantUML (jar download declined), native Graphviz, Kroki (needs Docker). |
| W5 market matrix    | `work/review/bakeoff/matrix/matrix.md` and `matrix.json`; summary in `docs/reviews/market-comparison.md`                  | 44 tools in five groups with stars, licence and last push; 5 dead or replaced. Closest rivals: dependency-cruiser, madge, Emerge, GitDiagram (code); Mermaid, Excalidraw with its MCP and skills, draw.io with drawio-mcp, D2, PlantUML (authored).                                                                                                                       |
| W5 bake-off         | `docs/reviews/market-comparison.md`; data in `work/review/bakeoff/`; section added to `docs/reviews/authored-diagrams.md` | Same 95 questions as Phase 2, judged blind and graded across conditions: **Excalidraw (agent-placed) 91%, Mermaid 86%, D2 82%, diagram-mcp 64-66%**. The W13h target (15 points above model-written Mermaid) is missed by 37 points. The rivals won on content (titles, legends, notes, fields, ports, shapes), not layout. 0 wrong facts in any rival picture.           |
| W8 trust spot audit | `docs/reviews/trust.md`; data in `work/review/trust/`                                                                     | The security claims hold on a hostile repository (no file contents, every cut reported, escaping, determinism, zero network with 0 non-loopback sockets). 7 findings: **TR1 medium, a config file in the analyzed repo can raise every limit**; TR2 medium (design), git commit subjects in labels by default; TR3-TR6 low; TR7 note.                                     |
| Owner question      | `docs/reviews/market-comparison.md`, last section                                                                         | "Can we port parts of mermaid-cli?" Not the CLI (it is headless Chrome); take the notation into our renderers, and optionally the planned off-by-default Chromium path for our own `.mmd` export.                                                                                                                                                                         |

## Across the workstreams

Phase 2 found that a result can be accurate and still useless to its reader. Phase 3 gives that a price: **on small authored scenarios an agent writing any local diagram language by hand beats diagram-mcp by 16 to 27 points**, because it can put anything in the picture. diagram-mcp's measurable advantages are elsewhere: proven zero egress, deterministic output, validated input and repository-scale analysis. The first three hold (W8); the last is the one this bake-off did not test and the one Phase 6 must prove with a second round on repository-scale questions.

## How the work was done

Main thread (Opus): engine installs and the shared renderer, judging packs with neutral names, scoring script, all synthesis and write-ups. Helpers on Sonnet: the market matrix, three picture makers (Mermaid, D2, Excalidraw), four blind judges (one per condition, ours judged again), two graders split by question set with conditions relabelled W to Z, the trust audit. An Opus `reviewer` pass checked the trust conclusions and found TR1.

Spot-checks by the main thread: Mermaid's class model and three other rival finals opened; one Excalidraw final the maker did not reopen (order lifecycle, clean); judge answer counts (all 19 sets and 95 answers present, against the judges' own wrong counts of 70 and 85); the trust helper's elkjs "medium" (already decided in `docs/evidence/licenses.md`, not new); TR1 and TR2 in the code (`src/config.ts:176`, the `analyze_git` spec). Disclosed bias: the Mermaid maker got one extra attempt on two pictures when it was sent back to open five pictures it had skipped.

## Measurement

`npm run trace -- --session 7fe51b04-1497-466c-982b-360355cb793a` (before the commit): session total 1,096 calls and 4,680,455 tokens (input plus cache write plus output); minus the end of Phase 2 (719 calls, 2,798,917 tokens) gives **Phase 3: 377 calls, about 1.88M tokens**. Helpers by stage (calls, tokens): Mermaid maker 42, 214k; D2 maker 41, 212k; Excalidraw maker 41, 282k; four blind judges 64, 374k; two graders 11, 174k; matrix 17, 98k; trust 26, 102k; Opus reviewer pass about 59k.

**Images opened in Phase 3: 122** (main thread 5; picture makers 65; blind judges 52), counted from `Read` calls on `.png` files in the transcripts after the Phase 2 commit; 0 tool previews.

Ledger (`npm run ledger -- usage <transcript>`): output for the whole session main 389k, helpers 582k; minus the end of Phase 2 (300k and 356k) gives **Phase 3 output about 89k main + 226k helpers = 315k** against the Phase 3 estimate of 280k (**1.13x**, under the 1.4x stop). Fresh tokens including cache re-creation for the session: 4.72M. Ledger tasks: `review-market-tools`, `review-market-matrix`, `review-bakeoff`, `review-trust` (helpers overlapped, so the split per task is approximate).

## Owner steps (cannot run in a session)

1. Decide **TR1** (a fix: limits from a config found in the analyzed repo may only lower the defaults) and **TR2** (a default change: `analyze_git` subjects off, or say they are repo text) for the Phase 6 list.
2. **Raters for Phase 4**: 5 to 10 people who score pictures blind, or skip and accept AI-only scores (asked earlier; your answer is needed before Phase 4 scores pictures).
3. Optional: put `plantuml.jar` in `~/review-tools/java/` if you want PlantUML in a second bake-off round; the JDK from Phase 2 is already there.
4. Optional second bake-off round: 7 of the planned 16 scenarios have no questions yet; a round on repository-scale questions is what would test the code pillar's claim.
5. Still open: `npm run evals` (three times, normal terminal), trial batches with `--budget 1`, `npm run net:linux`, the quiet scale rerun, dogfooding (lists in the Phase 1 and 2 reports).

## Next: Phase 4 (design research and mocks)

Proposed to run in its own session (card waiting for your go). It should start from the bake-off's content list (titles, legends, notes, shapes, line styles, class compartments, sequence frames, ports) and the anatomy cards, and use the rival pictures in `work/review/bakeoff/` as the reference to beat.

Clean-up after the review: `rm -rf ~/review-tools ~/trial-repos/review work/review/scale/gen work/review/trust/hostile work/review/trust/out1 work/review/trust/out2`.
