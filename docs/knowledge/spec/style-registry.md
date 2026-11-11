# Style registry and contrast gate

Every picture is drawn from one table of named styles. A style has two variants, `light` and `dark`; a tool call picks the variant (`theme`), the server configuration picks the style. Plan: `docs/plans/style-registry.md`.

## Choosing a style (unchanged surface)

- Config key `style` in `diagram-mcp.config.json`; env `DIAGRAM_MCP_STYLE` wins over the file. Default `classic`.
- Accepted values are exactly `styleIds()`: `["classic", "line"]`. Anything else (wrong case, spaces, `__proto__`, `board`) is `INVALID_INPUT` naming `DIAGRAM_MCP_STYLE` when it came from the env, the config path when it came from the file. An empty env value means "not set".
- A config file found in the working directory may choose the style.
- No tool gains an input. Tool inputs keep `theme: "light" | "dark"`. The tool-definition token count is the same before and after this change and at most 9,400.

## Module surface (`src/render/styles/`)

- `registry.ts`: `styleIds(): string[]` (sorted by code units); `getStyle(id: string): StyleSpec | undefined` (a `Map` lookup: `getStyle("__proto__")`, `getStyle("constructor")`, `getStyle("toString")`, `getStyle("Classic")` are `undefined`); `resolveTokens(id, variant: "light" | "dark")` returns the variant's tokens or throws for an unknown id; `stableFill(id, variant, kind?: string): string`; `KIND_FILL_SLOT: ReadonlyMap<string, number>`; `specHash(spec: StyleSpec): string` (64 lowercase hex, sha256 of canonical JSON with keys sorted by code units: key order in the input does not matter; any token change changes it).
- `spec.ts`: `StyleSpecSchema` (zod).
- `contrast.ts`: `checkStyle(spec: StyleSpec): Failure[]`, `GRANDFATHERED: ReadonlyMap<string, readonly string[]>`, `checkGrandfathered(spec, listed?): { fresh, worse, stale }`, `entryOf(failure): string`, `contrastRatio(a: string, b: string): number`.
- `style.ts` (one level up): `setRenderStyle(id)` throws for an id the registry does not know (and keeps the style it had), so `createContext` with `style: "__proto__"` fails at setup. `engineFingerprint` throws, instead of building a name from the raw id, when the style is unknown.
- `theme.ts`: `themeFromTokens(tokens): Theme` builds the view of one variant; `toneDefs` writes the tone patterns in one fixed order (the names of the built-ins in the order their pictures have, then other names by code units), never in the key order of the spec.
- Calling any of these twice gives deep-equal results. Returned objects are frozen or copies: mutating one does not change a later result.

## StyleSpec

```text
{ id: /^[a-z][a-z0-9-]{0,31}$/, shapeBacked?: boolean, variants: { light: Tokens, dark: Tokens } }
Tokens = {
  colour: { page, ink, muted, soft, outline, edge, zoneFill, zoneStroke, unresolvedFill, unresolvedStroke,
            highlight, accent, accentText, onAccent, halo }   all Colour, except zoneFill and unresolvedFill (Fill: line draws zones as a tone)
  fills:  { kind: Fill[2..24] }                                                     slot 0 is the neutral fill
  kit:    { hl, hlStroke, dep, path, sorted, pivot, range, redFill, redStroke, blackFill, blackText,
            mutedFill, head, bar }                                                  all Fill
  series: { colours: Colour[1..32], repeat: "shade" | "cycle" }
  ramp:   [Colour, Colour]
  tones:  { <name /^[a-z][a-z-]{0,23}$/>: { mark: "dots"|"hatch"|"cross"|"dense", colour: "ink"|"accent",
            opacity: 0..1, size: 2..16, rotate: 0..180 } }                          at most 12
  type:   { node, nodeSmall, edgeLabel, group, title, takeaway, legend, tick }:
            { size: 8..48, family: "sans"|"mono", weight: "regular"|"bold" }
  stroke: { node, edge, highlight, zone: 0.5..6, unresolvedDash: string /^\d+( \d+)*$/ }
  shape:  { node: "rect"|"pill", group: "solid"|"dotted", edgeCorner: "sharp"|"round" }
  radius: { node, zone, edgeCorner: 0..24 }
  layout: { grid: 0|4|8, groupPad, groupHead, nodeGap, minNodeHeight, pillPad: 0..64, preferElk: boolean }
  halo:   { opacity: 0..1 }      shadow: "none"      icon: "none"      arrow: "filled" }
```

