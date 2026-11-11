# `analyze_calls` (M7b)

Builds a static, name-based call graph of a directory (read-only, inside the configured read roots) for TypeScript/JavaScript (`ts tsx mts cts js jsx mjs cjs`), Python (`py`) and Java (`java`), and writes it as a Graph IR (`docs/knowledge/ir-schema.md`) into the output directory. Optionally renders it. There is no type inference: a call resolves only through the rules below; everything else is an unresolved sink with exactly one reason code. Precision is favored over recall.

## Input

`{ path?: string ("."), mode?: "all"|"forward"|"reverse" ("all"), entry?: string, depth?: int 1..20 (3), maxDepth?: int 1..64 (32), respectGitignore?: boolean (true), externals?: boolean (true), unresolved?: boolean (true), maxNodes?: int 10..50000 (5000), inline?: boolean (false), name?: /^[A-Za-z0-9._-]{1,48}$/, render?: boolean (false), engine?: "auto"|"graphviz"|"elk", format?: "svg"|"png"|"both" ("both"), theme?: "light"|"dark", rankdir?: "TB"|"LR"|"BT"|"RL" ("LR"), highlightCycles?: boolean (true), renderExternals?: boolean (false), renderUnresolved?: boolean (false), preview?: boolean (true) }`.

`forward` and `reverse` require `entry` (error `INVALID_INPUT`, `path: "entry"` otherwise). `maxDepth` is the directory depth of the walk; `depth` is the number of call hops shown from the entry.

## Discovery

The shared rules of `analyze_imports` apply: `.gitignore` honored, `.git` skipped, secrets, symlinks and special files skipped and only counted, hostile names counted, vendored directories (`node_modules`, `bower_components`, `__pycache__`, `site-packages`, `.venv`, `venv`, `.tox`, `.mypy_cache`, `.pytest_cache`, `.ruff_cache`, `.gradle`) never entered, the file and time caps truncate and report. Source files whose path is longer than 480 characters or starts with `ext:` or `unresolved:` are not analyzed (`files.skipped.longPath`, `reservedName`). Files over `limits.maxFileBytes` are not read (`files.skipped.tooLarge`), binary files are not parsed (`binary`). Files with syntax errors are still analyzed from the recovered tree (`files.syntaxErrors`).

## What is a function node

- **function**: a top-level function declaration; a top-level `const f = (...) => ...` or function expression (TypeScript/JavaScript); `exports.f = function/arrow` at module level; a module-level `def` (Python, also inside `if`/`try` blocks at module level); a default-exported anonymous function (`default`).
- **method**: a function declared in a class, interface or object-shape type; a class field holding an arrow function or function expression (TypeScript/JavaScript); an abstract or interface method (no body, `attrs.abstract: true`).
- **constructor**: `constructor` (TS/JS), `__init__` (Python), a Java constructor. A class whose field initializers or static blocks contain calls but declares no constructor gets a synthetic constructor node that owns those calls.
- **class** (kind `class`): created only as the target of a construction (`new T()`, `T()`, `super(...)`) when `T` is an analyzed class that declares no constructor.
- **module** (kind `module`, label `(module)`): code outside any function (script top level, class bodies without a constructor context, Python top level). Created only when that code makes a call that is drawn.
- A class method whose name is computed or a string literal is a method named `[computed]`.
- Nested functions, lambdas, arrow functions (also `const g = () => ...`) inside a function, local classes and anonymous classes (and their methods) are not nodes: their calls belong to the enclosing function; their method names count as nested for bare calls inside that function. Calls to a nested function by name are counted in `summary.callSites.skipped.nested` and are not edges.

## Graph IR produced

