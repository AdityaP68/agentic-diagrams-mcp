# Code, data and infra diagrams (analyzers)

These diagrams are computed from files, never typed by hand: point the tool at a directory inside the allowed read roots. Every analyzer is read-only, respects `.gitignore`, skips secrets and symlinks, writes a Graph IR JSON (`graphFile` / `ir.path`) plus, when asked to render, an SVG/PNG (`render: true` for analyze_imports, analyze_calls and analyze_types; `render: "svg" | "png" | "both"` for the schema, infra, bpmn, openapi and git analyzers; `render: "tree" | "treemap" | "sunburst"` for analyze_filesystem). The saved IR can be filtered and queried with `query_graph` and `transform_graph` and drawn with `render_graph`. Anything that cannot be resolved statically is reported as `unresolved` with a reason, never dropped.

| catalog id                                                                        | tool and typical call                                                                                                                            |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `folder-tree`, `treemap`, `sunburst`                                              | `analyze_filesystem { path, render: "tree" or "treemap" or "sunburst", metric: "size" or "loc" or "count" }`                                     |
| `import-graph`                                                                    | `analyze_imports { path, render: true }` (cycles are highlighted; `externals: false` hides packages)                                             |
| `call-graph`                                                                      | `analyze_calls { path, mode: "all" or "forward" or "reverse", entry, depth }`; use forward or reverse with an entry for big code bases           |
| `class-diagram`                                                                   | `analyze_types { path, mermaid: true }` (writes Graph IR and Mermaid `classDiagram`)                                                             |
| `er-diagram`, `schema-dependency`                                                 | `analyze_schema { path, view: "er" or "dependency" }` on `.sql` files; `er` for tables and columns, `dependency` for creation order              |
| `openapi-endpoint-tree`                                                           | `analyze_openapi { path }` on an OpenAPI 3 YAML or JSON file                                                                                     |
| `helm-topology`, `k8s-topology`, `docker-compose`, `terraform-graph`, `ci-cd-dag` | `analyze_infra { path, kinds? }` (the file kinds are detected: compose, Kubernetes manifests, Helm charts, Terraform, GitHub Actions, GitLab CI) |
| `bpmn`, `swimlane`                                                                | `analyze_bpmn { path }` on a `.bpmn` file                                                                                                        |
| `git-graph`                                                                       | `analyze_git { path, maxCommits, authors: "name" or "hash" or "none" }` (history; author names are never emailed, `none` omits them)             |

Reading results: tool results return the file paths, summary counts (`unresolved.byReason`, `truncated`, `skipped`) and a small PNG, never the picture inline. When `truncated` is not empty, say so to the user and offer a narrower path, a smaller `depth`, or `transform_graph` (filter, collapse by folder, focus on a node and its neighbours).

Per-tool contracts: `docs/knowledge/spec/analyze_*.md`.
