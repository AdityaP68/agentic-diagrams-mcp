# Wide graphs: readable class and import diagrams

Status: A-C approved (2026-10-15), in progress; D-F wait until the owner has seen the A-C pictures. Ledger task id:
`wide-graphs`. Owner decisions: group by folder by default, keep file groups as an option.

## What is wrong (measured on the 2026-10-14 showcase)

**petclinic classes** (`analyze_types`, 25 classes, 19 edges): 2400 x 390 px, unreadable when scaled to a screen.

1. One group per **file**: 25 groups, every one with a single class. Each box repeats the same cut-off path
   `org/springframework/samples/petclinic/o...`, so the label says nothing and costs a whole row of height.
2. Disconnected parts (7 isolated classes, 4 small trees) are laid side by side in one row: aspect ratio 6:1.
   ELK runs with `hierarchyHandling: INCLUDE_CHILDREN`, which turns off its component packing.

**own imports, `src/render`** (`analyze_imports`, 44 nodes, 104 edges): 1896 x 1531 px, edges untraceable.

3. Hubs (`font.ts` 9 in, `theme.ts` 8, `kit.ts` 7) pull bundles of orthogonal edges that run in parallel across
   the whole picture ("railway tracks"); you cannot follow a single edge.
4. Files just outside the analyzed folder are shown as `unresolved` nodes labelled `../../ds/model.ts`. They are
   real files, the label is a relative path, and they are counted as unresolved in the summary.
5. Grouping is inconsistent: subfolders `custom/`, `m5/` are clusters, the top folder's own files float loose.

The small trial pictures (petclinic JPA, axios core) are fine: the problem starts at about 20 nodes with groups
or about 60 edges.

## Changes (renderer-side first, analyzers only where the IR is wrong)

A. **Group by folder, not file, in `analyze_types`** (and calls, if it does the same): group = the file's
directory; label = the path with the common prefix of all groups removed (`owner`, `vet`, `model`, `system`).
A group with a single member and no subgroups is dropped (node stays, ungrouped). This is an IR change, so
goldens move through `snapshots:update` with a reason.
B. **Shared prefix in group labels, renderer-side**: when all group labels share a path prefix, strip it and show
it once as the diagram's caption. Covers every analyzer and hand-written graphs.
C. **Pack disconnected parts**: lay out each connected component separately (same engine), then pack them in rows
toward a target aspect ratio (about 1.6, never above 3:1). Isolated nodes go into one compact grid at the end.
Deterministic: components ordered by size, then smallest node id.
D. **Hub edges**: for nodes with in-degree >= 6 (configurable), merge incoming edges into one trunk near the target
(Graphviz `concentrate=true`; ELK `mergeEdges` on the hub's ports), and in ELK place hubs in the last layer.
If the picture still has more than N crossings, the tool summary suggests `transform_graph collapse` by folder
(text hint only, no automatic change: the user asked for what they asked for).
E. **Imports just outside the folder**: when the target file exists inside the read roots but outside `path`,
emit a node `kind: "external-file"` labelled with its root-relative path (`src/ds/model.ts`), not
`unresolved`. Unresolved keeps meaning "could not be resolved". Summary counts the two separately.
F. **Consistent folder clusters in imports**: when any subfolder is a cluster, the top folder's own files sit in a
cluster too (or none are clustered); pick one rule and apply it.

As built (A-C): `analyze_types` `groupBy` (`folder` default, `file` = v1); shared prefix and caption in
`src/render/model.ts` (both engines draw `m.caption`); components and shelf packing in `src/render/pack.ts`. ELK lays
out each component alone and packs rows itself (the source file is then `{ id: "packed", components: [...] }`).
Graphviz re-renders with `pack=true, packmode="array_<columns>"`, columns estimated from the component count and the
average node shape; packing needs `newrank` off, because Graphviz drops every cluster when packing with newrank
(found by probe). Packing runs only after a first layout over 3:1, so it costs a second layout on those graphs only.

Out of scope: tall folder trees (390 x 3995 is a tree; column wrapping later if wanted), new engines, Chromium.

## Measures (acceptance)

- A readability harness `test/harness/layout-quality.test.ts` over fixed fixtures (petclinic-like classes,
  hub-heavy imports, many disconnected parts): aspect ratio <= 3:1, no group with one member and no children,
  no group label longer than its distinct part, edge crossings and total edge length below recorded baselines,
  output byte-identical across two runs.
- Showcase before/after for petclinic classes, own imports, flask inheritance, axios core: pictures side by side in
  `work/showcase`, owner looks at them (free).
- Trial batch `area:class-diagrams` and `area:import-graphs`, `--budget 1`, run by the owner: scores do not drop.
- `analyzer-invariants` and existing goldens: only the intended changes, each with a reason.

## Order and budget

1. Tests first (test-writer, from the spec additions below): C, B, then A, E, F, then D (hardest, least certain).
2. Spec additions in `docs/knowledge/spec.md`: grouping rule, external-file nodes, packing, hub merging.
3. Each change behind the existing engine choice; perf baseline re-checked (`npm run perf`), ELK caps unchanged.
4. Independent Opus review of the packing + hub routing code (highest risk: determinism and bounds).

Estimate from line-style (74k output + 138k helpers) and explicit-use (108k + 87k): **about 210k** output plus
helpers; stop and report at 1.4x (about 295k). D is the risk: if ELK edge merging does not help, drop it to the
text hint only and say so.

## Owner decisions

1. Group by folder in `analyze_types` (A): yes / keep file groups as an option?
2. External-file nodes (E): new kind, or keep `unresolved` with a better label?
3. Order: all of A-F in one piece, or A-C first (the petclinic fix, cheap) and D-F second?
