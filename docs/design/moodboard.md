# Diagram look moodboard (task W10a)

Date: 2026-11-09. Method: WebSearch and WebFetch only, no sign-in, nothing downloaded or copied. All notes are our own words.

Honest scope: the fetch tool returns page text, not pixels. So each row records what the page says about how diagrams should look (values, rules, defaults), not what the pictures look like. Where a page held only a picture with no text about styling, the row says "thin". Target was about 60 references; 30 pages were opened and are listed. The rest is under "Needs owner sign-in" and "Leads not opened".

Tag key: palette, type, stroke, radius, shadow, density, icons, edge, legend, caption, emphasis, layout, spacing.

## References (all opened and read)

| #   | Title                                              | URL                                                                                     | Source type           | Diagram kind                            | Patterns and notes                                                                                                                                                                                                                                                                                                                                                                                |
| --- | -------------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | C4 model: diagrams                                 | https://c4model.com/diagrams                                                            | model site            | architecture                            | layout: four zoom levels, usually only context and container are needed; density: show less per picture                                                                                                                                                                                                                                                                                           |
| 2   | C4 model: notation                                 | https://c4model.com/diagrams/notation                                                   | model site            | architecture                            | caption: every diagram gets a title naming its type and scope; legend: every diagram explains shapes, colours, borders, line types, arrowheads; edge: one direction per line, specific label instead of "uses"; palette: colour not prescribed but must be consistent and survive greyscale                                                                                                       |
| 3   | Azure Architecture Center: icons                   | https://learn.microsoft.com/en-us/azure/architecture/icons/                             | cloud guidelines      | architecture                            | icons: never crop, flip, recolor or distort; keep product name near the icon; caption: link to a text description of the diagram for accessibility                                                                                                                                                                                                                                                |
| 4   | Azure Well-Architected: design diagrams            | https://learn.microsoft.com/en-us/azure/well-architected/architect-role/design-diagrams | cloud guidelines      | architecture, flow, sequence, ER, state | edge: always arrows, prefer two single-ended flows over a double arrow; legend: add a compact one when solid vs dashed means sync vs async; palette: pair colour with pattern, never colour alone; caption: title, description, date, author, version as metadata; density: layer from context to container to component instead of one overloaded picture                                        |
| 5   | Eraser: diagram-as-code (DiagramGPT page)          | https://www.eraser.io/diagramgpt                                                        | product page          | architecture, flow, ER, sequence, BPMN  | icons: vendor logos for cloud and tech nodes, generic glyphs for abstract ones; thin on styling                                                                                                                                                                                                                                                                                                   |
| 6   | Eraser: architecture diagram syntax                | https://docs.eraser.io/architecture-diagram-syntax.md                                   | product docs          | architecture                            | palette: default colour mode is pastel, with bold and outline as alternates; shadow: default style has a soft shadow, plain is an option; type: typeface default is rough, clean and mono exist (we want clean); edge: elbow connectors by default, straight or arc optional; layout: groups nest and take the same styling as nodes; icons: named icons grouped by cloud, tech logos and general |
| 7   | D2: themes                                         | https://d2lang.com/tour/themes                                                          | product docs          | architecture, flow                      | palette: themes are swappable palettes with dark variants and per-colour overrides; stroke: a "terminal" theme uses no radius, mono type, dotted fills and a double outer border; type: uppercase labels in that theme                                                                                                                                                                            |
| 8   | D2: styles                                         | https://d2lang.com/tour/style                                                           | product docs          | architecture, flow                      | stroke: width 1 to 15; radius: 0 to 20; edge: dash 0 to 10, animated flag for flow direction; type: font size 8 to 100 plus bold flag; shadow: boolean; emphasis: "multiple" stacked-card effect for sets                                                                                                                                                                                         |
| 9   | Mermaid: theming                                   | https://mermaid.js.org/config/theming.html                                              | product docs          | flow, sequence, class, ER               | palette: named themes including a categorical colour one, monochrome, dark and neutral for print; type: default font stack is Trebuchet-like at 16px; palette: default canvas background is light grey and node fill a pale yellow, which reads dated                                                                                                                                             |
| 10  | Mermaid: look and feel                             | https://mermaid.js.org/config/theming.html#look-and-feel                                | product docs          | flow, sequence, class, ER               | shadow, radius: current default is a "neo" look described as flatter and softer, paired with a colour theme; stroke: classic and hand-drawn looks remain optional                                                                                                                                                                                                                                 |
| 11  | Ilograph docs                                      | https://www.ilograph.com/docs/                                                          | product docs          | architecture, sequence                  | layout: same model shown through "perspectives" and sequence views; thin on styling                                                                                                                                                                                                                                                                                                               |
| 12  | IcePanel home                                      | https://icepanel.io/                                                                    | product page          | architecture (C4)                       | layout: zoomable levels; emphasis: status labels such as "future" mark planned parts; thin on colour and type                                                                                                                                                                                                                                                                                     |
| 13  | Excalidraw blog index                              | https://plus.excalidraw.com/blog                                                        | product blog          | flow, architecture                      | edge: two long posts on elbow arrows show elbow routing is a first-class feature; type: a post on hand-drawn CJK fonts confirms the signature font is a deliberate choice; thin on styling                                                                                                                                                                                                        |
| 14  | Excalidraw: Open Colors                            | https://plus.excalidraw.com/blog/open-colors                                            | product blog          | all                                     | palette: 13 hues times 10 steps; canvas uses the lightest step, strokes the darkest, element fills a mid step; spacing: a fixed role-to-step rule keeps every diagram consistent                                                                                                                                                                                                                  |
| 15  | tldraw: themes                                     | https://tldraw.dev/sdk-features/themes                                                  | product docs          | flow, architecture                      | type: base font 16, line height 1.35; stroke: base width 2, shapes scale by multiplier; palette: each named colour has about 14 role variants (solid, semi, fill, note) in light and dark                                                                                                                                                                                                         |
| 16  | tldraw: styles                                     | https://tldraw.dev/sdk-features/styles                                                  | product docs          | flow, architecture                      | stroke: dash choices solid, dashed, dotted, none; palette: six fill modes from none to solid; type: four sizes s to xl; edge: arrowhead choices                                                                                                                                                                                                                                                   |
| 17  | tldraw home                                        | https://tldraw.dev/                                                                     | product page          | flow                                    | palette: custom themes with built-in dark mode; thin                                                                                                                                                                                                                                                                                                                                              |
| 18  | Eraser example: Stripe payment state machine       | https://www.eraser.io/examples/stripe-payment-state-machine                             | product gallery       | flow, state                             | caption: big heading above, stage names as groups; thin on styling (picture only)                                                                                                                                                                                                                                                                                                                 |
| 19  | AWS diagram guidelines (community write-up)        | https://dev.to/aws-builders/aws-architecture-diagrams-guidelines-595d                   | community blog        | architecture                            | palette: blue for private and green for public subnets; edge: dashed arrows for return traffic; layout: boundary box for account and region; caption: title on top stating system and purpose; density: one or two flows per picture                                                                                                                                                              |
| 20  | AWS networking best practices: diagram conventions | https://aws.github.io/aws-networking-best-practices/community/conventions/              | vendor community docs | architecture                            | stroke: solid line for primary containers, dashed for secondary, lines at least 1pt; type: minimum 12px, regular weight with bold for emphasis, no thin; edge: open arrowheads; spacing: 8px padding, no outer border or shadow; palette: mid grey #7E7E7E for lines and text on neutral background, 4.5:1 contrast target                                                                        |
| 21  | Datawrapper: chart types guide                     | https://www.datawrapper.de/blog/chart-types-guide                                       | chart guidance        | charts                                  | caption: one plain-language takeaway statement per chart; layout: prefer horizontal bars when labels are long                                                                                                                                                                                                                                                                                     |
| 22  | Datawrapper: dos and don'ts index                  | https://www.datawrapper.de/blog/category/datavis-dos-and-donts/                         | chart guidance        | charts                                  | palette: dozens of colour articles; legend: a whole article on designing the colour key; type: a whole article on font choice (titles only read here)                                                                                                                                                                                                                                             |
| 23  | Datawrapper: emphasize with colour                 | https://www.datawrapper.de/blog/emphasize-with-color-in-data-visualizations             | chart guidance        | charts, all                             | emphasis: grey for context and one accent for the point; palette: mute less important items by tint instead of a new hue; emphasis: soft pastel via lowered opacity                                                                                                                                                                                                                               |
| 24  | Datawrapper: fonts for charts                      | https://www.datawrapper.de/blog/fonts-for-data-visualization                            | chart guidance        | charts, all                             | type: plain sans-serif, regular for notes, bold only for titles and key values; type: default annotation 14px, below about 12px is too small; type: uppercase labels need 0.1 to 0.2em tracking and smaller size; type: tabular figures for numbers                                                                                                                                               |
| 25  | Datawrapper: text in charts                        | https://www.datawrapper.de/blog/text-in-data-visualizations                             | chart guidance        | charts, all                             | caption: title leads with the takeaway, subtitle holds the precise scope; emphasis: limit to two text levels (small grey, larger black); edge: label things directly instead of using a key; type: left-align long annotations                                                                                                                                                                    |
| 26  | IBM Carbon: data viz colour palettes               | https://carbondesignsystem.com/data-visualization/color-palettes/                       | design system         | charts                                  | palette: 14 categorical colours in a fixed order chosen for neighbour contrast, with a 4-colour short list; palette: four 10-step sequential ramps and two diverging pairs; palette: light and dark variants                                                                                                                                                                                      |
| 27  | Cloudflare: Workers reference architectures        | https://developers.cloudflare.com/workers/demos/                                        | vendor docs           | architecture                            | layout: 16 reference architectures grouped by theme (serverless, storage, AI, IoT, security); caption: each has a one-line summary before the picture; thin on drawing style                                                                                                                                                                                                                      |
| 28  | Vercel: how requests flow                          | https://vercel.com/docs/fundamentals/infrastructure                                     | vendor docs           | architecture, flow                      | layout: one lifecycle picture, then one section per stage in the same order; caption: alt text gives the whole flow in a sentence; emphasis: stage names double as headings                                                                                                                                                                                                                       |
| 29  | Stripe: tour of the API                            | https://docs.stripe.com/payments-api/tour                                               | vendor docs           | state, flow                             | layout: simple left-to-right status chain with one retry loop; caption: picture alt text and a text version beside it; density: only the happy path plus one loop                                                                                                                                                                                                                                 |
| 30  | Tremor: installation                               | https://www.tremor.so/docs/getting-started/installation                                 | design system         | charts                                  | thin: points to a Figma kit and an icon set, no defaults stated                                                                                                                                                                                                                                                                                                                                   |

