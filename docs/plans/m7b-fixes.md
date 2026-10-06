# M7b: review and black-box findings still to fix (stopped at the 1.4x budget line)

State: code and tests committed except the findings below. `test/m7b/bb-calls.test.ts` (55 tests) and `bb-types.test.ts` (45 tests) are the black-box suites; `npm run test:unit -- test/m7b` shows what still fails (the fixes already applied: multi-constructor class entry, Java bare call to an external base, const-bound arrows counted as nested, Python `super()` not a call, `summary.entry.id` is a node id). No `m7b` tag until all HIGH items are fixed and the gate is green.

Budget at the stop: main output 215k plus helpers 395k reported = about 610k against a 420k estimate (1.4x = 588k). Estimated remaining: about 120k for the list below.

## HIGH (independent Opus review, all reproduced)

- H1 `TOTAL_CAPS` applied in worker completion order, so output is nondeterministic once a cap is hit: apply `capTotals` after all parses, in sorted file order (`src/symbols/load.ts`).
- H2 `uniqueIds` is quadratic for thousands of duplicate names (20,000 `def f()` took 96 s): keep a per-id suffix counter (`src/symbols/index.ts`).
- H3 class-node ids (`fn:<rel>#<Type>`) collide with function ids (`function Foo` plus `class Foo`; Java method `Inner` plus nested class `Inner`): use a distinct prefix (`ctor:`), add a final uniqueness guard, update spec, goldens and `test/helpers/m7b.ts` `short()`.
- H4 more than 20,000 groups gives an invalid IR: when groups would exceed the cap, drop class groups (nodes go to the file group) or all groups, and report `truncated: groups` (`src/calls/build.ts`).
- H5 `queue.push(...b.types)` / `externals.push(...)` with 200,000 bases overflows the stack: loop instead and cap bases/impls/marks/reexports/nested per type or file in the extractor.
- H6 file text reaches ids, labels and attrs: `nameOf` on member expressions keeps comments (`new a /* X */ . B()`, `extends ns /* X */ . Base`, decorators `@registry["KEY"]`, `@(deco # c)`), Python `Annotated[str, "secret"]`, string annotations with spaces (`y: "some secret words"`), Java scoped types. Fix: a `dotted()` helper that rebuilds names from identifier children only (skip comments, reject anything else); keep only the first argument of `Annotated[...]`; Python string annotation content must be one identifier or dotted name; `cleanType` allows a space only next to punctuation or after a type keyword (`keyof`, `typeof`, `extends`, `readonly`, `infer`, `new`).

## MEDIUM

- M1 `CallResolver.localCache` is keyed `fn ?? null`: module-level locals of the first file are used for all files. Key by file index.
- M2/M3 untyped names must shadow: record untyped parameters, assignments, loop and `with`/comprehension targets, catch/lambda parameters as locals with no type; a bare call to a local or parameter is `computed-callee`; a member call on an untyped local is `dynamic-receiver` (even when a module-level typed local has that name).
- M4 `super()` must use `extends` only, never `implements` (interface as base): `ext` when the class extends an external base.
- M5 Java anonymous classes: fields must not become members of the enclosing type; field initializers belong to the enclosing function; their own method names are nested (skipped), `this.m()` inside them is a dynamic receiver.
- M6 local classes inside functions (TS/JS and Java) must not be nodes (spec says so; also found by the types writer).
- M7 computed or string-named class methods must not attribute their calls to the constructor: create a method named `[computed]`.
- M8 `List<Repo>`, `Array<Repo>`, `List[Repo]` fields must give `association` (collect every type name in the field type, not only the receiver type) (`src/types/build.ts`).
- M10 ambiguous-entry hint for class keys (`c:` keys) lists unrelated functions.

## From the black-box writers (tool disagrees with the spec)

- TypeScript decorators are not recorded in `marks` (`@Injectable() class Z`): read `decorator` children of class declarations and of the export statement that wraps them.
- A mapped type alias (`type M = { [K in 'a']: number }`) becomes a node: only skip when the object type contains an index/mapped member, or recognize `mapped_type_clause`.
- Java wildcard-import clash (`import p1.*; import p2.*;` both declare `Dup`) must be `ambiguous`, not the first match.
- Class names of about 241 characters or more silently disappear (no node, no `truncated`): find the cut (probably `nameOf` limit 200 reached by a longer name) and report instead of dropping, or truncate the label with an ellipsis and keep a hash-suffixed id.
- Java: a simple name that is neither declared, imported, nor in `java.lang` should be `unresolved:not-found`, not `ext:jdk`: restrict the `jdk` rule to the `JAVA_LANG` list.
- Spec gaps to write into the specs: Java interface constants (`int MAX = 1;`) are not fields; Python `self.x = param` takes the parameter's annotated type; Mermaid file hash differs from the IR hash; Python `super()` is not a call site; `entry` for a multi-constructor class matches all constructors; `summary.entry.id` is a node id.

## LOW

- `fitId` can split a surrogate pair (cut by code points); `fn.nested.includes` per call (use a Set); `types/build.ts` filters all functions per type (index by owner); pending-constructor calls fall to `(module)` when the function cap is hit (drop them); member key collisions after the 120-character cut still count against the budget; no per-file cap on reexports/nested/marks/bases.

## Missing hostile tests to add with the fixes

Determinism at the caps (many equal-size files, repeated runs); thousands of duplicate names; function and class with one name; more than 20,000 class groups; 100k bases; comments inside member expressions, decorators with subscripts, `Annotated`, spaced string annotations (assert no comment or string text in the saved JSON); shadowing cases; two files with module-level code; `super()` with external base plus analyzed interface; anonymous and local classes; computed method names; surrogate cut at the id limit.
