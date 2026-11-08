# Anatomy research: sources for diagram cards and audience profiles (W13a)

Status: PARTIAL. Sources marked [fetched] were read on 2026-11-08 (second verification pass added arc42, Camunda DMN/BPMN docs, AWS/Azure icon pages, WCAG 1.4.1/1.4.11, Okabe-Ito, lean.org, C4 licence); sources marked [not fetched] are canonical works cited from background knowledge and every statement resting only on them carries "(unverified)". Proposals are ours, not the sources'.

## 1. Purpose and method

- Purpose: collect the rules that anatomy cards (per diagram kind) and audience profiles must encode, so each card field traces to a source or is labelled a proposal.
- Method: primary sources first (C4 site, OMG/W3C, NN/g, vendor icon guidance), then practitioner guides. Where only a secondary or practitioner source was reachable, the text says "practitioner opinion".
- "Our own words": cards store facts and conventions (what elements a diagram must show, which line style means what) as short original phrasing. No source text, figures, icons or example diagrams are copied; sources are linked, not embedded. Quotes are limited to one short quote per source.
- Derivation: source rule -> card field (required / recommended / forbidden element, notation, direction, title pattern, density) -> where checkable, a catalog rule (section 5).

Corrections (second pass):

- DMN: Collect is unordered and Rule order is the ordered multi-hit policy (Camunda); Unique with no matching rule is valid, so completeness is an optional check, not part of Unique. Aggregations are SUM, MIN, MAX, COUNT on one output column.
- Business Model Canvas: CC BY-SA 3.0 was not confirmed; the page shows Strategyzer copyright only. Section 7 changed.
- Wardley: licence version unconfirmed; only "creative commons" mentioned by Wikipedia.
- C4 licence: CC BY 4.0 now confirmed from the site footer.
- WCAG 1.4.11 (3:1 for UI components and graphics) and 1.4.1 now read directly.
- Icons: AWS page is silent on alteration; the "no alteration" rule is from the Azure terms (read) and community relays of AWS.
- BPMN: error boundary events must be interrupting in Camunda 8 (vendor-specific); lanes are not available inside subprocesses.

## 2. Key rules by area

### 2.1 Architecture

- C4 has four static levels (context, container, component, code) plus landscape, dynamic and deployment supporting views; context and container suffice for most teams [1].
- C4 checklist: title, clear diagram type and scope, key/legend; every element named, with abstraction level and purpose; technology shown where relevant; acronyms explained; every arrow labelled with intent; labels match arrow direction; colours, shapes, icons, border and line styles explained [2].
- C4 notation page: titles state type and scope; each element shows type, short responsibility and (for containers/components) technology; lines unidirectional; relationship labels specific, avoid a bare "Uses"; container-level relationships name the protocol; colour use consistent and safe for monochrome print and colour blindness; no numeric limits given [3].
- C4 itself is notation-independent [3]; the name "C4" is a model name (see licensing).
- AWS icon guidance (community-relayed, deck dates 2023-24): use current official icons unaltered (no crop, flip, rotate), build with nested groups first, preset arrows for flow, numbered black callouts for steps, centred labels under icons, text contrast 4.5:1 [4]. Practitioner guide: logical views use generic shapes, vendor icons are for physical/deployment views [4] (practitioner opinion).
- Azure Architecture Center: an architecture style is a set of constraints on allowed elements and relations; style pages pair a logical diagram with when-to-use text [5]. Azure/Google Cloud diagram-drawing rule sets were not found beyond this (unverified).
- arc42 documentation sections [6]: context view (business context lists every communication partner and the data or services exchanged, system as black box; technical context maps those exchanges to channels); building block view (static structure in levels: level 1 whole-system white box plus black boxes with responsibility and interfaces, deeper levels only for important, complex or risky parts); runtime view (a small set of architecturally significant scenarios, notation may be numbered steps, flowcharts, sequence diagrams, BPMN or state machines); deployment view (infrastructure, environments, and the mapping of building blocks onto it, nested UML deployment diagrams suggested but any node-and-channel notation allowed). ISO/IEC/IEEE 42010 (viewpoints answer stakeholder concerns; each view conforms to a viewpoint) [7] (unverified, page unreachable). Use: a card = a viewpoint; "question it answers" = the stakeholder concern.

### 2.2 Process and behaviour

