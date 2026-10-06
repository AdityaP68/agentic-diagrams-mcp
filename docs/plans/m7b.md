# M7b plan: call-graph and type analyzers

Scope (brief section 6, M7, parser half): `analyze_calls` and `analyze_types`, built on the M4 tree-sitter worker infrastructure (`src/parse/`). No new dependencies (the TypeScript, TSX, JavaScript, Python and Java grammars are already vendored through `@vscode/tree-sitter-wasm`). Out of scope: data-lineage, requirements-traceability and petri-net (no plan, no owner demand; they stay `planned` in v1), full type inference, other languages.

Estimate (output tokens plus helper-subagent tokens): about 420k. STOP and report at 1.4x = 590k. Helper subagents (test-writers, reviewer) are added to the running total before any new spawn. Delivery order if the budget tightens: shared extractor, `analyze_types`, `analyze_calls`, React components last (stretch).

## Layout (seams: `docs/PARALLEL.md`)

- `src/tools/m7b.ts` registers both tools; `src/catalog-status/m7b.ts` lists the catalog ids (`call-graph`, `class-diagram`; `react-component-tree` only if the stretch lands).
- `src/parse/symbols.ts`: second extractor next to `extract.ts` (declarations, members, call sites; pure, worker-safe). `src/parse/worker.ts` and `types.ts` gain a job kind (`imports` | `symbols`); existing import behavior and goldens must not change.
- `src/calls/` (index builder, resolver, entry/reverse queries, IR) and `src/types/` (declaration model, relations, IR). Both reuse M4 `discover`, the import resolvers (to bind imported names to files) and the Sandbox read path.
- Contracts: `docs/knowledge/spec/analyze_calls.md`, `analyze_types.md`; quirks in `docs/knowledge/engine-notes/m7b.md`.
- Tests: `test/m7b/*` (own), black-box ground truth from the specs (one Sonnet test-writer per tool, capped at 60 tests each), `test/e2e/analyze-calls.e2e.test.ts`, `analyze-types.e2e.test.ts`, goldens `test/golden/m7b.*` (`.txt`).

## Decisions (made on the owner's behalf)

1. **Static, name-based resolution, honest about limits.** No type inference. A call resolves only through: same-scope or same-file declaration, `this`/`self`/`super` inside a class (including inherited methods found through resolved `extends`), a binding created by an import that the M4 resolver maps to a file, or a unique-by-name static method/constructor call on a class declared in the analyzed set. Everything else is an edge to an `unresolved` node with exactly one reason code: `dynamic-receiver` (method on a value of unknown type), `computed-callee`, `external-package`, `ambiguous` (more than one candidate; the count is an attr, candidates are not guessed), `not-found`, `dynamic-import`.
2. **Edge direction:** caller (`source`) to callee (`target`), kind `call`; attrs `count` (call sites merged) and `line` of the first site. Types: subclass to superclass (`extends`), class to interface (`implements`), owner to field type (`association` only; composition vs aggregation needs ownership analysis and is not inferred), and `uses` edges for parameter and return types, which are off by default (`includeSignatureTypes`).
3. **Node ids** `fn:<path>#<qualified.name>` and `type:<path>#<Name>` (hostile characters escaped as `\u{hex}`, long ids hashed as in M7a). Groups are files, then classes for methods. Names only; no source text, no default values, no string literals, no comments in labels or attrs. Type annotations are shown only when they are plain identifier chains (generic arguments and unions are cut to the first 200 chars of identifiers and punctuation, otherwise reported as `complex`).
4. **Query modes for calls:** `mode: "all" | "forward" | "reverse"` with `entry` (qualified name or `path#name`), `depth` (default 3, max 20), `maxNodes`. Unknown or ambiguous entry gives a structured error listing at most 20 candidates. Cycles are shown, never expanded twice.
5. **Types:** classes, interfaces, enums, type aliases of object shape (TS), Python classes (bases, class-level annotated fields, methods, `@dataclass`/`Protocol` markers by name), Java classes/interfaces/enums/records. Members: name, visibility, static/abstract flags, annotated type (see 3). `memberLimit` per type (default 40) with a `+N more` marker and a `truncated` count. Output feeds `render_graph` (UML-style record nodes) and `export_mermaid` classDiagram without new renderer code; if the existing renderers cannot draw member lists, add a custom renderer under `src/render/custom/m7b.ts` (flagged in the T1 benchmark task).
6. **Pipeline:** discover through the Sandbox, bytes to workers (killable, per-file and overall deadlines, global slot limit), main-thread resolution with its own deadline slice (lessons from M4: every stage has a deadline, memoize resolutions). Partial results are reported (`partial`, `skipped` by reason), never silent.
7. **Secrets and caps:** secret-policy files skipped and counted; vendored directories filtered as in M4; caps `maxFiles` 5,000, per-file 1 MiB parse cap, 200,000 call sites kept per run (rest counted in `truncated`), IR caps from the schema. Syntax-error files are still analyzed from the recovered tree and flagged `parseErrors`.
8. **React component tree (stretch):** only for `.tsx`/`.jsx`: components are capitalized function or class declarations returning JSX; edges are JSX usage of another resolved component (`kind: "renders"`). Out if T6 runs past 80% of budget.

