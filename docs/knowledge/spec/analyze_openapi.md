# analyze_openapi

OpenAPI 3.x and Swagger 2.0 documents (JSON or YAML) to an endpoint-tree Graph IR. Common behavior: `analyze_common.md`. Remote references are NEVER fetched.

## Input

`{ path?, groupBy? ("prefix" | "tag", default "prefix"), groupDepth? (1..4, default 1), schemas? (true), respectGitignore?, render?, theme?, rankdir?, preview?, name? }`. Directory mode reads `*.json`, `*.yaml`, `*.yml` files whose first 4 KiB contains `openapi:` or `swagger:` (quoted or not, JSON or YAML) followed by a digit; the others are counted in `files.skipped.unclassified`, as are files that parse but whose root has neither key. A single file is parsed regardless of name. YAML is read with the core schema (no custom tags), alias expansion limit 100, at most 2000 documents (only the first is used), nesting depth 64; JSON with `JSON.parse` and the same depth limit. Versions accepted: `openapi` starting with `3.`, `swagger` equal to `2.0`; any other version is a parse error `UNSUPPORTED_VERSION` and the file is skipped.

## IR

Per spec file (scope = relative path) a group `group:spec:<file>` (label = file path) holds everything.

- Operation node: id `op:<file>:<METHOD>:<path>`, `kind: "operation"`, label `<METHOD> <path>` (`GET /pets/{id}`), attrs `method` (upper case), `path`, `operationId`, `tags` (comma-joined), `deprecated` (true when set), `responses` (number of response keys), `spec` (file). Methods: get, put, post, delete, options, head, patch, trace (case as in the spec: lower case keys). Operations of `x-` paths are skipped.
- Groups for `groupBy: "prefix"`: for k = 1..groupDepth the group `group:prefix:<file>:/seg1/.../segk` (label `/seg1/...`, parent = previous level or the spec group), created only for leading segments that contain no `{`; the operation belongs to the deepest such group (the spec group when the path starts with a parameter segment or is `/`). With `groupBy: "tag"`: group `group:tag:<file>:<tag>` (label = tag) for the operation's first tag, `(untagged)` when it has none.
- Schema node (when `schemas` is true): one per entry of `components.schemas` (3.x) or `definitions` (2.0): id `schema:<file>:<name>`, `kind: "schema"`, label name, group `group:schemas:<file>` (label `schemas`, parent = spec group), attrs `type` (when a string), `properties` (count, when `properties` is a map), `spec`.
- Edges (when `schemas` is true), deduplicated per (source, target, kind, label): `operation -> schema` with kind `parameter` (parameters, including path-level parameters), `request` (requestBody, or a Swagger 2 `in: body` parameter), `response` (label = status code or `default`); `schema -> schema` with kind `ref` (any `$ref` below the schema, including through `allOf`, `items`, `properties`, ...; self-references included).
- A `$ref` to a non-schema component (parameter, response, request body, header, path item) is followed transparently: the schemas found inside it are attributed to the referencing operation. A `$ref` into a schema's sub-pointer (`#/components/schemas/A/properties/b`) resolves to schema `A`. `example`, `examples`, `default`, `enum`, `const` and `x-*` subtrees are never searched for refs. Callbacks and webhooks are not followed.
- Path items that are themselves `$ref`s: a local pointer is followed; otherwise an unresolved node `op:<file>:ANY:<path>` (label `ANY <path>`) is created.

## Unresolved

Placeholder node: id `unresolved:ref:<file>:<ref text, credentials removed>`, `kind: "ref"`, label = ref text (at most 120 chars), group = spec group, attr `spec`; the edge to it is unresolved with the same reason.

- `remote-ref`: any `$ref` not starting with `#` (http(s) URL, `file:`, relative file such as `./owner.yaml#/X`).
- `missing-ref`: a local `$ref` whose JSON pointer does not exist (pointer decoding: percent-decoding then `~1`, `~0`).

## Summary fields

`groupBy`; `specs: [{ file, format: "openapi"|"swagger", version }]`; `paths` (path keys, excluding `x-`), `operations`, `schemas` (schema nodes), `methods` (`{ GET: n, ... }` sorted), `tags` (sorted distinct tag names), `remoteRefs` (number of `remote-ref` placeholder nodes), `missingRefs` (number of `missing-ref` placeholder nodes). `unsupported`: `callbacks` (operations having callbacks), `webhooks` (specs having webhooks). Parse errors: `UNSUPPORTED_VERSION`, `TOO_DEEP`, `JSON_PARSE_FAILED`, `ALIAS_LIMIT`, YAML codes (`BAD_INDENT`, `MISSING_CHAR`, ...).
