# Sequence diagrams: frames, activation bars, outcome colour, live checks

The existing `render_diagram` kind `sequence` gains optional `alt`, `opt`, `loop`, `par`, `critical` and `break` frames (nested, with guards and dividers), inline notes, activation bars, per-message colour and emphasis, time marks, step numbers, a takeaway line and an authored legend, plus live checks. Drawn by the SVG kit in the worker. Plan: `docs/plans/sequence-frames.md`. Engine: `docs/knowledge/spec/lifecycle.md` section 3 (result format, sort, cut, `checks-incomplete`). Today's contract (`docs/knowledge/syntax/sequence.md`) stays valid: every field below is optional and a spec without the new fields draws byte-identical files.

Paths are relative to the spec (`messages[2].else[0].messages[1].text`); `render_diagram` INVALID_INPUT issues prefix them with `spec.`; check items do not.

## 1. Spec (strict objects; unknown keys rejected)

```text
{ title?: Text<=120, takeaway?: Text<=200 (new), numbered?: boolean (new),
  participants: [{ id: Id, label?: Text<=80 }]                                  (1..24, unchanged)
  messages: Item[]                                                              (0..200 per array)
  notes?: [{ over: Id | [Id, Id], text: Text<=200, after?: 0..200 }]           (0..50, unchanged)
  legend?: [{ label: Text<=60, color?: Named, kind?: "sync"|"async"|"reply", strong?: true }] (0..12, new) }

Item = Message | Frame | InlineNote, chosen by own key: "frame" present => Frame; else "note" present => InlineNote; else Message
Message     = { from: Id, to: Id, text: TextOpt<=200, kind?: "sync"|"async"|"reply",
                activate?: boolean, deactivate?: boolean, color?: Named, strong?: boolean, time?: Text<=24 }
Frame       = { frame: "alt"|"opt"|"loop"|"par"|"critical"|"break", guard?: Text<=80, over?: [Id, Id],
                messages: Item[], else?: [{ guard?: Text<=80, messages: Item[] }] (1..8) }
InlineNote  = { note: Text<=200, over: Id | [Id, Id], color?: Named }
Id     = the existing participant id rule;  Text / TextOpt = the existing label() / textOpt() rules
Named  = "blue"|"yellow"|"green"|"red"|"orange"|"purple"|"teal"|"grey"  (CANVAS_COLOURS)
```

Schema rules, all `INVALID_INPUT` at the exact path:

