# `analyze_types` (M7b)

Builds a class/interface diagram of a directory (read-only, inside the configured read roots) for TypeScript/JavaScript (`ts tsx mts cts js jsx mjs cjs`), Python (`py`) and Java (`java`), and writes it as a Graph IR (`docs/knowledge/ir-schema.md`) into the output directory. The member attrs have the shape `export_mermaid` reads for `class-diagram`; `mermaid: true` writes that Mermaid source too. Optionally renders boxes.

## Input

`{ path?: string ("."), maxDepth?: int 1..64 (32), respectGitignore?: boolean (true), memberLimit?: int 0..200 (40), includeSignatureTypes?: boolean (false), associations?: boolean (true), externals?: boolean (true), unresolved?: boolean (true), maxNodes?: int 10..50000 (5000), groupBy?: "folder"|"file" ("folder"), mermaid?: boolean (false), inline?: boolean (false), name?: /^[A-Za-z0-9._-]{1,48}$/, render?: boolean (false), engine?: "auto"|"graphviz"|"elk", format?: "svg"|"png"|"both" ("both"), theme?: "light"|"dark", rankdir?: "TB"|"LR"|"BT"|"RL" ("BT"), renderExternals?: boolean (false), renderUnresolved?: boolean (false), preview?: boolean (true) }`.

## Discovery

Identical to `analyze_calls` (shared walker rules, vendored directories, path-length and reserved-name rules, size cap, binary files, syntax-error tolerance).

## What is a type node

| language      | declarations that become nodes                                                                                                      | `attrs.declaredKind`                   |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| TypeScript/JS | `class` (abstract classes too), `interface`, `enum`, `type X = { ... }` (object-shape aliases only; unions, mapped types skipped)   | `class`, `interface`, `enum`, `type`   |
| Python        | `class`; a class with a `Protocol` base is `protocol`, one with an `Enum`/`IntEnum`/`StrEnum`/`Flag` base is `enum`                 | `class`, `protocol`, `enum`            |
| Java          | `class`, `interface`, `@interface`, `enum`, `record`; nested and inner types are nodes too (`attrs.outer` names the enclosing type) | `class`, `interface`, `enum`, `record` |

Anonymous classes, local classes inside functions (TypeScript, JavaScript, Java) and class expressions are not nodes, and their fields and methods are not members of the enclosing type. Mapped types (`type M = { [K in U]: T }`) are not nodes. Declaration names over 200 characters are cut with an ellipsis (counted as `truncated: perFileCaps`), never dropped. Namespaces (`namespace N { class C {} }`) are flattened: `C` is a top-level node.

## Graph IR produced

- **Node ids**: `type:<path>#<qualified name>` (`Outer.Inner` for nested types; duplicates in one file get `#2`, `#3`; ids over 500 characters are cut and end in `~<8 hex>`). `label` = qualified name. `kind` (what `export_mermaid` reads): `class`, `abstract` (abstract class), `interface` (interfaces, Python protocols, TypeScript object aliases), `enum`; records are `class`. `group` = see Groups below. `attrs`: `file`, `line`, `language`, `declaredKind`, `outer?`, `marks?` (sorted unique decorator/annotation names, comma separated: `dataclass`; TypeScript `@D() export class C` counts; names are rebuilt from identifiers, never copied from expressions), `membersTruncated?` (count of members beyond `memberLimit`), and the members below.
- **Members as attrs**: fields first, then methods, each in declaration order, at most `memberLimit` in total. `field:<vis><name>` = declared type (empty string when none; `(complex)` types are written empty), `method:<vis><name>(<params>)` = return type (empty when none). `<vis>` is `+` public, `-` private, `#` protected, `~` Java package-private. Parameters are `name` or `name: Type`, at most 6 then `, …`. TypeScript constructor parameter properties (`constructor(private repo: Repo)`) are fields. Python instance attributes assigned from `self.x = ...` in methods are fields (`+x`; names starting `_` are `#`, `__` are `-`); class-level assignments are fields; Python methods omit `self`/`cls`. Enum constants are `field:+NAME` with an empty type; Java interface constants are `field:+NAME` with their declared type. Python `self.x = param` takes the annotated type of the parameter. Record components are private fields. Constructors are methods named `constructor`, `__init__` or the class name. Types shown are cleaned references (identifiers, dots, generics, unions); anything else (object literals, function types, string literal types) is dropped from the type text. Values (initializers, defaults, string literals) never appear.
- **Edges**: sorted by (source, target, kind).
  - `extends`: subclass to superclass, interface to the interfaces it extends (TypeScript, Java), Python bases. `implements`: class to implemented interface. Source is always the subtype (what `export_mermaid` expects).
  - `association`: from a type to every analyzed type named anywhere in one of its fields' declared types (`Repo`, `Repo | null`, `Optional[Repo]`, `List<Repo>`, `Array<Repo>`, `Repo[]`, `List[Repo]`); `attrs.via` = the first field name (sorted), `attrs.count` when several fields.
  - With `associations: false` no `association` edges are emitted (inheritance and implementation only).
  - `uses` (only with `includeSignatureTypes`): from a type to an analyzed type named by a parameter or return type of one of its methods; `attrs.via` = the first method name.
  - Self edges are not emitted.
  - A base that resolves to nothing analyzed: if the head name is bound to an external package (or is a Java `java.lang`-style simple name), an `ext` node; otherwise an `unresolved` node. Both carry `unresolved: true` and a `reason` on node and edge.