- **Node ids**: `fn:<path>#<qualified name>` (`<path>` relative to the analyzed root, `/`-separated; the qualified name is `Class.method`, `Outer.Inner.method` or just the function name). Overloads and duplicates in one file get the parameter count appended (`Main.go(1)`), then `#2`, `#3` if still equal. The class node of a constructor-less class is `ctor:<path>#<ClassName>` (a separate prefix: a function and a class may share a name), the module node `fn:<path>#(module)`. Ids are unique: where cutting or escaping would make two equal, `~2`, `~3` is appended. Ids longer than 500 characters are cut and end in `~<8 hex>`. `label` = the qualified name. `kind`: `function`, `method`, `constructor`, `class`, `module`. `attrs`: `file`, `line` (declaration line, not for modules), `language` (`TypeScript`, `JavaScript`, `Python`, `Java`; `.js` files are `JavaScript`), `static: true`, `abstract: true`, `hasMore: true` (forward/reverse only: the node is on the depth boundary and has further edges not shown).
- **External packages**: `id: "ext:<package>"`, `kind: "external"`, `unresolved: true`, `reason: "external-package"`. Package names follow `analyze_imports` (`lodash/fp` is `ext:lodash`, `ext:node:fs`, Python top-level name, Java `jdk` or the first two package segments).
- **Unresolved sinks**: `id: "unresolved:<reason>:<name>"`, `kind: "unresolved"`, `label: "?<name>"` (`(computed)` when there is no name), `unresolved: true`, `reason` = the reason code. One sink per (reason, callee name): all callers share it.
- **Groups**: `file:<path>` (label = path) for every file holding a node; `class:<path>#<qualified type name>` for classes holding a method node, nested in the outer class's group (or the file group; nesting is capped at 30 levels). More than 20,000 groups: class groups are dropped (their nodes join the file group); more than 20,000 files: no groups; `truncated` contains `groups`.
- **Edges**: `kind: "call"`, one per (caller node, target node) pair. `attrs`: `count` (call sites merged), `line` (smallest line), `callee` (callee name, unresolved edges only, when known). Edges to external and unresolved nodes have `unresolved: true` and `reason`. `meta`: `{ mode, entry?, depth? }`; `provenance: { analyzer: "calls", version: "0.1.0" }`. Nodes are sorted by id, edges by (source, target), groups by depth then id. Output always passes `GraphSchema`.
- Self calls (recursion) are edges from a node to itself.

## Call sites and resolution

A call site is a call expression (Python `super()` is not one: it only supplies the receiver of `super().m()`): `f(x)`, `a.b.f(x)`, `new T(x)`, `super(x)`, `super.m(x)`, Java `m(x)`, `a.m(x)`, `new T().m()`, Python `T(x)`. Decorators, type positions, `this(...)` constructor chaining and `require(...)` are not call sites. Property reads (`self.p`) are not calls.

A **parameter, loop variable, catch variable, lambda parameter or local variable** shadows every outer name: a bare call to it is unresolved (`computed-callee`) and a member call on an untyped one is `dynamic-receiver`, even when a module-level variable or function has that name. Module-level variables are visible inside the functions of the same file only.

Resolution order for a **bare call** `f()`: (Java) methods of the enclosing class, its outer classes and their ancestors, then static imports; (all) a declaration or import binding named `f` visible in the file (top-level declaration, `import {f}`, `from m import f`, `import * as ns` is not callable); if it names a class, the call is a construction (the constructor chosen by argument count, else the class node); builtins and globals (`console`, `Math`, `print`, `len`, `String`, ...) are skipped (counted); otherwise `not-found`.

A **member call** `recv.m()` resolves the receiver first: `this`/`self`/`cls` is the enclosing class; `super` is its base classes; a local variable, parameter or field with an explicit type annotation (`x: Repo`, `Repo x`, `x = new Repo()`, Python `x = Repo()` and annotated `self.x`) is that type (unions with `null`/`undefined`/`None` and `Optional[T]` count as `T`; arrays, primitives and `any` do not); a name that is a class, module or import binding is a static or module-qualified call (`ns.f()`, `Util.helper()`, `mod.f()`, `pkg.sub.f()` with Python dotted imports); field chains (`this.repo.save()`, `this.a.b.m()`) follow declared field types (also fields assigned from a typed parameter or `new T()` in a method). The method is then looked up on the type and its ancestors (`extends`, then `implements`, breadth first); the nearest type declaring it wins; overloads are chosen by argument count. A receiver that is a cast (`(x as Foo).m()`, `((Foo) o).m()`) or a construction (`new Foo().m()`) uses that type. Lookup that reaches a base class outside the analyzed files gives the external package of that base (`ext`), not `not-found`; this holds for bare Java calls too. `super(...)` and `super.m()` use the `extends` class only, never an implemented interface.

**Reason codes** (exactly one per unresolved sink; texts are fixed):

| code               | meaning                                                                                              |
| ------------------ | ---------------------------------------------------------------------------------------------------- |
| `dynamic-receiver` | method called on a value whose type is not statically known (no annotation or constructor in scope)  |
| `computed-callee`  | the callee is computed at run time (subscript, call result such as `f()()`, other expression)        |
| `external-package` | the callee is declared in a package that is not part of the analyzed files                           |
| `ambiguous`        | more than one declaration matches by name and argument count (edge attr `candidates` is not emitted) |
| `not-found`        | no declaration with this name was found in the analyzed files                                        |

Counted but not drawn (`summary.callSites.skipped`): `builtin` (language globals and standard-library names; a name declared or imported in the analyzed code is never a builtin), `nested` (calls to a function nested in the caller), `selfCtor` (`super(...)` where the base is unknown and not external).