## Tasks

| ID     | Task                                                                                      | Est |
| ------ | ----------------------------------------------------------------------------------------- | --- |
| M7b-T1 | Plan; benchmark parser/resolver bombs (deep nesting, 200k call sites, huge classes)       | 15k |
| M7b-T2 | Specs (2), ground-truth fixtures per language with hand-checked expected IR               | 40k |
| M7b-T3 | `src/parse/symbols.ts` + worker job kind, imports behavior unchanged                      | 50k |
| M7b-T4 | `analyze_types`: model, relations, IR, summary, render path                               | 55k |
| M7b-T5 | `analyze_calls`: index, resolver, modes, unresolved reasons, IR                           | 75k |
| M7b-T6 | React component tree (stretch)                                                            | 25k |
| M7b-T7 | Own tests: fixtures, hostile inputs, determinism, goldens, e2e, sandbox-exec run          | 50k |
| M7b-T8 | Test-writer subagents (one per tool, black box), triage                                   | 70k |
| M7b-T9 | Pre-review checklist, INDEPENDENT Opus reviewer before merge, fixes with regression tests | 40k |

## Assumptions and risks

- Resolution quality is the main product risk: precision is favored over recall, and every skipped call is visible as `unresolved`. The spec states what each reason means so users can judge coverage.
- Python and Java call resolution is weaker than TypeScript (dynamic typing, overloads); the spec lists supported patterns per language and the fixtures cover exactly those.
- Worker protocol change touches shared parse code: M4 tests and goldens are the guard; any golden change needs a `snapshots:update` reason.
- Rendering is delegated to `renderGraph` (caps apply and are reported; the saved IR is never discarded when a render hits a cap).

## Deviations from the approved plan (recorded during the build)

- Receivers resolve through **explicit declared types** (annotations, `new T()`, typed parameters and fields), not only unique-by-name statics: this is name-based, not inference, and gives Java and TypeScript useful recall. Python `x = T()` counts as a constructed type when `T` resolves to a class.
- One shared extractor (`src/parse/symbols.ts`) and one shared index (`src/symbols/`) serve both tools; `src/calls/` and `src/types/` hold the builders. A `mode: "symbols"` job was added to the M4 parse worker (the default `imports` path is unchanged).
- `analyze_types` writes a Mermaid `classDiagram` (`mermaid: true`) because Graphviz/ELK boxes show the type name only; member lists live in the IR attrs (`field:`/`method:` keys that `export_mermaid` reads).
- Whole-run symbol budgets (`TOTAL_CAPS`) were added after the adversarial benchmark: 1.5M call sites, 300k functions, 100k types.
- The React component tree (T6, stretch) is **not** built: the extractor already records JSX usage (`FileSymbols.jsx`) so `react-component-tree` can be added later without parser changes. It stays `planned`.