- BPMN: start, intermediate and end events (catching or throwing); timers are catching only; error events caught as attached boundary events, thrown at path end [8].
- Gateways: exclusive routes one path (question before gateway, every outgoing path labelled); parallel splits need a matching merge; inclusive is hard to synchronise; event-based routes on first event; a gateway decides, it does not do work [8].
- Sequence flow stays within a pool; message flow crosses pools; lanes assign responsibility (person, role, department or system); collapsed pools hide detail; use subprocesses and link events to control size [8]. Practitioner style (Camunda): task rather than throwing message event for sends, avoid the multiple event [8] (practitioner opinion).
- Camunda 8 docs [8b]: a catching event pauses the token until it occurs; exclusive gateway picks one outgoing flow by data; parallel gateway activates all outgoing flows at once; lanes only at process or collaboration level, not inside a subprocess; an error boundary event attaches to a task and must be interrupting; an error end event throws, and an uncaught thrown error raises an incident; catch events need a static error code or none (catch-all), a scope cannot hold two catches with the same code [8b] (vendor docs, practitioner). Inclusive gateway, message flow and start/end/timer detail were not on the pages read. Normative BPMN spec: OMG BPMN 2.0.2 [9] (not fetched; unverified for details beyond [8] and [8b]).
- DMN hit policies as documented by Camunda 8 [10]: Unique (at most one rule may match; two matches make the table invalid and evaluation fails; no match at all is a valid result), Any (several may match but all outputs must be identical), First (output of the first match in table order), Rule order (all matches, in table order), Collect (all matches, order not guaranteed). Collect aggregations SUM, MIN, MAX, COUNT need a single output column; COUNT counts matching rules. Priority (P) and Output order (O) are DMN single-letter policies that rank by output-value priority; Camunda's page does not cover them, and completeness (every input combination matches a rule) and the formal meaning of overlapping were not on a readable page either (unverified, background knowledge; the OMG PDF could not be parsed).
- UML state machines: one initial pseudostate per region (filled circle), final state (circle with inner dot), transition label pattern event [guard] / action, choice as diamond with an [else] branch, fork/join bars [11] (unverified: uml-diagrams.org was unreachable and the earlier search-result sources were not read).
- Event storming: workshop format; notation (orange domain events, blue commands, yellow aggregates, etc.) is defined in Brandolini's book and starter kit, not on the home page [12] (colour mapping unverified).
- Sequence diagrams: lifelines, ordered messages, combined fragments alt/opt/loop/par with guards [13] (UML spec, not fetched; unverified).

### 2.3 Business

- Service blueprint (NN/g): rows are customer actions, frontstage actions, backstage actions, support processes, evidence; separated by lines of interaction, visibility and internal interaction; optional arrows, time, policy, emotion, metrics; one blueprint covers one journey and user goal and ties to a business goal [14].
- Customer journey map (NN/g): one actor, a scenario with goal, phases, actions/thoughts/emotions, touchpoints and channels, then opportunities and owners; start from a business goal; based on research [15].
- Value stream mapping: a diagram of material and information flow from order to delivery, drawn as a current-state map then a future-state map; records cycle time per process, lead time through the stream, and how each process is told what to do next [16] (Lean Enterprise Institute lexicon). The wait-time boxes and lead-time ladder layout were not on that page (unverified).
- Capability map: business capabilities named as noun phrases, grouped in layers (strategic, core, supporting), independent of org structure or IT [17] (BIZBOK, not fetched; unverified).
- Business Model Canvas: nine fixed blocks (segments, value propositions, channels, relationships, revenue streams, key resources, activities, partners, cost structure) [18] (not fetched; unverified). Licence: see section 7 (CC BY-SA not confirmed).
- Wardley map: anchor = user need at top; value chain below; vertical axis visibility; horizontal evolution Genesis, Custom, Product, Commodity; components drift right [19] (practitioner guides; Wikipedia piece flagged "citation needed").
- KPI/metric trees and OKR trees: root outcome decomposed into drivers, each with owner and measure; decomposition should be additive or multiplicative so parents compute from children [20] (practitioner opinion; unverified, no primary source found).
- RACI: at least one Responsible per task; "only one accountable" holds under some project-management theories, not universally; variants add Support, Verify, Sign-off [21]. Proposal: enforce one A as default, allow opt-out.

### 2.4 Communication and comprehension

