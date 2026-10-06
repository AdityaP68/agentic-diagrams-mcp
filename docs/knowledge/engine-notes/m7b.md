# Engine notes: M7b (analyze_calls, analyze_types)

## Architecture

- One extractor serves both tools: `src/parse/symbols.ts` runs in the M4 parse workers (job `mode: "symbols"`, default `imports` leaves M4 behavior and goldens untouched). It walks the tree-sitter tree with an explicit stack (no recursion over syntax depth), checks a 4 s deadline every 1,024 steps and a 3M step cap, and returns plain data: `types`, `fns`, `calls`, `bindings`, `reexports`, `jsx`, typed `locals`.
- Resolution is on the main thread: `src/symbols/index.ts` (`SymbolIndex`: qualified names, unique ids, binding resolution through the M4 `JsResolver` / `PyResolver`, Java through its own FQN index, hierarchy walk) and `src/calls/resolve.ts` (the call rules). Types: `src/types/build.ts`. Graph builders are pure and deterministic.
- Whole-run budgets on retained symbols (`TOTAL_CAPS` in `src/symbols/load.ts`): 1.5M call sites, 300k functions, 100k types; beyond them a file's symbols are dropped and `callSiteCap` / `declarationCap` is reported. Per-file caps: 5,000 types, 20,000 functions, 100,000 calls, 5,000 bindings, 400 members per type, 16 parameters.

## Tree-sitter node shapes used (grammar versions in `@vscode/tree-sitter-wasm`)

- TS/JS: `call_expression.function` (`identifier`, `member_expression{object,property}`, `subscript_expression`, `super`), `new_expression.constructor`, class members `method_definition`, `public_field_definition` (TS) / `field_definition` (JS, name in field `property`), `abstract_method_signature`, `method_signature`/`property_signature` in interfaces and object types, `enum_body` with bare `property_identifier` children, `accessibility_modifier` and anonymous `static`/`readonly` tokens, parameter properties are `required_parameter` with an `accessibility_modifier`. A `.ts` file does not parse JSX (use `.tsx`); `class_heritage` holds `extends_clause`/`implements_clause` in TS and a bare expression in JS. `namespace N {}` is `internal_module` (flattened by the generic descent).
- Python: `decorated_definition{decorator..., definition}`, `class_definition.superclasses` (`argument_list`, `keyword_argument` skipped), `typed_parameter` (identifier child, field `type`), `typed_default_parameter`, `assignment{left,type,right}`, `call.function` (`attribute{object,attribute}`), `import_from_statement.module_name` (`relative_import` includes the dots).
- Java: `method_invocation{object?,name,arguments}` (a missing `object` is a bare call), `field_access{object,field}`, `object_creation_expression{type,arguments,class_body?}` (anonymous classes), `explicit_constructor_invocation{constructor}`, `formal_parameter{type,name}`, modifiers are anonymous tokens inside `modifiers`, `enum_body > enum_constant` plus `enum_body_declarations`.
- Node ids (`node.id`) are unique within one tree and are used to carry decorator names from a `decorated_definition` to its definition.

## Resolution rules in short (full text in the specs)

- Receivers resolve through explicit declared types only: parameters, typed locals, `x = new T()` / `x = T()`, fields (declared, constructor parameter properties, `self.x = ...` / `this.x = ...` assignments in methods typed from `new T()` or a typed parameter). No return-type or flow inference. A local name declared twice with different types is unusable (reported as `dynamic-receiver`).
- Module-level typed locals are visible inside functions (Python scripts); function locals shadow them.
- Inheritance lookup is breadth first over `extends` then `implements`, depth bounded by 200 types; the nearest declaring type wins; overloads are picked by argument count and are `ambiguous` when still several.
- Field initializers and static blocks run in the class constructor (a synthetic constructor node is created lazily when the class declares none; real constructors declared later in the file take their place because synthetic resolution happens when the file is finished).
- `export * from`, `export { a as b } from` and Python `from m import a` re-imports are followed up to 8 hops with a seen-set (cycles end).

## Review hardening (independent review)

- Names that reach ids, labels or attrs are rebuilt from identifier tokens (`dotted()` in `src/parse/symbols.ts`): comments and expressions inside member expressions, decorators or scoped types are never copied. Type texts allow a space only next to punctuation or a type keyword; Python string annotations must be one dotted name; `Annotated[T, ...]` keeps `T`; `Literal[...]` is complex.
- Whole-run caps are applied in sorted file order after all parses (worker completion order must not change output); `memoryGuard` is the arrival-time backstop.
- Locals of every kind are recorded (typed or not) so untyped names shadow module-level typed ones; a bare call to a local is `computed-callee`.
- Class nodes use the `ctor:` id prefix; node ids are made unique at the end (`~n`); more than 20,000 groups flatten.
- Local and anonymous classes are not nodes (Java anonymous bodies record their method names as nested; `this` inside them is a dynamic receiver).

## Measurements (M1 MacBook, generated repos)

- 500 TypeScript files, 12,500 functions, 225,000 call sites: analyze_calls 2.0 s; analyze_types 1.3 s. 2,500 files / 1.1M call sites: 6.2 s (node cap applies). One class with 6,000 methods: well under 5 s. 3,000-deep nested calls and 500-segment receiver chains: no stack problems (explicit stack, chains over 5 segments are `dynamic-receiver`).

## Known limits and unverified risks

- Mermaid `classDiagram` text is checked by our structural validator, not by Mermaid (see `engine-notes/m8.md`); union field types (`Circle | null`) lose the `|` in Mermaid member lines (replaced with a space by the M8 sanitizer).
- `.js`/`.jsx` files with JSX parse with the plain JavaScript grammar (tree-sitter-javascript handles JSX); `.ts` files do not.
- Python `__all__`, conditional imports and star-import chains beyond 8 hops are not followed; Java reflection, lambdas as method values and generic bounds are not resolved.
