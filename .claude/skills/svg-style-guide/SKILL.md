---
name: svg-style-guide
description: Design tokens and text rules for the custom SVG kit and all rendered output.
---

- Fonts: system stack only (`ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`); never load web fonts.
- Min font size 11px; text is measured (not guessed) and boxes grow or text wraps/truncates with an ellipsis; text never overflows its box.
- Spacing grid 8px; stroke 1.5px; corner radius 6px.
- Colors via tokens, WCAG AA contrast (>= 4.5:1 text); provide light and dark variants; never encode meaning by color alone.
- Deterministic: stable ordering, fixed precision (2 decimals), no random ids (use content-hash ids), no timestamps.
