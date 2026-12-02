# Done since v1 (moved out of STATE.md; plans in `docs/plans/`)

- M11 (tag `m11`): 16 chart kinds in `render_diagram`; formats in `docs/knowledge/syntax/<kind>.md`. M12 (tag `m12`): deadlines and limits hold on every path (bounded worker pool `src/worker-slots.ts`, cancellation); full gate about 8 minutes.
- M13 (tag `m13`): output in a folder per local date with an `index.jsonl` record of every diagram; config `outLayout` / `DIAGRAM_MCP_OUT_LAYOUT` (`daily` default, `flat` = v1); the agent sees nothing new. Spec: Output layout in `docs/knowledge/spec.md`; tests force `flat` (`vitest.config.ts`).
- Line style (tag `line-style`): opt-in monochrome line art (pills, dotted containers, one accent, mono labels, dark and light variants) for every diagram; config `style` / `DIAGRAM_MCP_STYLE` (`classic` default). Tones (patterns) carry state instead of fills; palettes derived in `scripts/palette.mjs`. Classic output is byte-identical except text color on pie, donut, heatmap, treemap, sunburst. Plan `docs/plans/line-style.md`, tests `test/line-style/`.
- Explicit use (tag `explicit-use`): skill only when the user asks for diagram-mcp; `from`/`to` edges accepted; failed calls recorded in `failures.jsonl`; `npm run usage:report`. Plan `docs/plans/explicit-use.md`.
- Wide graphs A-C (tag `wide-graphs`): folder groups, shared-prefix caption, packing of disconnected parts. D-F wait for the owner.
- Harness: `test/harness/context-budget.test.ts` caps the always-loaded files (15 KB total, about 4,000 tokens); history goes to `docs/history/`, never into STATE.md.

## Where we left off before the product review (moved from STATE.md, 2026-11-02)

- Wide graphs A-C done (tag `wide-graphs`, `docs/plans/wide-graphs.md`); D-F wait for the owner. Gate runs need the Mac awake (sleep and iCloud sync cause timeouts).
- Job: draw a diagram on demand, few failed calls, good pictures; the plugin only generates (no editing), only when asked.
- Free check: `npm run build && npm run showcase` (68 kinds, all draw; `work/showcase/out/index.html`). Agent check by batch: `node scripts/trial/run.mjs --tasks changed|area:<name> --repos-dir ~/trial-repos --budget 1` (`test/trials/areas.json`, `--dry` lists; shared code runs smoke), then `npm run trial:pictures`.
- Last batch (class-diagrams, owner): petclinic 1.00; flask 0.78 with `associations: false` (was 0.51); its 10 "extra" edges are real classes under `if TYPE_CHECKING:` in `globals.py` that the truth (`pyInheritance`, top-level classes only) misses: fix the truth or decide they do not count. Details `docs/trials/README.md`; company use `docs/plans/company-rollout.md`; multi-host last.