- Working memory (unverified: abstract pages unreachable): about 4 chunks (Cowan), still debated against Miller's 7+/-2; later work suggests 3-5 and task dependence [22][23]. Proposal: target 4-7 top-level chunks, hard cap by profile.
- Edge crossings are the aesthetic with the strongest measured effect on task performance among those studied (Purchase et al.; follow-up by Purchase 1997) [24]. Implication: layout should minimise crossings; fewer long edges.
- Tufte data-ink principle, Cleveland-McGill perceptual ranking (position and length beat area and colour), Gestalt grouping (proximity, enclosure, similarity) [25][26][27] (not fetched; unverified). Use: enclosure for boundaries, position for order, colour never the sole carrier.
- Action titles and Minto's pyramid: title states the conclusion, body supports it [28] (not fetched; unverified, practitioner doctrine).
- WCAG 2.2: text contrast 4.5:1, large text 3:1; SC 1.4.11 requires 3:1 against adjacent colours for UI components and for the parts of graphics needed to understand content, logos exempt [29][29b]. SC 1.4.1 Use of Color: colour must not be the only way to convey information or distinguish elements; add shape, pattern, icon or text [30]. Colour-blind-safe palettes: the Okabe-Ito page describes a set of roughly eight colours (naming vermilion, bluish green, reddish purple, sky blue, blue), avoids the yellow-green range, and advises alternating warm and cool colours; exact values are not on the page text [31].

## 3. First-wave kinds

| Kind                                 | Sources                             | Must-show (sources agree)                                                                                      | Notation conventions                                          | Open questions                                                                                 |
| ------------------------------------ | ----------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| System context                       | [1][2][3]                           | the system as one box; people; external systems; labelled relationships; title; legend                         | person vs system shapes; internals hidden                     | do external-system shapes differ from the focal system by shade only (C4 does not mandate) [3] |
| Architecture block (containers)      | [1][2][3][5][6]                     | each container with type, responsibility, technology; relationships with protocol; boundary box                | nested enclosure for boundary; unidirectional labelled arrows | when to show datastores as separate shape; logical vs vendor icons [4]                         |
| Deployment                           | [1][4][6]                           | nodes, what runs on each, links; environment                                                                   | nested groups; vendor icons only here (practitioner) [4]      | icon licensing; one environment vs many per diagram                                            |
| Data flow / pipeline                 | [5][6] (unverified for DFD sources) | sources, transforms, stores, sinks; flow labels naming the data                                                | process vs store vs external entity shapes; left-to-right     | DFD (Gane-Sarson vs Yourdon) variants, no source fetched                                       |
| Event-driven map                     | [5][12]                             | producers, broker/topics, consumers, event names; no direct producer-consumer arrows                           | events as nouns in past tense (event storming) [12]           | event storming colours vs architecture-style view                                              |
| Authored sequence                    | [13]                                | participants, ordered messages, return values, fragments with guards                                           | solid sync, dashed return, alt/opt/loop frames                | max participants (proposal 6-7)                                                                |
| Business process with lanes          | [8][9]                              | start, end, tasks as verb-noun, lanes by role, labelled gateway outputs                                        | pool/lane; sequence vs message flow lines                     | depth of BPMN fidelity vs simplified flowchart for exec                                        |
| Decision logic                       | [8][10]                             | question, outcomes, all branches labelled; for tables: inputs, outputs, hit policy                             | decision flow or table                                        | tree vs DMN table for the same logic; completeness checking needs finite input domains         |
| Lifecycle (state)                    | [11]                                | initial, states, events, terminal; guards on branching                                                         | rounded states, labelled transitions                          | flat vs nested states for small audiences                                                      |
| Customer journey / service blueprint | [14][15]                            | actor, scenario, phases, actions, touchpoints; blueprint adds frontstage/backstage/support and the three lines | horizontal phases, swim rows, dashed lines                    | emotion curve inclusion; evidence row optional                                                 |
| Capability map                       | [17] (unverified)                   | noun-phrase capabilities in layers, no org units or systems                                                    | grid of boxes, enclosure                                      | level depth (2 or 3); heatmap colouring                                                        |
| KPI / metric tree                    | [20] (unverified)                   | root outcome, drivers, owner, unit, formula or relation                                                        | top-down or left-right tree                                   | additive vs multiplicative only, mixed trees                                                   |
| Org chart and RACI                   | [21]                                | roles, reporting lines; matrix of tasks x roles with one A                                                     | tree; matrix                                                  | named people vs roles; exactly-one-A rule contested [21]                                       |

