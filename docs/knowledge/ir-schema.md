# Graph IR

zod (`src/ir/schema.ts`) is the source of truth. The structural JSON Schema is exported to `schema/graph-ir.schema.json` (`npm run schema:export`; `schema:check` fails when stale). Cross-field rules are enforced by zod only (JSON Schema cannot express them).

```json
{
  "version": 1,
  "directed": true,
  "nodes": [
    { "id": "src/a.ts", "label": "a.ts", "kind": "file", "group": "src", "attrs": { "loc": 120 } }
  ],
  "edges": [
    {
      "source": "src/a.ts",
      "target": "ext:lodash",
      "kind": "import",
      "unresolved": true,
      "reason": "bare package, not analyzed"
    }
  ],
  "groups": [{ "id": "src", "label": "src" }],
  "meta": {},
  "provenance": { "analyzer": "imports", "version": "0.1.0" }
}
```

## Rules

- `version` must be `1`. Ids are 1-512 chars; labels up to 2000; attrs are flat scalars (string, number, boolean, null).
- Unknown keys are rejected (strict objects) so typos are visible. Attribute names `__proto__`, `constructor`, `prototype` are rejected.
- Nodes and groups share one id namespace (renderers map groups to Graphviz clusters / Mermaid subgraphs). Unique node ids, group ids, and (when present) edge ids; edge ids are a separate namespace. Parallel edges without ids are allowed.
- Edge endpoints must be nodes; node `group` and group `parent` must exist; the group hierarchy is acyclic.
- Caps: 50,000 nodes, 200,000 edges, 20,000 groups (hard schema caps); tools apply tighter configured limits (default 2,000 nodes).
- **Unresolved is first-class**: anything an analyzer cannot resolve is a node or edge with `unresolved: true` and a `reason`; it is never dropped. Tool summaries report the unresolved count.
- Labels never contain file contents (analyzers use names only).
- Optional `draw` (graph: title, takeaway, legend, notes; node: subtitle, description, badge, emphasis, shape, role, tone, compartments of member rows; edge: style, step, emphasis, head, tail, endLabels, spine) is presentation only, strict, capped (20,000 items, 200 KB text); without it, output is unchanged. Contract: `docs/knowledge/spec/draw.md`, `shapes-and-ends.md`, `member-rows.md`.
