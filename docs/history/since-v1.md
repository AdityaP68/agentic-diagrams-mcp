# Done since v1 (moved out of STATE.md; plans in `docs/plans/`)

- M11 (tag `m11`): 16 chart kinds in `render_diagram`; formats in `docs/knowledge/syntax/<kind>.md`. M12 (tag `m12`): deadlines and limits hold on every path (bounded worker pool `src/worker-slots.ts`, cancellation); full gate about 8 minutes.
- M13 (tag `m13`): output in a folder per local date with an `index.jsonl` record of every diagram; config `outLayout` / `DIAGRAM_MCP_OUT_LAYOUT` (`daily` default, `flat` = v1); the agent sees nothing new. Spec: Output layout in `docs/knowledge/spec.md`; tests force `flat` (`vitest.config.ts`).
- Line style (tag `line-style`): opt-in monochrome line art (pills, dotted containers, one accent, mono labels, dark and light variants) for every diagram; config `style` / `DIAGRAM_MCP_STYLE` (`classic` default). Tones (patterns) carry state instead of fills; palettes derived in `scripts/palette.mjs`. Classic output is byte-identical except text color on pie, donut, heatmap, treemap, sunburst. Plan `docs/plans/line-style.md`, tests `test/line-style/`.
- Explicit use (tag `explicit-use`): skill only when the user asks for diagram-mcp; `from`/`to` edges accepted; failed calls recorded in `failures.jsonl`; `npm run usage:report`. Plan `docs/plans/explicit-use.md`.
- Wide graphs A-C (tag `wide-graphs`): folder groups, shared-prefix caption, packing of disconnected parts. D-F wait for the owner.
- Harness: `test/harness/context-budget.test.ts` caps the always-loaded files (15 KB total, about 4,000 tokens); history goes to `docs/history/`, never into STATE.md.
