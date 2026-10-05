# `export_mermaid` (M8): Mermaid text export

Converts a structured spec to Mermaid SOURCE text and writes it as a `.mmd` file. It does not render anything (no SVG, no PNG, no browser). The Chromium render path is deferred to v1.1.

Targeted syntax: a pinned subset of Mermaid 11.4. There is NO Mermaid parser in this project. The `validate` field of the result is the verdict of our own structural checker against that subset (header, statement grammar per line, indentation, balanced blocks, quoted text made of safe characters, resolvable references). It is not Mermaid itself and cannot prove that Mermaid renders the text. Beta types (quadrantChart, kanban, C4) change between Mermaid versions; see `docs/knowledge/engine-notes/m8.md`.

## Input

`{ type, spec, direction?, name? }`

- `type`: one of `flowchart`, `state-machine`, `class-diagram`, `er-diagram`, `c4-context`, `c4-container`, `c4-component`, `sequence`, `gantt`, `timeline`, `roadmap`, `kanban`, `quadrant-chart`, `user-journey`, `mind-map`, `git-graph` (catalog ids).
- `spec`: for `flowchart`, `state-machine`, `class-diagram`, `c4-*`, `mind-map` the Graph IR (`docs/knowledge/ir-schema.md`, validated by the same rules and limits as `render_graph`; errors are `INVALID_INPUT` with path/expected/got). For every other type a strict object (unknown keys rejected), below.
- `direction`: `TB` (default) | `LR` | `BT` | `RL`; used by flowchart, state-machine, class-diagram; for other types it is ignored and a warning says so.
- `name`: `/^[A-Za-z0-9._-]{1,48}$/`, file-name prefix (default: the type id).

## Output

Structured: `{ type, mermaidType, path, bytes, lines, preview, stats, warnings, truncated, validate }`.

- `path`: `<outDir>/<name|type>-<12 hex>.mmd`; the hash is the SHA-256 of the export version, type and source text, so identical input gives an identical file name and byte-identical content (across runs and processes). Written only through the sandbox.
- `mermaidType`: the keyword on the first line (`flowchart`, `stateDiagram-v2`, `classDiagram`, `erDiagram`, `C4Context`, `C4Container`, `C4Component`, `sequenceDiagram`, `gantt`, `timeline`, `kanban`, `quadrantChart`, `journey`, `mindmap`, `gitGraph`). `roadmap` yields `gantt` or `timeline` (see below).
- `bytes`, `lines`: size of the file and number of lines (the file ends with exactly one newline).
- `preview`: the first 12 lines (at most 1,000 characters; `...` appended when cut).
- `stats`: counts, e.g. `{ nodes, edges, groups }` for Graph IR types, `{ participants, messages, notes }`, `{ events }`, `{ sections, tasks }`, `{ entities, relationships }`, `{ columns, cards }`, `{ points }`, `{ steps, commits, branches }`.
- `warnings`: strings, at most 50, deterministic order (for example "3 text(s) truncated to 200 characters", "2 unresolved node(s)/edge(s) are drawn dashed", output larger than Mermaid's default `maxTextSize` 50,000 or more than 500 relations versus Mermaid's default `maxEdges`).
- `truncated`: sorted list of what was cut and reported: `labels` (a text over 200 characters was shortened with `...`), `members` (more than 50 class members on one class).
- `validate`: `{ ok: boolean, checker: string, issues: [{ line, message }] }`. A source that fails its own validator is never written; the call fails with `INTERNAL` (that is a bug, not an input problem). So a successful result always has `validate.ok === true`.
- No image content block; the source is returned only as a path plus a short preview.

## Safety rules (all types)