## 4. Audience profiles (all values are PROPOSALS unless cited)

| Profile  | What sources say                                                                                                                     | Proposal                                                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| exec     | C4: context level suits non-technical; tell different stories to different audiences [1]; action titles [28]; working memory ~4 [22] | max 7 elements, abstraction context/capability, no paths/classes/protocols, legend required if more than 2 symbol types, takeaway title required, one highlighted path, no step numbers beyond 5, font >= 18 pt on 16:9 slide |
| business | NN/g: business goal drives maps [14][15]; plain vocabulary                                                                           | max 12 elements, process-level, no technical jargon, takeaway title, legend required, doc width, font >= 11 pt                                                                                                                |
| engineer | C4 containers need technology and protocol [3]                                                                                       | max 20 elements, container/component, technical vocabulary and protocols allowed, legend required, numbered steps allowed, README light/dark                                                                                  |
| newcomer | C4: diagram understandable without narrative [3]; chunk limits [22]                                                                  | max 9 elements, one level above the target, acronyms explained [2], legend required, numbered steps on main path                                                                                                              |
| ops      | deployment views [1][6]; AWS numbered callouts [4]                                                                                   | max 25 elements, deployment/runtime, environment and failure paths shown, legend required                                                                                                                                     |
| external | no technical terms (our rule); contrast [29]                                                                                         | max 8 elements, no internal names, no paths/classes/protocols, brand-neutral, takeaway title, legend required                                                                                                                 |
| learner  | step-by-step flows; working memory [22]; numbered callouts [4]                                                                       | max 8 elements per diagram, numbered steps required, one highlighted path, legend required, font >= 14 pt                                                                                                                     |

Frames: 16:9 slide (exec, external), doc width (business, newcomer, learner), README light/dark (engineer, ops). Minimum text contrast 4.5:1 and non-text 3:1 for all [29] (proposal for font sizes; no source fixes them).

## 5. Deterministically checkable rules

| Rule                                                                                                         | Source                         |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| Diagram has a title stating type and scope                                                                   | [3]                            |
| Legend present when more than one shape/line style is used                                                   | [2][3]                         |
| Every element has a non-empty label                                                                          | [2]                            |
| Every edge has a label; label not in the vague set ("uses", "calls", "data")                                 | [3]                            |
| Container-level edges carry a protocol/technology attribute                                                  | [3]                            |
| Containers/components carry a technology attribute                                                           | [3]                            |
| Edges are unidirectional unless marked bidirectional with two labels                                         | [3]                            |
| Process has at least one start and one end event                                                             | [8]                            |
| Every exclusive-gateway outgoing flow is labelled; gateway has a question label                              | [8]                            |
| Every parallel split has a matching join                                                                     | [8]                            |
| Sequence flow does not cross pools; cross-pool links are message flows                                       | [8]                            |
| Every task sits in exactly one lane                                                                          | [8]                            |
| Timer events are catching only; error end events only at path end; error boundary events interrupting        | [8][8b]                        |
| State machine has exactly one initial state per region, at least one final or a stated reason                | [11]                           |
| Every choice has an else branch; guards on branching transitions                                             | [11]                           |
| Every state reachable from initial; dead-end non-final states flagged                                        | [11] (reachability: our check) |
| Decision table with Unique policy has no overlapping rules; Any policy: overlapping rules have equal outputs | [10]                           |
| Decision table complete over declared input domains (optional check; Unique allows no match)                 | [10] (unverified)              |
| RACI: at least one R per row; exactly one A per row (configurable)                                           | [21]                           |
| Service blueprint has the five rows and three lines; one actor                                               | [14][15]                       |
| Journey map has one actor, a goal, and ordered phases                                                        | [15]                           |
| Capability labels are noun phrases without org-unit names                                                    | [17] (unverified)              |
| KPI tree: single root; every node has owner and unit                                                         | [20] (unverified)              |
| Element count <= profile maximum                                                                             | [22] (proposal)                |
| Text contrast >= 4.5:1, graphics >= 3:1                                                                      | [29][29b]                      |
| No information carried by colour only (each colour class also differs by shape, label or pattern)            | [30]                           |
| Takeaway title present for exec, business, external                                                          | [28] (proposal)                |
| Edge crossings count under a threshold; report count                                                         | [24]                           |
| Vendor icons used only in deployment kind and only unaltered (Azure: no crop, flip, rotate, distort)         | [4] (Azure page read)          |

## 6. Later-wave kinds

