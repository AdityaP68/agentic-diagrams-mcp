# Agent friction: unknown-key errors, inline routes in the catalog, guide consistency

Contract for the tests of `docs/plans/agent-friction.md` (queue rows 24 and 32). Re-checked against `sequence-frames` (04ff2e5). No tool input changes, no tool description changes: `npm run tools:cost` stays at 8,998 (cap 9,400; measured 8,998 at 04ff2e5).

## 1. Unknown-key errors name the allowed keys

Applies to every strict-object INVALID_INPUT issue built by:

- `issuesFromZod` in `src/errors.ts` (Graph IR for `render_graph`, `validate_diagram` kind `graph`, `graphFile`, `export_mermaid` specs, config). Its issue `path` is the object (zod's path; the key is not appended).
- `issuesFromZod` in `src/diagrams/common.ts` (kit kinds parsed with `def.schema`, `lifecycle`). Its issue `path` is the object path plus the first unknown key (`common.ts` appends `keys[0]`); the schema walk uses the path BEFORE that key is appended.
- The `sequence` kind, which has no `def.schema` (it is the `parse` variant of `KindDef`): `parseSequence` in `src/diagrams/sequence-spec.ts` parses `Top`, then each item of every `messages` array with `Message`, `InlineNote` or `FrameShell` (`prefixed(path, error, item)`). The walk must use the schema that produced the error (the item schema for items, `Top` for the rest), because `Top.messages` and `FrameShell.messages` are `z.unknown()` arrays and would hit E4.
- The canvas mapper (`src/diagrams/canvas.ts`).

`render_data_structure` already says `only these fields: ...` and is unchanged. Sequence `checks` items (fixed `HINTS` table, `test/helpers/sequence-frames.ts`) and the hand-written sequence issues (pre-check counts, frame depth, `else only on alt, par or critical`) are not zod `unrecognized_keys` issues and are unchanged.

- E1. For a zod `unrecognized_keys` issue, `hint` is exactly `unknown field; allowed here: k1, k2, ...`: the keys of the strict object at that path, in schema declaration order, joined with `, `, at most 40 names; when more, the first 40 then `, ...(+n)` where n is the number left out.
- E2. The allowed names come from the schema only, never from the input. No part of the input's key appears in `hint` (paths keep today's rules: canvas `safeKey` `?` for non-identifiers; `common.ts` appends the key as today).
- E3. `expected`, `got` and `path` are unchanged (`src/record.ts` `structural()` classifies `Unrecognized keys?:`; `test/explicit-use/failures.test.ts` pins those patterns; usage patterns must not move).
- E4. When the object cannot be resolved from the schema (union, record, lazy, `z.unknown()`, path of 33 or more segments (32 still resolve), or any unexpected schema type), `hint` is exactly `unknown field; see the syntax guide (diagram_catalog)`. Never a throw.
- E5. The headline therefore lists the allowed keys for the first issue. Formats (unchanged except the hint text): `src/errors.ts` `invalidInput`: `Invalid <what>: <n> issue(s); first at <path>: <hint>`; `src/tools/spec-errors.ts` `invalidSpec` (render_diagram): `Invalid <kind> spec: <n> issue(s); first at <path>: <hint>` where `<path>` is the unprefixed kind path (the issue list and the structured `path` carry `spec.`).
- E6. Deterministic: same input, same bytes. The schema walk steps through object shape, array element, optional, nullable, default, readonly, pipe input; an object with `.refine`/`.superRefine` is still that object (zod 4 checks). Bounded (32 steps) and memoized per schema object.
- E7. Only the `hint` of `unrecognized_keys` issues changes; every other issue keeps its zod or hand-written `hint` byte for byte.

Examples (exact `hint` text; tests assert these strings):

| Input                                                            | Issue path (as returned)                                | `hint`                                                                                          |
| ---------------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `render_diagram` sequence, `messages[0]` has `arrow`             | `spec.messages[0].arrow`                                | `unknown field; allowed here: from, to, text, kind, activate, deactivate, color, strong, time`  |
| sequence frame `messages[2]` has `label`                         | `spec.messages[2].label`                                | `unknown field; allowed here: frame, guard, over, messages, else`                               |
| sequence `messages[2].else[0]` has `frame`                       | `spec.messages[2].else[0].frame`                        | `unknown field; allowed here: guard, messages`                                                  |
| sequence inline note `messages[3].messages[0]` has `after`       | `spec.messages[3].messages[0].after`                    | `unknown field; allowed here: note, over, color`                                                |
| sequence top level has `subtitle`                                | `spec.subtitle`                                         | `unknown field; allowed here: title, takeaway, numbered, participants, messages, notes, legend` |
| sequence `legend[0]` has `style` (refined object)                | `spec.legend[0].style`                                  | `unknown field; allowed here: label, color, kind, strong`                                       |
| `export_mermaid` sequence with a frame item (flat messages only) | the item object, as today (errors.ts: key not appended) | `unknown field; allowed here: from, to, text, kind`                                             |

Other cases the tests must cover (each a unit test on the returned error, not a snapshot; the list text is derived from the schema in the test only where the table does not fix it): graph node `{ id, label, shape }` (list contains `draw`, not `shape`); edge `{ source, target, color }`; node `draw.compartments[0].rows[0]` with an unknown key named `nullable` (not a row field; list is `name, type, vis, key`); lifecycle state with an extra key; config file (`diagram-mcp.config.json`) with an unknown key (O3; env overrides are single values with no unknown-key case and are not covered); canvas box with an extra key and a hostile key (bidi + zero-width: `?` in path, no code point of the key in `hint`); a key inside a union branch (E4 text); `__proto__` given as an own key (rejected as today, `hint` lists the schema keys only); the headline of one render_diagram sequence case and one render_graph case (E5).