Known limits (these are `dynamic-receiver` or `not-found`, never silently resolved): untyped receivers, return-type inference (`a.b().c()`), callbacks and higher-order calls, reflection, `eval`, decorators, monkey patching, dependency injection containers, method values (`const f = obj.m; f()`), Python duck typing, overloads that differ only by type, generic method dispatch, inherited members of external bases, `exports` aliasing (`export { a as b }` is resolved by the original name).

## Modes and entry

- `all`: every resolved and unresolved call; functions that make and receive no calls are still nodes.
- `forward`: the entry and everything reachable by resolved calls within `depth` hops; all outgoing edges of expanded nodes are kept (including external and unresolved ones); nodes on the boundary that have outgoing edges beyond it carry `attrs.hasMore`.
- `reverse`: the entry and its callers up to `depth` hops (resolved edges only; sinks never call).
- `entry` is matched against, in order: the full node id without the `fn:` prefix (`src/a.ts#Svc.run`), the qualified name (`Svc.run`; a class name means its constructors, or the class node), the plain function name. More than one match is `INVALID_INPUT` (`path: "entry"`, the hint lists up to 20 candidates as `<path>#<name>`); no match is `INVALID_INPUT` with example names. `summary.entry` = `{ id, count }` (`id` is the node id of the first entry; a class with several constructors gives `count` greater than 1 and all of them are entries; two different classes with that name are ambiguous).

## Output (structured)

`{ root, summary, files, graphFile: { name, path, bytes }, graph?, truncated, render?, durationMs }`.

- `summary`: `nodes`, `edges`, `functions` (function-like nodes kept), `files` (analyzed), `callSites: { total, resolved, external, unresolved, skipped: { builtin, nested, selfCtor } }` (all call sites seen, whatever the mode and `externals`/`unresolved` flags), `unresolved: { nodes, edges, byReason }` (`byReason` counts call sites per reason, including `external-package`), `externals` (ext nodes), `byLanguage` (function-like nodes per language), `entry?`. `summary.parseErrors` (`{ count, byStatus, files }`: files that did not parse cleanly, by status, and up to 20 relative paths). Top-level `warnings` (only when non-empty) carries fixed-text lines about them.
- `files`: `{ discovered, sources, analyzed, syntaxErrors, skipped: { ignored, secret, symlink, special, binary, tooLarge, unreadable, hostileName, vendored, longPath, reservedName } }`.
- `graphFile`: saved as `[<name>-]calls-<12 hex sha256 of the IR text>.json`. `graph` only when `inline` and at most 300 nodes plus edges.
- `truncated` values: the walker's (`maxDepth`, `maxFiles`, `maxDirs`, `timeout`, `gitignore`), `timeout`, `parseTimeout`, `resolveTimeout` (resolution hit the deadline: the remaining call sites are missing), `nodes` / `edges` (cap: the most connected internal nodes are kept, sinks dropped first), `groups`, `perFileCaps` (a file had more than 20,000 functions, 5,000 types, 100,000 calls or 5,000 bindings), `memoryGuard` (a backstop at 4 times the caps below while files are still arriving), `callSiteCap` (the run kept at most 1,500,000 call sites: later files in sorted path order lost their calls), `declarationCap` (at most 300,000 functions or 100,000 types: later files lost all symbols), `fileWalkLimit` (a file's symbol walk hit its time or node cap), `renderTimeout`.
- `externals: false` omits `ext:` nodes and their edges, `unresolved: false` omits sink nodes and their edges; both are still counted in `summary.callSites` and `summary.unresolved.byReason`.
- `render` (when requested): `{ status: "rendered"|"skipped", reason?, cycles, highlighted: { nodes, edges }, shown: { nodes, edges }, engine?, files?, stats?, preview? }` plus an MCP `image` block. External and unresolved nodes are hidden unless `renderExternals` / `renderUnresolved`. A graph over the Graphviz render caps (1,000 nodes / 2,000 edges) is not drawn (`status: "skipped"` with a reason suggesting `forward`/`reverse`; the IR is still saved). Recursion cycles carry `attrs.highlight` in the rendered graph (not in the saved IR).

## Errors

`PATH_DENIED` (outside roots, secret path), `NOT_FOUND`, `INVALID_INPUT` (not a directory, missing/unknown/ambiguous entry), `TIMEOUT`, `INTERNAL`. Size limits are never errors: truncation is reported. Determinism: the same tree gives byte-identical IR and file names.

- Readable renders: `detail: "readable"` (default) collapses past 60 nodes with counts on the lines and adds a title, takeaway, legend and notes; `detail: "full"` draws as before. Contract: `docs/knowledge/spec/readable-code-graphs.md`.
