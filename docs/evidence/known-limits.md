# Known limits

## Not supported (listed by `diagram_catalog`)

- Illustration, logos, icons, photo-style art; pixel-accurate UI mockups; floor plans, maps/GIS, CAD, circuits, 3D, TikZ.
- Animation or video (step frames only); interactive pan/zoom (static output only).
- Editing or exporting draw.io, Visio or Lucidchart files; live database introspection (DDL files only); live profiling and flamegraphs.
- Graphs above about 2,000 nodes drawn in full (analyzers summarize, collapse or refuse the render; the saved IR is complete up to 50,000 nodes).
- Charts (v1.1) have no Mermaid form, no horizontal bars, no missing values, no dual axes or date axes; sunburst sectors under about 0.5 degrees cannot carry a label; a spec holds at most 20,000 values in all (the generic spec limit). Also unimplemented: `react-component-tree`, `package-dependency-tree`, `microfrontend-module-map`, `churn-heatmap`, `data-lineage`, `requirements-traceability`, `petri-net`, `request-path-trace`, `packet-layout`, `raci`, `stakeholder-map`, `value-chain`, `funnel`, `storyboard`.

## Honest limits of what is supported

- **Languages:** TypeScript/JavaScript, Python and Java only. Call and type analysis is static and name-based (no type inference): untyped receivers, return-type chaining, callbacks, reflection, dependency injection and monkey patching become `dynamic-receiver` / `computed-callee` / `not-found`, never guesses. Import analysis does not follow runtime-assembled names, Python `__all__`, TypeScript project references or `rootDirs`.
- **`render_graph` draws labelled boxes** (groups as clusters); notation such as decision diamonds, start/end states or C4 shapes exists only in the Mermaid export. Member lists of class diagrams are in the IR and the Mermaid file, not in the box picture.
- **Mermaid** text is validated by our structural checker against a pinned subset of Mermaid 11.4, not by Mermaid; unverified risks are listed in docs/knowledge/engine-notes/m8.md.
- **Layout cost** depends on graph structure; render caps (Graphviz 1,000 nodes / 2,000 edges, ELK 200 / 500) and per-call time budgets (default 30 s) apply and are reported. Caps and speeds come from one machine (Apple M1).
- **Infra analyzers** read only files: remote Helm charts, Terraform modules, CI includes and reusable workflows are unresolved, never fetched. Helm templates are neutralized, not rendered.
- **Git analysis** supports shallow and partial clones with reported limits; author emails are never shown; author names only when asked.
- **Determinism** holds for the same input, Node version and bundled fonts (PNG text uses an embedded DejaVu Sans); timing-dependent truncation (deadline hits) is reported in `truncated` and is the one place output can differ between runs.
- **Platforms:** developed and tested on macOS arm64 with Node 24; the Linux network-namespace test and Windows are not exercised in this repository's automated run.
- **Distribution:** the plugin installs from a local path; `npm run plugin:pack` bundles a 70 MB runtime. No registry distribution.

## Per-tool limits

Each tool's contract lists its caps, truncation flags and error codes: docs/knowledge/spec/_.md and docs/knowledge/engine-notes/m_.md.