- `Colour` is `#rrggbb`, lowercase. `Fill` is a `Colour` or `tone:<name>` naming a key of the same variant's `tones`.
- Every object is strict: unknown keys (including `__proto__`, `constructor`, `prototype`) are rejected. Missing keys are rejected (no defaults). Out-of-range numbers, `NaN`, `Infinity`, `#fff`, `red`, `rgb(...)`, `url(...)`, a font family other than `sans` or `mono`, a font file name, and a `tone:` reference to a missing tone are rejected.
- Tokens no painter draws yet (flipping one changes no byte of any picture; values are free to change without moving bytes). `test/styles/token-flip.test.ts` flips every token of both built-ins in a scratch copy, draws a fixed set of pictures again, and fails when a token outside this list moves no byte or a listed one moves one:

<!-- not-drawn:start -->

- `arrow`, `icon`, `shadow`, `colour.soft`, `colour.halo`, `colour.accentText`, `colour.onAccent`
- `type.{nodeSmall,group,title,takeaway,legend,tick}.{size,family,weight}`, `type.edgeLabel.{family,weight}`, `type.node.weight`
- `tones.{dots,dense,accent-dots}.rotate` (a dots mark has no direction)

<!-- not-drawn:end -->

Drawn through one engine only: `stroke.unresolvedDash` is the dash of unresolved nodes and edges in ELK (Graphviz has its own dash); `stroke.highlight` is the width of a highlighted node or edge in both engines; `layout.preferElk` is read from the light variant of the style.

- Both built-ins parse with `StyleSpecSchema`. In `classic`, `shape` is `rect`/`solid`/`sharp`, `layout.grid` 0, `layout.preferElk` false. In `line`, `shape` is `pill`/`dotted`/`round`, `layout.grid` 4, `layout.preferElk` true, `type.node.family` `mono`, and no `fills.kind` slot is a tinted colour (each is the page colour or a `tone:`); `line` sets `shapeBacked: true` (its kinds differ by pattern, not by colour).

## Stable fill

- `stableFill(id, variant, undefined)` and `stableFill(id, variant, "")` return `fills.kind[0]`.
- For a kind in `KIND_FILL_SLOT`, the result is `fills.kind[slot]`; slots are 1..n-1.
- For any other kind, the result is `fills.kind[1 + (fnv1a32(kind) mod (n - 1))]`, FNV-1a 32-bit over the kind's UTF-16 code units (offset `0x811c9dc5`, prime `0x01000193`).
- The result depends only on (id, variant, kind): never on other kinds, call order or locale. Hostile kinds (C0, bidi, lone surrogates, 2,000 chars) return a member of `fills.kind`.
- No render output uses `stableFill` yet: every golden is unchanged.

## Contrast gate

- `contrastRatio` is WCAG 2.x (sRGB, relative luminance, `(L1 + 0.05) / (L2 + 0.05)`), symmetric, 1 for equal colours, 21 for `#000000`/`#ffffff`.
- `checkStyle` checks both variants and returns `{ style, variant, rule, fg, bg, value, need }` items, `fg`/`bg` as token paths (for example `colour.muted`, `fills.kind.3`), sorted by `variant`, `rule`, `fg`, `bg` (code units). Empty means pass. Only pairs a painter draws are judged. Rules:
  - `text` (need 4.5): `colour.muted` against `colour.page`, every `fills.kind` slot, `colour.zoneFill`, `colour.unresolvedFill` and `kit.mutedFill`; `colour.ink` against the same and against the other kit fills (`hl, dep, path, sorted, pivot, range, redFill, head`; not `blackFill`, `bar`); `kit.blackText` against `kit.blackFill` only; `colour.onAccent` against `colour.accent`. `colour.accentText` is not judged (no painter draws it; the day one does, it joins the rule). The two `ramp` ends carry no text (the painter picks black or white).
  - `line` (need 3): `colour.outline`, `colour.edge`, `colour.zoneStroke`, `colour.unresolvedStroke`, `colour.highlight`, `colour.accent`, `kit.hlStroke`, `kit.redStroke`, both `ramp` ends and every `series.colours` entry, against `colour.page`.
  - `cvd` (need 5): `fills.kind` slots 1..n-1 pairwise, CIEDE2000 after Machado 2009 protan, deutan and tritan simulation at severity 1. In a `shapeBacked` style a pair is skipped only when the two slots are told apart by pattern: a tone against a plain colour, or two tones that differ in `mark`, `colour`, `size` or `rotate`. Two plain colours, or the same tone twice, are judged as in any style (a `shapeBacked` style whose slot 2 repeats slot 1 fails).
  - `size` (need 12): every `type.*.size`.
  - A `tone:` fill is judged as its tone colour blended at its opacity over `colour.page`.