## 2. Inline route per catalog row

`Support` (`src/catalog-tools.ts`) gains `inline?: { tool: string; kind?: string; type: string }` and `noInline?: string` (a reason).

- C1. A tool "accepts an inline spec" when it is `render_graph`, `render_diagram`, `render_data_structure`, `render_algorithm_trace` or `export_mermaid`. Analyzers take paths.
- C2. Every supported row either has an inline-accepting tool in `tools`, or an `inline`, or a `noInline` reason (exactly one of the last two when `tools` has none). When `tools` has one, `noInline` is never set and `inline` is set only on the rows C4 names for it (`state-machine`, `er-diagram`, `class-diagram`: a better authored route than their current tools).
- C3. `inline.tool` accepts an inline spec; for `render_diagram`, `inline.kind` is in `KIND_IDS`, otherwise `kind` is absent; `inline.type` is a supported catalog id whose `SUPPORT[type].tools` contains `inline.tool` (it is the type to ask `diagram_catalog` for the format); `validateKindOf(inline.type)` (`src/authoring/guides.ts`) equals `inline.kind` for `render_diagram` and `graph` for `render_graph`.
- C4. Required routes: `state-machine` to `{ tool: render_diagram, kind: lifecycle, type: lifecycle }`; `swimlane` to `{ tool: render_diagram, kind: canvas, type: canvas }`; `er-diagram` and `class-diagram` to `{ tool: render_graph, type: <a graph-ir type, e.g. component-diagram> }` (the graph guide documents `draw.compartments`); `treemap` and `sunburst` to `render_diagram` kinds `chart-treemap` / `chart-sunburst`; `bpmn` gets `noInline` (O4 default).
- C5. `diagram_catalog` list items and the `guideFor` result carry `inline` (and `noInline`) when set, and no such key when not set. `tools`, `guide` and `status` of every row are unchanged (no behaviour change for existing calls).
- C6. Notes that say "plain box" are corrected where shapes now exist: `flowchart`, `decision-tree`, `state-machine`, `c4-*` say `render_graph` draws `draw.shape` (diamond, circle, bullseye, person, cylinder, ...); `kind` alone only picks the fill. `mind-map` keeps its box note. The `sequence` note added by sequence-frames (`alt, opt, loop and other frames, ...; Mermaid export takes flat messages only`) is kept byte for byte; `sequence` needs no `inline` (its tools accept inline specs).

## 3. Guide consistency (skill, commands, graph guide)

Files: `plugin/skills/diagrams/SKILL.md`, `plugin/commands/*.md`, `docs/knowledge/syntax/graph-ir.md`. Tool names and input keys come in-process from `registerAll` (`src/tools/index.ts`, with the fake server of `test/m9/catalog.test.ts`); field keys from the zod schemas: Graph IR (with `draw`), each kit kind's `def.schema`, and for `sequence` (no `def.schema`) the schemas `src/diagrams/sequence-spec.ts` exports for this purpose (task 1 exports them, e.g. `SEQUENCE_SCHEMAS`).

- G1. Every backticked token matching `[a-z]+(_[a-z]+)+` is a registered tool.
- G2. Kind names: the leading `"x"` of each bullet under the `render_diagram takes kind and spec` paragraph, and every `` kind `x` `` / `kind: "x"` after `render_diagram` on the same line, are in `KIND_IDS`; same rule for `render_data_structure` / `render_algorithm_trace` and their registries. Quoted values inside a spec shape (`"sync|async|reply"`, `"alt|opt|..."`) are not kind names.
- G3. Every backticked field name (`[a-z][A-Za-z]*`, also dotted `draw.shape`, each segment checked) is a key of some tool input schema, of the Graph IR schema (with `draw`), or of a kind schema (including the sequence schemas); else it is in one short allowlist in the test, each entry with a reason (result keys such as `truncated`, `unresolved`, `render.status`, `checks`; codes such as `INVALID_INPUT`). Exempt: tool names (G1), kind names (G2), catalog ids, data-structure and trace kinds, enum values of the schemas, and quoted words that are values in a shape; keys inside backticked JSON shapes are checked. Hand-written errors that are not zod `unrecognized_keys` (canvas patch ops: `a key of <kind>`, hint `unknown key`) keep their text and are not part of section 1.
- G4. Policy text: no file asks for `diagram_catalog` and `validate_diagram` before every render; `graph-ir.md` does not say "check it first"; the skill says render directly and `validate_diagram` only checks without drawing.
- G5. No outdated claims: no "every node as a labelled box", no "horizontal `bar`", no "PNG shows names only".
- G6. Commands other than `diagram.md` are one hand-off line after the front matter (still contain `$ARGUMENTS`, still pass `test/e2e/plugin.e2e.test.ts`).
- G7. The skill stays under 9,000 bytes and keeps the four example shapes (`test/explicit-use/skill-and-evals.test.ts`); `scripts/docs/prompts/page-writer.md` embeds the new skill text and hash.
- G8. The skill's `"sequence"` line names frames: it contains `frame`, `else` and `note` (all checked by G3 against the sequence schemas).
