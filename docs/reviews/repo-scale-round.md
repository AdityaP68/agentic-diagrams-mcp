# Repository-scale comparison round (result)

2026-11-10, branch `product-review`. Plan: `docs/plans/repo-scale-round.md`. Data: `work/review/repo-scale/` (questions, keys, final pictures, answers, grades). Added after Phase 4 because the bake-off (`docs/reviews/market-comparison.md`) only tested small authored scenarios and never the claim the code pillar rests on.

## Result in one line

**The claim failed.** On real repositories, an agent with no plugin that reads the code and draws by hand answered **80%** of the questions in full, ours **68%**, the standard reference tools' own pictures **52%**. The plan's pass mark was "ours beats hand by at least 10 points"; ours is 12 points **behind**. Differences under about 10 points are noise at 25 questions, so read this as "not ahead, probably behind", not as a precise gap.

## Method (as planned)

5 repositories (nest 2,755 files, fastapi 3,239, flask 236, spring-petclinic-microservices 200, pagila 19 files, 71 tables), one task text, the same 5 questions each (25), keys computed from reference-tool output before any picture existed (a helper; the main thread re-checked three keys against the source (nest's `common` has no import of another package, fastapi's `params` and `openapi` imports, nest's package counts)). Three conditions, one picture per repo each: **ours** (diagram-mcp through the review driver, up to 6 renders), **hand** (Read, Grep, Bash only, Mermaid, D2 or Graphviz, about 45 calls), **ref** (madge-class tool defaults: dependency-cruiser, pydeps, a pom script, a foreign-key script). Makers never saw the questions. One blind judge per condition answered from the picture alone (zoom with `sips` allowed, 8 opens per picture); one grader scored all 75 answers against the key with the conditions relabelled W, X, Y (the map was applied only afterwards).

| condition | in full (of 25)                    | wrong | "cannot tell" | nest | fastapi | flask | petclinic | pagila |
| --------- | ---------------------------------- | ----- | ------------- | ---- | ------- | ----- | --------- | ------ |
| hand      | **20 (80%)**                       | 4     | 1             | 5    | 2       | 4     | 4         | 5      |
| ours      | 17 (68%, 70% with the one partial) | 5     | 2             | 4    | 1       | 5     | 2         | 5      |
| ref       | 13 (52%)                           | 1     | 11            | 1    | 3       | 3     | 2         | 4      |

Tough grading calls (listed by the grader) move each score by at most about 2 points (for example a lenient reading of one list question as partial); the order does not change.

## What the pictures did

- **ours** won flask (5/5) and tied pagila; lost fastapi (1/5), petclinic (2/5 and one partial) and was one short on nest. The five pictures are small and readable, but three of the gaps are the product's, not the judge's (below).
- **hand** was the most even: it drew what a new developer needs (layers, notes such as "every package imports common", dashed lazy-load arrows, ports, line counts). It missed on fastapi (counted wrong most-imported part, "none" for cycles, wrong size band) and petclinic's most-depended-on service.
- **ref** was the least answerable: 11 of 25 "cannot tell". Nest is a 4,032 x 18,722 pixel strip, fastapi and flask are hairballs of curved lines with no legend for arrow direction, petclinic is 8 boxes pointing at a parent (no service edges), pagila is a 8,000 px column with 50 payment partitions.

## Why ours lost (from the maker's log and the judge's notes)

1. **Defaults produce unreadable pictures for big repos.** `analyze_imports` with `render: true` on nest (1,068 files) gave a 1,022 x 3,997 hairball; the maker had to know to use `transform_graph` collapse by folder depth. A new user would stop there.
2. **Own-package imports unresolved** when the analyzer is pointed at the package folder (fastapi): `fastapi.x` shown as external, many files isolated. The maker analyzed the repo root and filtered.
3. **The fastapi picture is hand-trimmed**: the maker dropped 10 parts to get readability, and one of them, `exceptions`, is the answer to question 1 (imported by 11 parts).
4. **No service-to-service edges** for microservices: the import graph has none, the collapsed view had 0 edges; the only usable picture was docker-compose `depends_on`, which cannot answer "who calls whom".
5. **Flask: type-only imports** drew a wall of red cycle lines until filtered; nothing separates import-time from type-check imports in the picture.
6. **Pagila**: 55 monthly partitions cannot be folded into their parent; columns not shown by default.
7. **Content, again**: no legend, no title, no edge counts on collapsed edges, no notes. The hand pictures carried exactly these (counts, notes, dashed lines), which is the Phase 3 finding repeating at repository scale.
8. **Tool friction**: `render` is a boolean on one analyzer and an enum on another (a failed call); node ids carry prefixes so an exclude glob without the prefix silently matched nothing.

## Cost

Helper tokens per maker (from the harness hand-back counts): ours about 134k (37 calls, 19 tool calls to the five finals), hand about 151k (39 calls, 41 tool calls to the finals), ref about 103k. So ours was **not cheaper** than hand at this scale, though it needed fewer calls. Question builder about 160k, three judges about 280k, grader about 79k. Total about 0.9M helper tokens, against the plan's 1.0M.

## Limits to keep in mind

- 25 questions, one run per cell, AI judges and AI grader; the keys are mine and the helper's, checked only partly. Differences under about 10 points are noise.
- **Contamination favours hand**: nest, fastapi and flask are famous repositories; the hand maker could lean on what it already knows (it read the code but also knows the frameworks) and so could a judge, though judges were told to answer from the picture only. On the two less famous repositories the gap is 2 questions (petclinic) and 0 (pagila), so this does not explain the whole result, and nothing here measures it.
- The ours maker was a Sonnet agent working through the review driver, not an agent with the plugin installed, and it was told to read the tool results as a real user would; a stronger or more practiced agent might do better. Equally, the hand maker had a free choice of notation.
- Repositories of 200 to 3,200 files. The claim at 10,000+ files (where hand-reading cannot work) is still untested; this round tested the middle.
- The ref pictures are the tools' defaults with one retry; a person tuning madge or depcruise for an hour would do better than that.

## What this means for the plans

1. The "code pillar wins at repository scale" claim must come out of the project's wording until a later run shows it (claims ledger, positioning in Phase 5). The proven advantages stay: safety, zero network, determinism, validated input.
2. The plans gain a code-side list next to the authored one (`docs/plans/match-the-rivals.md` stays the content list): **readable by default at repository scale** (auto-collapse to a package level for any graph over a node cap, with counts on collapsed edges), **resolve own-package imports whatever folder is given**, **separate runtime from type-only imports** (a view and a legend), **fold repeated siblings** (partitions), **service-level edges** from config, routes and URLs for microservice repos, and the **same content features** as the authored side (title, legend, notes, counts).
3. Re-run this round after those land (same keys; targets: at least 80% and clearly above hand; a repository of 10,000+ files added where hand-reading is not feasible).

## Owner steps

- The human panel kit is built: `work/review/panel/index.html` (7 rankings, about 10 minutes, anonymous, answers download as one JSON file, key kept apart). It is 61 MB with its pictures, so it is not committed; rebuild with `node work/review/panel/build.mjs`. Send the folder to 5 to 10 people and collect the files. Not run inside the session.
- Decide whether the code-pillar wording changes now or after a second run.