- User text is never emitted as an identifier, directive or link target. Ids are generated: `n0..` (nodes, states, classes), `s0..` (flowchart subgraphs), `g0..` (state composites, class namespaces), `e0..` (C4 elements, ER entities), `b0..` (C4 boundaries), `p0..` (participants), `t0..` (gantt tasks), `c0..`/`k0..` (kanban columns/cards). User ids are only used to resolve references in the spec.
- Control characters, zero-width and bidi characters, and line/paragraph separators are replaced by spaces (newlines never survive). Texts are capped at 200 characters (reported).
- Quoted contexts (flowchart, state, class labels, ER and mind-map labels, sequence participant labels, message and note text) escape every character other than letters, combining marks, digits, space and `. , _ - + / ? ! @ * = $ ^ '` as a numeric entity `#<codepoint>;` (so `"`, `;`, `%`, `<`, `[`, `:` and `#` itself become `#34;`, `#59;`, `#37;`, `#60;`, `#91;`, `#58;`, `#35;`).
- Unquoted line contexts (gantt, timeline, journey, quadrant, kanban, C4 strings, class member and relation text, git-graph strings) have no usable escape: disallowed characters are substituted (`"` becomes `'`, `;` becomes `,`, `\` becomes `/`, anything else becomes a space) and the call warns with a count. Text at the START of a line in timeline, gantt, journey and quadrant that begins with a reserved word (`title`, `section`, `click`, `end`, ...) or a symbol such as `-` (in gantt also an ISO date) is prefixed with an apostrophe, with a warning. An empty text in a quoted context becomes `#8230;`. Kanban text additionally loses `( )`. Start/end nodes inside a state-machine group, and labels of choice/fork/join nodes, are reported in `warnings`.
- There is never a `click`, `href`, `link`, `%%` (comment or `%%{init}%%` directive), `---` frontmatter, HTML or `javascript:` in the output.
- Mermaid's `ticketBaseUrl` and similar link features are never emitted.

## Bounds

- Graph IR types use `limits.maxNodes` and `limits.maxEdges` (defaults 2,000 / 20,000); native specs use `maxNodes` for entity-like arrays (participants, events, tasks, entities, columns, cards, points, steps) and `maxEdges` for relation-like arrays (messages, notes, relationships). Exceeding: `LIMIT_EXCEEDED` with `expected`, `got`, `hint`. A spec with more than 1,000,000 JSON values: `LIMIT_EXCEEDED`.
- Output over 5,000,000 bytes or 100,000 lines: `LIMIT_EXCEEDED`. Group nesting is limited to 32 by the IR; mind-map depth to 64 (`LIMIT_EXCEEDED`).
- Everything else that is shortened is reported in `truncated` and `warnings`; nothing is cut silently.

## Errors

`INVALID_INPUT` (schema, unresolved references with `path`, semantic rules such as the ones below), `LIMIT_EXCEEDED`, `PATH_DENIED` (output name or directory), `INTERNAL` (the source failed its own validator; nothing written). Argument-level errors (unknown `type`, bad `name`) are rejected by the MCP layer.

## Graph IR conventions

Common: a node label defaults to its id; `groups` become subgraphs, composite states, namespaces or boundaries; groups without any node (directly or nested) are omitted with a warning; `meta`, node/edge `attrs` and `reason` are ignored except where stated; unresolved nodes/edges are counted in a warning (and styled in flowchart).

- **flowchart** (`flowchart <dir>`): node `kind` picks the shape: `decision|condition|choice|diamond` diamond; `start|end|terminal|stadium` stadium; `database|db|datastore|storage|cylinder` cylinder; `circle|event|connector` circle; `subroutine|call`; `io|input|output|parallelogram`; `hexagon|prepare`; `round|rounded`; anything else a rectangle. Edge style: `unresolved` or kind `dotted|dashed|async|optional` dotted (`-.->`), kind `thick|critical` thick (`==>`), otherwise `-->`; a graph with `directed: false` uses `---`, `-.-`, `===`. An edge `label` becomes `|"text"|`. Unresolved nodes get the fixed class `unresolved` (dashed). Subgraphs are emitted nested; edges come after all nodes.
- **state-machine** (`stateDiagram-v2`): node kind `start|initial` is the `[*]` source (only if it has no incoming edge), `end|final` the `[*]` target (only if it has no outgoing edge), otherwise it is drawn as a normal state with a warning; `choice|fork|join` give `<<choice>>` etc. Groups are composite states; an edge is emitted inside the lowest group that contains both endpoints. Edge `label` is the transition text.
- **class-diagram** (`classDiagram`): each node is a class; kind `interface|abstract|enum|enumeration|service` adds an annotation. Members come from node attrs: key `field:<name>` (value = type) and `method:<name>` (value = return type); a leading `+ - # ~` in `<name>` is the visibility; a method name may carry its parameters (`method:+move(dist: int)`). At most 50 members per class (`truncated: ["members"]`). Edge kind: `inherits|extends|generalization|subclass` is `Parent <|-- Child` (source = child), `implements|realizes|realization` is `Parent <|.. Child`, `composition` `*--`, `aggregation` `o--`, `dependency|depends|uses|import|imports|calls|call|references` `..>`, otherwise `-->` (`--` when undirected). Groups become namespaces (not nested: deeper groups are flattened into their top-level group, with a warning; group labels are not representable).
- **c4-context / c4-container / c4-component** (`C4Context` etc.): node kind (case-insensitive, `-` or space = `_`): `person`, `person_ext`, `system`, `system_db`, `system_queue`, `system_ext`, `container`, `container_db`, `container_queue`, `container_ext`, `component`, `component_db`, `component_queue`, `component_ext`; unknown or missing kind falls back to System/Container/Component by diagram type (warning). `attrs.description` and `attrs.technology` (strings) fill the extra arguments. A group is a boundary; `attrs.boundary` of `enterprise|system|container` picks `Enterprise_Boundary`, `System_Boundary`, `Container_Boundary`, otherwise `Boundary`. Edges are `Rel(from, to, "label"[, "technology"])`; kind `bidirectional` gives `BiRel`. `meta.title` (string) becomes the `title` line.
- **mind-map** (`mindmap`): edges run parent to child. The graph must be a tree: exactly one node without an incoming edge (the root, drawn as a circle) and at most one incoming edge per node, every node reachable; otherwise `INVALID_INPUT` with a hint. Children keep edge order. Indentation is two spaces per level starting at two; depth over 64 is `LIMIT_EXCEEDED`.

## Native specs

All objects are strict. `Id` = string of 1 to 128 characters without control characters. `Text` = string up to 2,000 characters (kanban `assigned`/`ticket`, git `tag` and ER attribute `type`/`name`: up to 200 and 128; Graph IR `kind` up to 64). Arrays are limited to 200,000 items by the schema; `limits.maxNodes`/`maxEdges` apply first.

- **sequence** (shared contract with the custom SVG renderer): `{ title?, participants: [{ id, label? }] (min 1), messages: [{ from, to, text, kind?: "sync"|"async"|"reply" }], notes?: [{ over: Id | [Id, Id], text, afterMessage?: int >= 0 }] }`. `from === to` is a self message. Participant ids are unique and every reference must resolve (`INVALID_INPUT`, path like `messages[2].to`). Output: `sequenceDiagram`, optional `title`, `participant pN as Label`, messages (`->>` sync, `-)` async, `-->>` reply), `Note over pA,pB: text`. A note follows message `afterMessage` (default: after the last message; a larger index is clamped with a warning).
- **timeline** (shared contract): `{ title?, events: [{ label, text }] (min 1) }` -> `timeline`, `title`, one `label : text` line per event.
- **gantt** (shared contract): `{ title?, sections: [{ name, tasks: [{ id, label, start: "YYYY-MM-DD", end?: "YYYY-MM-DD", days?: int 1..36500 }] }] }` (at least one task overall). Dates must be real calendar dates; `end` before `start` is `INVALID_INPUT`. A task is `Label :tN, start, end` or `Label :tN, start, <days>d` (`end` wins when both are given; 1 day when neither). Task `id` must be unique but is not emitted. Output has `dateFormat YYYY-MM-DD`.
- **roadmap**: accepts the gantt spec (emitted as `gantt`) or the timeline spec (emitted as `timeline`), chosen by the presence of `sections` or `events`.
- **er-diagram**: `{ entities: [{ id, label?, attributes?: [{ type, name, keys?: ("PK"|"FK"|"UK")[], comment? }] }] (min 1), relationships?: [{ from, to, fromCardinality, toCardinality, identifying?: boolean (true), label? }] }`; cardinalities `one|zero-or-one|zero-or-more|one-or-more`. Attribute `type` and `name` are identifiers in Mermaid: every character outside `[A-Za-z0-9_]` becomes `_` (a leading digit gets a `_` prefix), with a warning. Output `e0["Label"] { type name PK, FK "comment" }` and `e0 ||--o{ e1 : "label"` (`..` when not identifying). Left tokens `||`, `|o`, `}o`, `}|`; right tokens `||`, `o|`, `o{`, `|{`.
- **kanban**: `{ columns: [{ title, cards: [{ text, assigned?, ticket?, priority?: "Very High"|"High"|"Low"|"Very Low" }] }] }` -> `kanban`, `cN[Title]`, `kN[Text]@{ ticket: '..', assigned: '..', priority: '..' }`.
- **quadrant-chart**: `{ title?, xAxis?: { low, high? }, yAxis?: { low, high? }, quadrants?: { topRight?, topLeft?, bottomLeft?, bottomRight? }, points: [{ label, x: 0..1, y: 0..1 }] (min 1) }` -> `x-axis low --> high`, `quadrant-1` (top right) to `quadrant-4` (bottom right), `Label: [x, y]` (numbers rounded to 4 decimals).
- **user-journey**: `{ title?, sections: [{ name, tasks: [{ name, score: int 1..5, actors: string[] (min 1) }] }] }` -> `Task: score: Actor1, Actor2`.
- **git-graph**: `{ steps: [ { op: "commit", id?, tag?, type?: "NORMAL"|"REVERSE"|"HIGHLIGHT" } | { op: "branch", name } | { op: "checkout", name } | { op: "merge", branch, id?, tag? } | { op: "cherry-pick", id } ] }`. Branch names must match `^[A-Za-z][A-Za-z0-9_-]{0,47}$` (they are Mermaid identifiers, so they cannot be escaped: a non-matching name is `INVALID_INPUT`) and must not be a gitGraph keyword. The main branch is `main` and the first step must be a commit. `branch` creates and switches; `checkout`/`merge` need an existing branch; `merge` needs a different branch whose head differs from the current head; `cherry-pick` needs a commit created earlier with that `id` on a different branch, not a merge commit. Commit ids are shown as labels (sanitized; empty or colliding ids fall back to generated `cN`); duplicate user ids are `INVALID_INPUT`. Violations give `INVALID_INPUT` with `path: "steps[i]..."`.

Examples live in `test/helpers/m8-fixtures.ts`; golden outputs in `test/golden/m8.*.mmd`.