- A `size` item has no `bg`; its `GRANDFATHERED` entry names it `-`.
- `GRANDFATHERED` entries record the value measured: `"<variant> <rule> <fg> <bg|-> <value>"` (the value floored to two decimals), one pair each, no wildcards, each with a comment in `contrast.ts` saying where it is drawn. `checkGrandfathered` returns `fresh` (failures not listed), `worse` (a listed pair whose value is below its entry minus 0.01) and `stale` (a listed pair that passes now). A style may get no better or worse unnoticed: fixing a pair means deleting its entry, making it worse fails the test.
- Fixtures that must fail with exactly the named pair: text `#9a9084` on fill `#f5f0e8` (2.76); `onAccent` `#ffffff` on accent `#d9480f` (4.30); text `#e03131` on fill `#a5d8ff` (2.98); `type.edgeLabel.size` 10. Fixture that must pass: ink `#1e1e1e` on fill `#a5d8ff` (about 11).
- Teeth: in a scratch copy of `classic` light, `series.colours[4] = "#ffff00"`, `colour.zoneStroke = "#ffffff"` and `ramp[1] = "#ffffff"` each give a `fresh` or `worse` item.
- For every id in `styleIds()`, `checkGrandfathered(getStyle(id))` has no `fresh`, no `worse` and no `stale`. `GRANDFATHERED` keys are a subset of `["classic", "line"]`.

## Rendering is unchanged

- Every file in `test/golden/` is byte-identical before and after, in both styles and both variants, through both engines.
- `test/golden/style-parity.json` holds a sha256 per (kind, engine, style, variant) for the showcase kinds and one `draw` graph; it is written once before the refactor and never changes in it.
- Engine choice with `engine: "auto"`: under `line`, any graph with edges inside the ELK caps uses ELK; under `classic`, only grouped or `draw` graphs do (as before).
- Output file names are unchanged for `classic` and `line`. The spec hashes of both built-ins are pinned per render version in `test/golden/style-spec-hashes.json` (`{"<RENDER_VERSION>": {"classic": hash, "line": hash}}`). The test fails when the current version's entry differs from the hashes. `SNAPSHOT_REASON` may only add the entry of a version that has none (after a `RENDER_VERSION` bump); it never rewrites an existing entry, so a token edit fails until `RENDER_VERSION` is bumped.
- Two renders of the same input give identical bytes; render time limits and node and edge caps are as before; hostile labels still render to a valid PNG in both styles.
- No source file under `src/render`, `src/diagrams` or `src/fs/render` reads a `line` flag from a theme or compares (`===`, `!==`, `startsWith`, `endsWith`, `includes`, `switch`) a style or theme name with the strings `"line"`, `"line-light"`, `"line-dark"` or `"classic"`, except `src/render/styles/*` and `src/config.ts`.

## Open points (known, owned by a later milestone)

- `shape.node === 'pill'` and `shape.group === 'dotted'` still select whole look bundles in the painters: unfilled nodes, open arrowheads, the group title band, the tile stroke of the folder pictures (and `shape.edgeCorner === 'round'` the rounded orthogonal edges). A style cannot take one of these without the others. Explicit tokens (`node.fill`, `arrow`, `tile.stroke`, `group.title`) belong to the shapes-and-ends milestone, which removes the compares. Until then the fork scan lists every allowed `shape.*` compare (`SHAPE_COMPARES_ALLOWED` in `test/helpers/styles.ts`): a new one outside the list fails, and a listed one that is gone fails as stale.
- `ThemeName`, `THEMES`, `PALETTE` (charts), `RAMP` (heatmap) and `HIGHLIGHT` (graphs) are per-style tables, four entries each, derived from the registry at load. They go when the third style arrives (a painter then reads the tokens of the theme it was handed); today a new style needs its entries there (`theme.ts`, `THEME_SOURCE`).
- `stroke.unresolvedDash` reaches ELK only; Graphviz writes its own dash. `layout.preferElk` is read from the light variant.
