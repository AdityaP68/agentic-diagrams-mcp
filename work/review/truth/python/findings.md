# W4 analyzer truth: Python (flask, fastapi, djangoproject.com)

Written by the main thread from the helper's hand-back (the helper's own write was blocked by the harness). Data: `out/` (IR and driver results), `*_diff.json` (every disagreement), `sample_*.json` (hand-checked edges), `*_cmp.py`, `cases*.mjs`.

**Biggest caveat: path choice.** Pointing the analyzer at a package directory (`src/flask`, `fastapi/fastapi`) gives much worse results than pointing it at the parent (`flask/src`, the repo root). That is bug B1.

## Imports vs grimp (internal / external Jaccard)

| target | internal | external | note |
| --- | --- | --- | --- |
| flask, `src` | 0.98 | 0.86 | misses are `__future__`, dropped on purpose |
| flask, `src/flask` | 0.58 | 0.62 | B1 |
| fastapi, root | 0.88 | 0.98 | |
| fastapi, `fastapi/fastapi` | 0.20 | | B1 |
| djangoproject.com | 0.996 | 0.99 | |

- vs pydeps: ours is a strict subset (0.85, 0.72, 0.69); pydeps only adds parent-package edges.
- Namespace dirs without `__init__.py`: grimp and pydeps skip them, we do not.
- `typeOnly` on flask edges matches the AST/grimp expectation (24 of 24).
- Hand check: 149 of 150 edges correct (the wrong one is B2). Wall time 165 ms to 1.1 s.

## Calls (flask)

- 706 edges, 205 resolved internal; 289 of 1,176 call sites are `dynamic-receiver`.
- Jaccard 0.70 vs code2flow, 0.32 vs pyan3 (pyan3 over-links annotations, value references and decorators; code2flow guesses by method name).
- Hand check: 28 of 28 resolved or external edges correct. Recall of real internal calls roughly 75-80% (estimate, about 50 reference-only edges checked).
- Forward mode = BFS depth 3 over the all-graph.

## Types (flask / django vs pyreverse)

- Nodes 0.91 / 0.98; extends agree fully except `sansio` (ours right; pyreverse skips namespace packages).
- Associations differ by design: ours from annotations, pyreverse from assigned values.
- The trial's "extra" edges are the six `if TYPE_CHECKING` proxy classes in `flask/globals.py`: real; the trial truth function misses them.
- Hand check: 0 false edges in 100; 7 builtin bases (`Exception`, `dict`, `KeyError`...) are unresolved `not-found` (B7).

## Bugs (each fixture-sized)

- **B1 (high)**: a package dir given as the path is treated as the import root. `import json/typing/logging` resolve to sibling modules (44 false edges in flask); in fastapi all 97 `from fastapi.x` edges become `ext:fastapi`; in calls `import json as _json` becomes a self-edge in `flask/json/__init__.py`.
- **B2**: a folder named like a package (`docs_src/opentelemetry`) turns `opentelemetry` imports into "module not found" (119 edges in fastapi).
- **B3**: `@overload` stubs give `ambiguous` (`stream_with_context`, `locate_app`).
- **B4**: `super().__init__()` with an in-project base gives `not-found` (7 sites).
- **B5**: `self.config_class(...)` and similar class-attribute aliases give `not-found` (11 sites).
- **B6**: Django ForeignKey/M2M fields are not drawn (47 fields, 0 edges); pyreverse does not draw them either.
- **B7**: builtin bases get the wrong reason code.
- **B8**: no typing of locals from return annotations or `x = typed_param.attr`: the main recall lever.

Confidence: high on imports and types, medium on the calls recall number.

Spot-check items: `flask/json/__init__.py:135` with path `src/flask`; `fastapi/telemetry/_api.py:10`; `flask/helpers.py:51-63`; `flask/blueprints.py:32`.

Not done: calls on fastapi and django; peak memory; 4 grimp-only migration edges not opened; Django associations checked by name only.
