# Syntax note: `railroad`

Tool: `render_diagram` with `kind: "railroad"`. Syntax diagrams for a regular expression or a grammar. **You translate the regex or grammar into the node tree**; the tool does not parse regex text.

```json
{
  "title": "Number",
  "rules": [
    {
      "name": "number",
      "body": {
        "type": "sequence",
        "items": [
          { "type": "optional", "item": { "type": "terminal", "text": "-" } },
          {
            "type": "choice",
            "items": [
              { "type": "terminal", "text": "0" },
              {
                "type": "sequence",
                "items": [
                  { "type": "nonterminal", "text": "digit 1-9" },
                  { "type": "repeat", "min": 0, "item": { "type": "nonterminal", "text": "digit" } }
                ]
              }
            ]
          }
        ]
      }
    }
  ]
}
```

Nodes (`type`): `terminal` (literal text, drawn as a rounded pill), `nonterminal` (a named part or character class, a square box), `sequence` (`items`, 1..60, left to right), `choice` (`items`, 2..30 alternatives), `optional` (`item`: may be skipped), `repeat` (`item`; `min: 1` one or more (default), `min: 0` zero or more; optional `separator` node drawn on the loop-back line).

Translating regex: literal `ab` is a `sequence` of terminals (or one terminal `ab`); `a|b` is a `choice`; `x?` is `optional`; `x+` is `repeat` (min 1); `x*` is `repeat` with `min: 0`; `x{2,}` is a sequence of `x` then `repeat`; character classes such as `[a-z]` or `\d` are one `nonterminal` or `terminal` with that text; groups are nested nodes.

Limits: 1..12 rules (unique `name`), at most 400 nodes in total, node `text` up to 60 chars, nesting up to about 40 levels. A rule that would be wider than 4,000 px or taller than 6,000 px is rejected at `spec.rules[i].body` with the hint to split it into several named rules (use a `nonterminal` for each part).