## Patterns per diagram kind

Evidence is thinnest for sequence, class and ER, data structures and business frameworks (no source in this round styled them). Those sections lean on rows 4, 6, 9, 10 and the type and colour rows, and need a second pass.

### Architecture

Copy:

1. Zoned layout with labelled boundary boxes (account, region, subnet) and role colours: rows 2, 19, 20.
2. A title naming system and purpose, plus a compact legend for every line and border style: rows 2, 4, 19.
3. One or two flows per picture, dashed for return or async, open arrowheads, a 1pt minimum: rows 4, 19, 20.
   Avoid: vendor logos for generic boxes (row 4), colour as the only code (rows 2, 4), crossing lines and many flows in one picture (row 19), shadows and outer borders in a doc image (row 20).

### Flow and process

Copy:

1. Pastel fill by role with a darker stroke of the same hue: rows 6, 14, 15.
2. Elbow connectors with a label on every decision branch: rows 6, 13.
3. A takeaway-style title and one accent for the main path: rows 23, 25.
   Avoid: hand-drawn typeface and roughness (rows 6, 13), the pale-yellow default node fill (row 9), more than about four fill hues (row 23).

### Sequence

Copy:

1. Single-ended arrows, request and response as two lines: row 4.
2. Solid for sync, dashed for async, stated in a legend: row 4.
3. Numbered steps that match a text list beside it: rows 28, 29.
   Avoid: double-headed arrows (row 4), thin type (rows 20, 24).