- Value stream: Lean Enterprise Institute value stream mapping [16].
- Wardley map: Wardley's book (CC BY-SA) and the practitioner guides [19].
- Business Model Canvas: Strategyzer, Business Model Generation [18].
- Threat model (DFD with trust boundaries): Microsoft STRIDE threat modelling guidance [32] (not fetched; unverified).
- ML system: Google "Hidden technical debt in ML systems" and Azure/AWS ML reference diagrams [33] (unverified).
- Integration map: Hohpe and Woolf, Enterprise Integration Patterns notation [34] (unverified).

## 7. Licensing notes

- C4: the model and notation are described on c4model.com; the site footer says the website and its example diagrams are licensed CC BY 4.0 [1b]. Using the name "C4" as a label is fine; do not copy site diagrams.
- BPMN, DMN, UML: OMG specifications (copyright OMG, standards are free to read). Restating element semantics as data is fine; avoid reproducing spec text or figures. Names are OMG marks (unverified).
- Business Model Canvas: the Strategyzer library page read says only that the template is free to download and share, with copyright held by Strategyzer AG, and links a separate copyright policy that was not read [18]. CC BY-SA 3.0 was NOT confirmed (earlier claim removed). Treat the layout as copyrighted: reference the canvas by name, attribute, do not copy its artwork, and have the owner check the policy page before shipping a canvas card.
- Wardley maps: Wikipedia says Wardley released his writing as a creative-commons book without naming the version [19]; CC BY-SA 4.0 is unconfirmed (unverified). Credit "Simon Wardley" in the card.
- Cloud vendor icons: AWS's icons page says customers and partners may use the assets in architecture diagrams, whitepapers, presentations, data sheets and posters, and asks for current icons; it does not address alteration and links separate site terms that were not read [4]. Azure's icon terms permit use in architecture diagrams, training materials or documentation only, reserve all other rights, forbid crop/flip/rotate/distortion and use to represent your own product, and recommend a product name near the icon [4c]. The Google Cloud icon page returned no readable terms (unverified). Consequence: permission is use in diagrams, not redistribution, so do not bundle vendor icons in the MCP; use generic shapes and let users supply icons.
- NN/g articles: copyrighted; we paraphrase only.
- Tufte, Cleveland-McGill, Minto: ideas are free; texts and figures are copyrighted.

## 8. Sources (accessed 2026-11-08)

1. C4 model, Diagrams. Simon Brown. https://c4model.com/diagrams [fetched]; licence footer read at https://c4model.com [1b]
2. C4 model, Review checklist. Simon Brown. https://c4model.com/diagrams/checklist [fetched]
3. C4 model, Notation. Simon Brown. https://c4model.com/diagrams/notation [fetched]
4. AWS Architecture Icons and diagram guidance (community relays of the AWS icon deck): https://aws.github.io/aws-networking-best-practices/community/conventions/ and https://dev.to/aws-builders/aws-architecture-diagrams-guidelines-595d ; official icons page https://aws.amazon.com/architecture/icons [community relays: search results only]; official page https://aws.amazon.com/architecture/icons/ [fetched; usage terms link not read]. [4c] Azure icons terms https://learn.microsoft.com/en-us/azure/architecture/icons/ [fetched]. Google Cloud https://cloud.google.com/icon-library [tried, unreachable: no readable terms]
5. Architecture styles, Azure Architecture Center. Microsoft. https://learn.microsoft.com/en-us/azure/architecture/guide/architecture-styles/ [fetched]
6. arc42 documentation template. Starke and Hruschka. https://arc42.org; read https://docs.arc42.org/section-3/ , /section-5/ , /section-6/ , /section-7/ [fetched]
7. ISO/IEC/IEEE 42010:2022 Architecture description. ISO. https://www.iso.org/standard/74393.html [not fetched]; http://www.iso-architecture.org/ieee-1471/defs.html [tried, unreachable: connection refused]
8. BPMN reference. Camunda. https://camunda.com/bpmn/reference/ [fetched; practitioner]
   8b. Camunda 8 docs: https://docs.camunda.io/docs/components/modeler/bpmn/bpmn-primer/ , .../bpmn/gateways/ (overview only), .../bpmn/error-events/ [fetched; practitioner]