- **External nodes**: `id: "ext:<package>#<written name>"`, `kind: "external"`, `reason: "external-package"`. **Unresolved nodes**: `id: "unresolved:<reason>:<written name>"`, `kind: "unresolved"`, reasons `not-found` (the name is declared nowhere in the analyzed files and not imported from an external package) and `ambiguous` (more than one analyzed type has that name in scope).
- **Groups** (`groupBy`):
  - `"folder"` (default): one flat group per directory (relative to `path`) holding at least two kept type nodes, id `dir:<directory>`, label = the directory path (`org/acme/owner`), no `parent` (Java package paths would otherwise nest five deep). Type nodes in the analyzed directory itself, and the only type node of a directory, have no `group`. Groups are sorted by id.
  - `"file"`: one group per file holding a type node, id and label as before (`file:<path>`, label the file path), single-member groups kept. This is the v1 output, unchanged.
  - Membership is counted on the nodes kept after `maxNodes`; external and unresolved nodes never have a group.
- `meta: {}`, `provenance: { analyzer: "types", version: "0.1.0" }`. Output always passes `GraphSchema`.

## Reference resolution

A type name written as `Foo`, `ns.Foo` or `a.b.Foo` resolves like in `analyze_calls`: a top-level type of the same file, an import binding (`import {Foo} from './x'` through `export ... from` chains, `from .x import Foo`, Python dotted imports), then (Java) the file's own and nested types, single-type imports, same-package types, wildcard imports. Python and Java bases with generics or subscripts (`Base[T]`, `Base<T>`) resolve by the plain name.

## Output (structured)

`{ root, summary, files, graphFile, mermaid?, graph?, truncated, render?, durationMs }`.

- `summary`: `nodes`, `edges`, `types` (analyzed type nodes), `files`, `byKind` (by `declaredKind`), `byLanguage`, `edgesByKind`, `members: { fields, methods, dropped }`, `unresolved: { nodes, edges, byReason }` (`byReason` counts edges), `externals`, `parseErrors` (`{ count, byStatus, files }`: files that did not parse cleanly, by status, and up to 20 relative paths).
- `warnings` (top level, only when non-empty): fixed-text lines, for example that some files had syntax errors; no file text, no absolute paths.
- `files`: as in `analyze_calls`. `graphFile`: `[<name>-]types-<12 hex>.json`.
- `mermaid` (when requested): `{ path, bytes, validate: { ok }, warnings, truncated }`; the file is `[<name>-]types-<hash>.mmd`, the `class-diagram` export of the saved IR (direction TB), so Mermaid's own limits (50 members per class) apply.
- `truncated` values: the walker's, `timeout`, `parseTimeout`, `resolveTimeout`, `nodes`, `edges`, `members` (some type had members beyond the limit), `perFileCaps`, `declarationCap` (as in `analyze_calls`), `fileWalkLimit`, `renderTimeout`.
- `externals: false` / `unresolved: false` omit those nodes and edges from the IR (counted in `summary` only when kept: the summary describes the IR written).
- `render`: same shape and rules as `analyze_calls` (no cycle highlighting; nodes show the type name only, member lists live in the IR and the Mermaid file).

## Errors

`PATH_DENIED`, `NOT_FOUND`, `INVALID_INPUT` (not a directory), `TIMEOUT`, `INTERNAL`. Size limits are never errors: truncation is reported. Determinism: the same tree gives byte-identical IR and file names.

- Readable renders: `detail: "readable"` (default) collapses past 60 nodes with counts on the lines and adds a title, takeaway, legend and notes; `detail: "full"` draws as before. Contract: `docs/knowledge/spec/readable-code-graphs.md`.