- Every `from`, `to`, `over` id (at any depth) must be a participant id: at that path (`over[k]` for pairs).
- `else` only on `alt`, `par`, `critical`: on `opt`, `loop`, `break` at `<frame path>.else`.
- Frame depth at most 4 (a top-level frame is depth 1): a depth-5 frame at `<its path>.frame`.
- A Frame with a Message key (`from`) is an unknown key at `<path>.from`; an unknown `frame` value at `<path>.frame`; `color: "#ff0000"` or `"Red"` at `<path>.color`.
- `notes[i].after` counts messages in **flattened order** (depth first: a frame's `messages`, then each `else` branch in order); above that count at `notes[i].after`.
- Over-cap before zod, after the existing raw guard (20,000 values, depth 24; one issue at `(root)`): flattened messages above 200 gives exactly one issue at `messages`, expected `<= 200 messages`; frames above 50: one issue at `messages`, expected `<= 50 frames`; inline notes plus `notes` above 50: one issue at `messages`, expected `<= 50 notes`. First failing in that order only; nothing else reported.
- No defaults are added by the schema: the parsed spec of an old spec deep-equals the input, so file names (content hash) do not change.
- Schema-guaranteed (never live codes): frames are balanced and cannot cross (they are nested objects); every frame has a body array.

Flattened order also numbers messages for `numbered: true` (`1.` first).

## 2. Activation state (what the checks and the bars follow)

- Each participant has a stack of open bars. Walk items in drawn order. On a message: first, if `deactivate`, pop the **sender's** top bar (empty stack: `sequence-activation-unbalanced`, nothing popped); then, if `activate`, push a bar on the **target** starting at this arrow.
- `alt` and `critical`: every branch (the first `messages` and each `else`) starts from the stacks as they were at the frame's start; after the frame the stacks are those at the end of the **last** branch. Branches ending in different stacks (compared as depth per participant) give `sequence-activation-branch` at the frame. `par`, `opt`, `loop`, `break` are walked straight through.
- Bars still open at the end run to the bottom of the last row and give `sequence-activation-open` at the `activate` that opened them.

## 3. Rich mode and layout rules (what tests may rely on)

**Rich mode** is on when the spec has any of: a Frame or InlineNote item, `activate: true` or `deactivate: true`, a `color`, `strong: true`, a `time`, `numbered: true`, a non-empty `legend`, a `takeaway`. Off: output is byte-identical to today (old specs, and old specs plus `numbered: false`, `legend: []`, `strong: false`, `activate: false`). The rules below apply in rich mode only; layout facts come from the seam (section 6).

- Q1 Rows top to bottom in drawn order; a frame adds a top row (tab), one divider row per `else`, and a bottom row (10 px). Row `y` strictly increases; sibling frames do not overlap vertically.
- Q2 **Span.** A frame rect contains, with at least 8 px on every side, every element inside it: message lines and their label rects, self-loops with labels, notes, activation bars inside its rows, and nested frame rects. Its x range covers every lifeline used inside and both lifelines of `over` (lifeline x within `[x + 8, x + w - 8]`). A nested frame is inside its parent with at least 8 px on the left and right.
- Q3 **Tab and guard.** The top-left tab holds the operator word (`alt`, `opt`, `loop`, `par`, `critical`, `break`) in bold 12 px with a cut lower-right corner; the guard is drawn `[guard]` to its right on the same row (wrapped at 320 px, 2 lines, then ellipsis counted in `truncatedLabels`). The frame is at least tab + guard + 24 px wide; lifeline gaps grow to make room (a one-participant frame grows to the right).
- Q4 **Dividers.** Each `else` branch draws one dashed line across the full frame width, with its `[guard]` under it at the left; its y is strictly between the previous branch's last element and the branch's first element.
- Q5 **Bars.** 10 px wide, centred on the lifeline and shifted 6 px right per level of nesting on that participant; from the activating arrow's y to the deactivating arrow's y (open: to the last row's bottom; branch-restored bars resume at the branch's first row). An arrow to or from a participant with an open bar ends or starts on the bar edge facing the other end.
- Q6 **Labels beside the arrow.** A message label (with its `n.` prefix and `[time]` mark in the muted colour, 11 px) is left-aligned 10 px after the left end of the line, above it, and fits between the two ends (gaps grow as today). Every lifeline whose x lies strictly inside a label rect is covered there by a page-colour backing rect (`halo: true` in the seam). Label rects do not meet each other, note rects or tab rects.
- Q7 **Colour.** `color` draws the line, head and label in `CANVAS_COLOURS[c][theme].stroke`; an inline note's fill and text use `fill` and `text`. `strong` draws the line 2.5 px wide (else 1.5). `kind` keeps today's dash and heads.
- Q8 **Header.** Title, then takeaway (14 px, muted, wrapped at the diagram width, 3 lines), then the legend as one wrapped row of samples (28 px line in the entry's colour, kind dash and width, then the label), then the participant heads.
- Q9 Nothing is drawn outside the viewBox; output depends only on (spec, theme, format, name).

## 4. Result fields

- `render_diagram` `kind: "sequence"`: `{ kind, files, stats, checks, warnings?, preview? }`. `files` and `stats` (`drawn, width, height, truncatedLabels, pngWidth?, pngHeight?, durationMs`) as today. `checks` as the engine (first 10 items). `warnings` adds `"<n> check error(s): see checks"` when `counts.error > 0`; the picture is drawn anyway.
- `validate_diagram` `kind: "sequence"`: `{ valid: counts.error === 0, kind: "sequence", checks }` (first 100 items).
- An old spec gets `checks` with all counts 0 (every rule needs a new field to fire).
- No id, label, guard, text, time or colour value appears in `checks`, `warnings` or `stats`.

## 5. Live check codes (all spec-phase, both tools)

| code                             | sev   | path                                       | rule                                                                                                                                                                  | hint (exact)                                                                                 |
| -------------------------------- | ----- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `sequence-activation-unbalanced` | error | `<message>.deactivate`                     | `deactivate` when the sender has no open bar (section 2)                                                                                                              | `Nothing is active on the sender here; remove deactivate or activate it earlier.`            |
| `sequence-activation-branch`     | warn  | `<frame>`                                  | `alt`/`critical` branches end with different bar depths on some participant                                                                                           | `The branches of this frame leave different activations open; end each branch the same way.` |
| `sequence-activation-open`       | info  | `<message>.activate`                       | a bar opened by this message is still open after the last item (section 2); one item per open bar                                                                     | `This activation never ends; add deactivate on the reply that ends it.`                      |
| `sequence-frame-empty`           | warn  | `<frame>` or `<frame>.else[k]`             | the first body or an `else` branch has no item (frames and notes count as items); one item per empty body                                                             | `This frame or branch is empty; add a message or note, or remove it.`                        |
| `sequence-alt-single`            | warn  | `<frame>`                                  | an `alt` without `else`                                                                                                                                               | `An alt with one branch reads as opt; add an else branch or use opt.`                        |
| `sequence-guard-missing`         | warn  | `<frame>.guard` or `<frame>.else[k].guard` | no `guard` on an `alt`, `opt`, `loop` or `break`, or on an `else` branch of an `alt`; `par` and `critical` never fire                                                 | `Say the condition for this branch in guard.`                                                |
| `sequence-frame-span`            | warn  | `<frame>.over`                             | an item inside the frame (any depth) uses a participant outside the `over` pair; `related` the first such item path in drawn order; the frame is drawn widened anyway | `Something inside this frame lies outside its over range; widen over or remove it.`          |
| `sequence-legend-missing`        | warn  | `legend`                                   | a `color` or `strong: true` is used and `legend` is absent or empty (one item; then no `sequence-colour-unexplained`)                                                 | `Colour or emphasis carries meaning here; add legend entries that say what each means.`      |
| `sequence-colour-unexplained`    | warn  | `<item>.color` or `<message>.strong`       | legend not empty and a distinct colour (or `strong`) appears in no legend entry; one item per distinct value at its first use in drawn order (top-level `notes` last) | `This colour or emphasis is not in the legend; add an entry for it.`                         |
| `sequence-legend-unused`         | info  | `legend[i]`                                | none of the entry's set fields is used: `color` by no message or note, `kind` by no message (absent kind counts as `sync`), `strong` by no message                    | `No message uses this legend entry; remove it or use it.`                                    |
| `checks-incomplete`              | info  | `(root)`                                   | engine: emit cap (items + frames + branches + notes + legend + 1) or deadline                                                                                         | engine hint                                                                                  |

`<frame>`, `<message>`, `<item>` are tree paths such as `messages[2]`, `messages[2].else[0].messages[1]`. A legend entry without any of `color`, `kind`, `strong` is a schema error at `legend[i]`. Top-level `notes` have no `color`.

## 6. Fixtures

**FRAMES** (valid; zero findings in both tools and both themes):

```json
{
  "title": "Card authorization",
  "takeaway": "Approve and decline end the same way",
  "numbered": true,
  "participants": [
    { "id": "net", "label": "CardNet" },
    { "id": "auth", "label": "Card authorization" },
    { "id": "risk", "label": "Fraud scoring" },
    { "id": "ledger", "label": "Ledger" }
  ],
  "messages": [
    { "from": "net", "to": "auth", "text": "0100 request", "activate": true, "time": "10 ms" },
    { "from": "auth", "to": "risk", "text": "score(txn)", "time": "60 ms" },
    {
      "frame": "alt",
      "guard": "score below 0.85",
      "messages": [
        { "from": "risk", "to": "auth", "text": "allow", "kind": "reply" },
        {
          "frame": "loop",
          "guard": "at most 2 tries",
          "messages": [{ "from": "auth", "to": "ledger", "text": "hold(amount, key)" }]
        },
        {
          "from": "auth",
          "to": "net",
          "text": "0110 approve",
          "kind": "reply",
          "color": "green",
          "deactivate": true
        }
      ],
      "else": [
        {
          "guard": "score 0.85 or above",
          "messages": [
            { "from": "risk", "to": "auth", "text": "deny", "kind": "reply" },
            {
              "from": "auth",
              "to": "net",
              "text": "0110 decline",
              "kind": "reply",
              "color": "red",
              "deactivate": true
            }
          ]
        }
      ]
    },
    {
      "frame": "opt",
      "guard": "hold was queued",
      "messages": [{ "note": "release hold later", "over": "ledger" }]
    }
  ],
  "legend": [
    { "label": "Approve path", "color": "green" },
    { "label": "Decline", "color": "red" }
  ]
}
```

Tree paths in FRAMES: alt `messages[2]`; loop `messages[2].messages[1]`; its message `messages[2].messages[1].messages[0]`; approve `messages[2].messages[2]`; else `messages[2].else[0]`; decline `messages[2].else[0].messages[1]`; opt `messages[3]`; note `messages[3].messages[0]`. Flattened message count 7.

**OLD**: every sequence spec in `test/m6/gt-specs.ts` and the syntax-note example. A test asserts only the items of the code under test unless the row says otherwise.

| case                             | positive (no item of the code)                                                                                                                                                                         | negative (expected)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| old specs unchanged              | OLD: same file names and SVG bytes as the goldens and as before the change, both themes; OLD plus `numbered: false`, `legend: []`: same bytes as OLD; `checks.total 0`                                 | n/a                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| schema                           | FRAMES valid; `par` with two `else` branches and no guards valid; depth-4 nesting valid                                                                                                                | `else` on the opt: at `spec.messages[3].else`; loop message `to: "nope"`: at `spec.messages[2].messages[1].messages[0].to`; alt plus `"from": "net"`: at `spec.messages[2].from`; `frame: "switch"`: at `spec.messages[3].frame`; note `color: "#ff0000"`: at `spec.messages[3].messages[0].color`; depth-5 nesting: at the fifth frame's `.frame`; guard with U+202E or U+0007: at that `guard`; legend `{ label }` only: at `spec.legend[0]`; `notes: [{ over: "net", text: "x", after: 8 }]` on FRAMES: at `spec.notes[0].after` (7 allowed) |
| over-cap                         | 200 flattened messages split over frames, 50 frames, 50 notes: accepted                                                                                                                                | 201 messages spread over two frames: one issue at `spec.messages`, `<= 200 messages`; 51 frames: one issue `<= 50 frames`; 30 inline plus 21 top-level notes: `<= 50 notes`; 20,001 values: `(root)`                                                                                                                                                                                                                                                                                                                                            |
| `sequence-activation-unbalanced` | FRAMES                                                                                                                                                                                                 | `deactivate: true` on `messages[2].messages[0]` (risk has no bar): one error at `messages[2].messages[0].deactivate`, `valid: false`, picture still written, warning `1 check error(s): see checks`                                                                                                                                                                                                                                                                                                                                             |
| `sequence-activation-branch`     | FRAMES (both branches close auth's bar)                                                                                                                                                                | FRAMES without `deactivate` on `messages[2].else[0].messages[1]`: one warn at `messages[2]`                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `sequence-activation-open`       | FRAMES                                                                                                                                                                                                 | FRAMES without both `deactivate`: one info at `messages[0].activate` (and no `sequence-activation-branch`)                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `sequence-frame-empty`           | FRAMES (the opt holds only a note)                                                                                                                                                                     | `messages[3].messages: []`: one warn at `messages[3]`; `messages[2].else[0].messages: []`: one warn at `messages[2].else[0]`                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `sequence-alt-single`            | FRAMES; a `par` without `else`                                                                                                                                                                         | FRAMES without `messages[2].else`: one warn at `messages[2]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `sequence-guard-missing`         | FRAMES; `par` and `critical` frames without guards                                                                                                                                                     | loop without `guard`: one warn at `messages[2].messages[1].guard`; else branch without `guard`: at `messages[2].else[0].guard`                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `sequence-frame-span`            | loop with `over: ["auth", "ledger"]`; with `over: ["net", "ledger"]` (wider, Q2 span covers `net`)                                                                                                     | loop with `over: ["net", "auth"]`: one warn at `messages[2].messages[1].over`, `related ["messages[2].messages[1].messages[0]"]`; the frame still covers `ledger` (Q2)                                                                                                                                                                                                                                                                                                                                                                          |
| `sequence-legend-missing`        | FRAMES; FRAMES without `legend` and without both `color`                                                                                                                                               | FRAMES without `legend`: exactly one warn at `legend`, no `sequence-colour-unexplained`                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `sequence-colour-unexplained`    | FRAMES                                                                                                                                                                                                 | loop message `color: "orange"`: one warn at `messages[2].messages[1].messages[0].color`; `strong: true` on `messages[0]`: one warn at `messages[0].strong`; the note `color: "orange"` too: still one orange item, at the loop message                                                                                                                                                                                                                                                                                                          |
| `sequence-legend-unused`         | FRAMES; entry `{ label: "Reply", kind: "reply" }` added                                                                                                                                                | entry `{ label: "Async", color: "purple" }` added: one info at `legend[2]`; entry `{ label: "Event", kind: "async" }` added: info at `legend[2]`                                                                                                                                                                                                                                                                                                                                                                                                |
| layout invariants (seam)         | FRAMES, the card-authorization fixture, depth-4 nesting, a one-participant frame with a 300 px guard: Q1 to Q6 hold                                                                                    | n/a                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| same bytes twice                 | FRAMES twice, in two processes, with object keys reordered: identical file names, SVG bytes and `checks` JSON                                                                                          | n/a                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| hostile text                     | every text field (title, takeaway, guard, text, time, note, legend label) with `<`, `>`, `&`, quotes, `]]>`, `-->`, `<script>`, astral characters and at its maximum length: well-formed SVG and a PNG | control, bidi, zero-width, U+2028/9 in any of them: INVALID_INPUT at that path                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| canary                           | n/a                                                                                                                                                                                                    | FRAMES with every participant id prefixed `zqx` and every text field `Zqx <field>`, plus every negative spec of the check rows above (each run separately), both themes, both tools: `JSON.stringify` of `checks`, `stats`, `warnings` contains no `zqx` (case-insensitive)                                                                                                                                                                                                                                                                     |
| render cut                       | `validate_diagram` on 12 top-level `opt` frames without guard, each holding one message: 12 `sequence-guard-missing` items                                                                             | the same through `render_diagram`: `items` length 10, `total` 12, sorted by path with numeric indexes (`messages[2]` before `messages[10]`)                                                                                                                                                                                                                                                                                                                                                                                                     |
| Mermaid export                   | OLD specs export as today (`m8.sequence.mmd` unchanged)                                                                                                                                                | FRAMES through `export_mermaid` type `sequence`: INVALID_INPUT (unknown key), as for any unknown key today                                                                                                                                                                                                                                                                                                                                                                                                                                      |

## 7. Engine seam (unit tests without the tools)

- `parseSequence(raw: unknown): { ok: true; spec } | { ok: false; issues }` (`src/diagrams/sequence.ts`): section 1 and the pre-check.
- `sequenceChecks(spec, opts?: { deadline, now }): Finding[]` (`src/diagrams/sequence-checks.ts`): section 5 in emission order; a deadline already past gives only `checks-incomplete`.
- `layoutSequence(spec, theme): SequenceLayout` (`src/diagrams/sequence-layout.ts`), pure: `{ width, height, rich, lifelines: [{ id, x }], rows: [{ kind: "message"|"note"|"frame-top"|"divider"|"frame-bottom", path, y, h }], messages: [{ path, x1, x2, y, label?: { x, y, w, h, halo: boolean } }], notes: [{ path, x, y, w, h }], frames: [{ path, x, y, w, h, tab: { x, y, w, h }, dividers: [{ path, y }] }], bars: [{ participant, depth, x, y, w, h }] }`. Top-level notes use path `notes[i]`. Coordinates are numbers as computed (not rounded: old geometry must not move).

## 8. Bounds and other guarantees

- Caps (counts, before any work): participants 24, flattened messages 200, frames 50, depth 4, `else` 8 per frame, notes (inline plus top-level) 50, legend 12, raw values 20,000, depth 24. Layout is linear in rows; the gap-growth pass is as today (needs sorted, at most messages + notes + frames entries).
- Checks: one walk over the flattened items with indexes built once (participant id to index `Map`); no `find`/`includes`/spread over spec arrays in loops; engine sort and cut; `min(250 ms, remaining)`.
- Determinism: code-unit sorting, fixed walk order, no time or randomness. Zero network, no new dependency. Tool definitions unchanged (0 tokens).

## 9. Clarifications (2026-12-04, after the first test pass; they settle or add to the sections above)

- C1 **Root path.** A raw-guard issue at `(root)` is reported by `render_diagram` as `spec` (the existing `spec-errors.ts` mapping), not `spec.(root)`.
- C2 **Old specs plus `numbered: false`, `legend: []`.** Same SVG bytes as the old spec; file names may differ (the hash covers the parsed spec, which keeps those keys) and are not compared. The syntax-note example of today is part of OLD.
- C3 **`over` range.** "Outside the over pair" means outside the participant index range between the two ids, in either order; `over: ["a", "a"]` is valid (a one-lifeline range).
- C4 **Open bars.** `sequence-activation-open` counts only bars open in the final state after the walk of section 2 (bars left open by a non-last branch of `alt`/`critical` are dropped with that branch and are not reported). The `sequence-activation-branch` negative therefore also yields `sequence-activation-open`; tests assert only the code under test.
- C5 **Bar geometry.** The first bar on a participant has depth 0 (centred on the lifeline); each nested bar adds 1 and shifts 6 px right. A bar restored at an `else` branch starts at the top of the branch's first row (after the divider row, at or before the first arrow). The activating arrow ends on the new bar's edge facing the sender; the deactivating arrow starts on the closing bar's edge facing the target (implemented, not required by tests).
- C6 **Q2 and Q3.** Q2 applies to bars wholly inside the frame's rows on participants used inside it. The guard and divider guard text are 12 px (tests may measure at 11 px as a lower bound).
- C7 **Stats and labels.** In rich mode `stats.drawn` = participants + all rows (message, note, frame-top, divider, frame-bottom) + bars; not asserted by tests. `halo` is true only when a lifeline lies strictly inside the label rect. A self-message label stays where it is today (right of the loop).
- C8 **Units.** Seam coordinates are the SVG picture coordinates. Text maxima are zod string lengths (UTF-16 code units), as for every existing kind. `strong` is `stroke-width` 2.5.
- C9 **Line styles.** The `line` style family (`line-light`, `line-dark`) must draw FRAMES without error; its exact look is not specified.
- C10 **Mermaid.** "OLD exports as today" means the `export_mermaid` fixture behind `m8.sequence.mmd` (the exporter's own schema, `afterMessage`) is unchanged.
- C11 **Top-level notes near frames.** A note with `after: k` (k >= 1) is drawn directly after the row of flattened message `k - 1`, inside that message's branch, before any divider or frame bottom that follows; `after: 0` is the first row. Tests assert only the count of messages drawn before the note.
- C12 **Card acceptance fixture.** `test/fixtures/sequence/card-authorization.json` gives no `error` or `warn` findings and has an `alt` with `else`, the words approve, decline, timeout and retry inside frames, at least one activation, one `color` and a legend.

### Review findings (2026-12-04, Opus review of the build)

Seam additions for these rules: each `frames[i]` gains `guard?: { x, y, w, h }` and each `dividers[k]` gains `guard?: { x, y, w, h }` (the `[guard]` text rects); `messages[i].label` gains `overBar: boolean`.

- C13 (MED) **No label text on a bar.** A message label is placed at its first candidate x whose rect meets no bar rect: the left end of the line + 10 (Q6), then, for each bar the previous candidate met, left to right, that bar's right edge + 6; a candidate must keep the label within the line's two ends. If none fits, the label stays at the first candidate, `overBar: true`, and its page-colour backing is painted **after** the bars it meets (the bar shows a short break under the label; the text is never drawn on a bar). Otherwise `overBar: false` and the paint order is as today (backing before bars). Regression: (a) card fixture and FRAMES: no label rect meets any bar rect, every `overBar` is false; (b) CAPS-BARS (24 participants `p0..p23`; messages 0..22 `p_k -> p_(k+1)` with `activate: true`, never closed; then 20 messages `p0 -> p23`, each text 200 characters of WWW words): at least one `overBar` is true; every label rect that meets a bar rect has `overBar: true` and `halo: true`, and in the SVG the backing rect of each such label comes after every bar rect it meets (document order).
- C14 (MED) **Tab and guard never cover a bar.** If a bar crosses the frame-top row, the frame's left edge moves left until the tab ends at least 4 px before that bar's left edge; the guard is placed like a label in C13: the frame-top guard first at tab right + 8, a divider guard first at frame left + 8 (Q4: dividers have no tab), then right of each bar it would meet + 6, and the frame grows right to hold it (Q3). Parent frames grow to keep Q2; if anything would go left of 0 the whole picture shifts right (Q9). Regression: card fixture (frames at `messages[7]` and `messages[9].else[1].messages[0]` included) and FRAMES: no tab rect and no frame or divider `guard` rect meets any bar rect; Q2 and Q9 still hold.
- C15 (LOW) **Bars linear in the counts.** A divider cuts only the bars whose presence differs between the previous branch's end state and the frame-entry state (the bar closed in that branch and restored for the next); a bar open through the whole frame is one rect across all dividers. Regression (within the 200-message cap): (a) 150 `activate` messages (open, never closed), then 13 `alt` frames with 7 `else` branches each, all branches empty: exactly 150 bars; (b) 150 such messages, then 6 `alt` frames with 7 `else` branches, one message without flags per branch (198 messages): exactly 150 bars. Seam and SVG bar rects, both themes. Card fixture: bar count unchanged except where a branch closed a bar.
- C16 (LOW) **Layout and checks agree on frame contents.** A top-level note placed inside a frame by C11 counts as an item of that frame for `sequence-frame-span` (its `over` ids are tested; `related` path `notes[i]`) exactly as it widens the frame in layout. Regression: FRAMES with loop `over: ["auth", "ledger"]` plus `notes: [{ "over": "net", "text": "x", "after": 4 }]`: one warn at `messages[2].messages[1].over`, `related ["notes[0]"]`; with `after: 5` (after the approve message, outside the loop): no item.
- C17 (INFO) **Validate time slice: accepted.** `validate_diagram` passes the configured timeout as remaining time, the same as lifecycle; the engine takes `min(250 ms, remaining)` and parsing before it is bounded by the caps. No change, no test.

Implementer work list: 1) C13 candidate placement and `overBar` in `sequence-layout.ts`, paint order split in `sequence-paint.ts`; 2) C14 tab-clear left edge and guard placement for tops and dividers, the shift for x < 0, seam `guard` rects; 3) C15 divider cut only for differing bars; 4) C16 include placed top-level notes in the checks' frame facts (share one placement function with layout); 5) regression tests from C13-C16 (test-writer), then the new goldens move only through `snapshots:update -- --reason "sequence frames: review fixes"`; old-spec goldens must not move.