9. Business Process Model and Notation 2.0.2. OMG. https://www.omg.org/spec/BPMN/2.0.2 [not fetched]
10. Decision Model and Notation 1.3. OMG. https://www.omg.org/spec/DMN/1.3/ [OMG PDF tried, unreadable (compressed PDF); Wikipedia DMN page tried, no hit policies; Trisotech URL tried, 404]. Camunda hit policies https://docs.camunda.io/docs/components/modeler/dmn/decision-table-hit-policy/ [fetched; practitioner]
11. UML state machine notation: spec excerpt https://www.site.uottawa.ca/~tcl/gradtheses/mnojoumian/ThesisFiles/FinalSpec/UML/15.3.8.html ; tutorial https://www.herongyang.com/UML/State-Machine-Diagram-Pseudostate-Notations.html [tried, unreachable: uml-diagrams.org certificate error; earlier search results only, not read]
12. EventStorming. Alberto Brandolini. https://www.eventstorming.com/ [fetched; notation not on page]
13. UML 2.5.1 interactions (sequence diagrams). OMG. https://www.omg.org/spec/UML/2.5.1 [not fetched]; https://www.uml-diagrams.org/sequence-diagrams-combined-fragment.html [tried, unreachable: certificate error]
14. Service Blueprints: Definition. Nielsen Norman Group. https://www.nngroup.com/articles/service-blueprints-definition/ [fetched]
15. Customer Journey Mapping 101. Nielsen Norman Group. https://www.nngroup.com/articles/customer-journey-mapping/ [fetched]
16. Learning to See. Rother and Shook, Lean Enterprise Institute. https://www.lean.org/lexicon-terms/value-stream-mapping/ [fetched]
17. Business Architecture Body of Knowledge (BIZBOK). Business Architecture Guild. https://www.businessarchitectureguild.org [not fetched]
18. Business Model Generation. Osterwalder and Pigneur, Strategyzer. https://www.strategyzer.com/library/the-business-model-canvas [fetched; no CC licence stated]
19. Wardley mapping: https://learnwardleymapping.com/ and https://en.wikipedia.org/wiki/Wardley_map ; Wardley, Wardley Maps (book); https://en.wikipedia.org/wiki/Wardley_map [fetched; secondary, licence only mentioned]. learnwardleymapping.com [search results only]
20. KPI and OKR tree guidance: no primary source found (unverified).
21. Responsibility assignment matrix. Wikipedia. https://en.wikipedia.org/wiki/Responsibility_assignment_matrix [fetched; secondary]
22. Cowan (2001). The magical number 4 in short-term memory. Behavioral and Brain Sciences. https://www.cambridge.org/core/journals/behavioral-and-brain-sciences/article/magical-number-4-in-shortterm-memory-a-reconsideration-of-mental-storage-capacity/44023F1147D4A1D44BDC0AD226838496 [tried, unreachable: PubMed requires cookies; search summary only]
23. Morra et al. (2024). Modelling working memory capacity. Journal of Cognition. https://journalofcognition.org/en/articles/10.5334/joc.387 [search summary only]; Miller (1956), The magical number seven (not fetched)
24. Purchase, Cohen, James (1996). Validating graph drawing aesthetics. LNCS 1027. https://link.springer.com/chapter/10.1007/BFb0021827 [search summary only; the 1997 finding is relayed by the search tool]
25. Tufte, The Visual Display of Quantitative Information (1983) [not fetched]
26. Cleveland and McGill (1984), Graphical perception, JASA https://www.jstor.org/stable/2288400 [tried, unreachable: page failed to load]
27. Gestalt principles of grouping, Wertheimer (1923); NN/g summary https://www.nngroup.com [not fetched]
28. Minto, The Pyramid Principle [not fetched]
29. Understanding SC 1.4.3 Contrast (Minimum). W3C. https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html [fetched]
    29b. Understanding SC 1.4.11 Non-text Contrast. W3C. https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html [fetched; 3:1 confirmed]
30. WCAG 2.2 SC 1.4.1 Use of Color. W3C. https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html [fetched]
31. Okabe and Ito, Color Universal Design palette. https://jfly.uni-koeln.de/color/ [fetched; figure with values not readable as text]
32. Threat modelling and STRIDE. Microsoft. https://learn.microsoft.com/en-us/azure/security/develop/threat-modeling-tool [not fetched]
33. Sculley et al. (2015), Hidden technical debt in machine learning systems. NeurIPS [not fetched]
34. Hohpe and Woolf, Enterprise Integration Patterns. https://www.enterpriseintegrationpatterns.com [not fetched]