### Class and ER

Copy:

1. Names only, grouped by module, with a title naming the scope: rows 2, 4.
2. Cardinality drawn as explicit end marks, labelled when unclear: row 4.
3. One accent for the entity being discussed, grey for the rest: row 23.
   Avoid: dumping every field (density), colour-only grouping.

### Charts

Copy:

1. Grey for context, one accent for the point: rows 23, 25.
2. Title as takeaway, small grey subtitle with scope and source: row 25.
3. A fixed-order categorical palette with neighbour contrast, light and dark: row 26.
   Avoid: a separate key when direct labels fit (row 25), thin or light type (row 24), more than a few hues (rows 23, 26).

### Data structures

Copy (inferred, no source styled these):

1. Equal-size cells with a visible stroke and a mono face for values, sans for names: rows 7, 24.
2. One accent for the active cell or pointer, grey for the rest: row 23.
3. Left-to-right for lists, top-down for trees, always labelled index below the cell.
   Avoid: hand-drawn wobble, tiny index text (row 20: 12px floor).

### Business frameworks

Copy (inferred):

1. Quadrant or matrix with a large centred title and one-line legend: rows 2, 25.
2. Soft tinted zones with a bold label in the corner: rows 6, 14.
3. Large type, few words per box: row 24.
   Avoid: dense text boxes, more than four tints.

## Needs owner sign-in

- Dribbble: search "system architecture diagram" returned an empty page without a session. Search terms: system architecture diagram; infographic flowchart; technical illustration.
- Behance: HTTP 403. Search terms: technical illustration; system architecture infographic.
- Pinterest: only a shell page without a session. Search terms: system architecture diagram; infographic flowchart; clean technical diagram.
- These three are the only places with pictures of finished work at scale. Owner could save 10 to 15 images to a private folder and name the ones liked.

## Blocked or empty (opened, no usable content)

- Structurizr docs notation page, AWS architecture-diagram-guidelines page, Google Cloud icons page (all 404 or moved), Apple HIG charts (script-only page, no text), Observable Plot marks and scales (HTTP 429), Datawrapper "fewer colours" and "colour key" URLs (404), tldraw palette reference (404), Whimsical, Linear and Cloudflare blog (search found no usable pages).

## Leads not opened (search results only, unverified)

tldraw reference pages for DefaultColorThemePalette and DefaultColorStyle, Whimsical help "getting started with flowcharts", Vercel "life of a request" blog series, Cloudflare Workers bindings canvas changelog, Eraser examples gallery. Fetch these next if a second pass is wanted.

**Second pass (2026-11-10, after the owner signed in to Pinterest in the browser pane):** 44 pictures looked at on Pinterest, Dribbble and Behance, in `docs/design/moodboard-community.md`. The sign-in list above is resolved; Dribbble and Behance needed none.
