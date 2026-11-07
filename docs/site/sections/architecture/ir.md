# The Graph IR

**Who this is for:** someone writing an analyzer or renderer, or reading a saved `.json` graph.
**Last verified at commit:** `abf08cd`

## What it is

The Graph IR (intermediate representation) is a JSON document describing a graph: nodes, edges, optional groups (folders, clusters), free-form `attrs`, and provenance. It is defined once, with zod (a TypeScript validation library), in `src/ir/schema.ts`. A JSON Schema file is exported from the same definition, but it covers structure only; cross-field rules live in the zod code (`src/ir/schema.ts:179`).

## Shape and limits

- `version` must be 1 (`src/ir/schema.ts:4`).
- Hard caps in the schema: 50,000 nodes, 200,000 edges, 20,000 groups, groups nested at most 32 deep (`src/ir/schema.ts:5` to `src/ir/schema.ts:8`). Most drawing tools apply a tighter configured limit (default 2,000 nodes). Drawing also has engine caps: Graphviz 1,000 nodes and 2,000 edges, ELK 200 nodes and 500 edges (`src/render/index.ts:64`). Exceptions: `analyze_calls` and `analyze_types` default to 5,000 nodes through their own parameter (`src/tools/analyze-calls.ts:85`), and `analyze_imports`, `query_graph` and `transform_graph` use only the hard caps (`src/imports/build.ts:357`, `src/graph/io.ts:17`).
- Ids are 1 to 512 characters with no control characters (`src/ir/schema.ts:13`). Labels and string attribute values are at most 2,000 characters.
- Attribute values are flat: string, number, boolean or null (`src/ir/schema.ts:26`). The names `__proto__`, `constructor` and `prototype` are rejected (`src/ir/schema.ts:27`).
- Objects are strict: an unknown key is an error, so typos are visible (`src/ir/schema.ts:49`).
- Nodes and groups share one id namespace; a group id that equals a node id is rejected (`src/ir/schema.ts:112`). Edge endpoints must be nodes; a node's group and a group's parent must exist; the group tree has no cycles (`src/ir/schema.ts:98`).
- Unresolved is first-class: nodes and edges can carry `unresolved: true` and a `reason` (`src/ir/schema.ts:56`).

![A7: sample of type shapes in src (config and neighbours)](diagrams/A7)

Diagram A7 is a 30-type sample of the root files of `src` (the analyzer caps nodes, and it reports the cut). It is not a diagram of the config types alone; the configuration shape is in `src/config.ts`: `readRoots`, `outDir`, `outLayout`, `style`, and `limits` (`src/config.ts:27` to `src/config.ts:31`).

## Why one contract

Analyzers and renderers only meet at this schema, so a new analyzer needs no renderer change and the reverse. Saved graphs are reloaded by name from the output directory and checked again against the configured limits before drawing (`src/tools/render-graph.ts:23`, `src/tools/render-graph.ts:24`).

## Claims

| Claim                                              | Source                         | Identifier        |
| -------------------------------------------------- | ------------------------------ | ----------------- |
| The IR version constant is 1                       | `src/ir/schema.ts:4`           | IR_VERSION        |
| Hard node cap is 50,000                            | `src/ir/schema.ts:5`           | MAX_NODES         |
| Hard edge cap is 200,000                           | `src/ir/schema.ts:6`           | MAX_EDGES         |
| Hard group cap is 20,000                           | `src/ir/schema.ts:7`           | MAX_GROUPS        |
| Group nesting is capped at 32                      | `src/ir/schema.ts:8`           | MAX_GROUP_DEPTH   |
| Ids are at most 512 characters                     | `src/ir/schema.ts:14`          | max               |
| Reserved attribute names are listed                | `src/ir/schema.ts:27`          | FORBIDDEN_KEYS    |
| Attribute values are flat scalars                  | `src/ir/schema.ts:26`          | Scalar            |
| Nodes use a strict object schema                   | `src/ir/schema.ts:49`          | NodeSchema        |
| Unresolved flag exists on nodes                    | `src/ir/schema.ts:56`          | unresolved        |
| A group id may not equal a node id                 | `src/ir/schema.ts:112`         | collides          |
| Cross-field rules live in GraphSchema              | `src/ir/schema.ts:98`          | GraphSchema       |
| The JSON Schema export is structural only          | `src/ir/schema.ts:179`         | graphJsonSchema   |
| A saved graph is checked against configured limits | `src/tools/render-graph.ts:24` | assertGraphLimits |
| The config file keys include readRoots             | `src/config.ts:27`             | readRoots         |
