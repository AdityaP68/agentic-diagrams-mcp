# analyze_bpmn

BPMN 2.0 XML to a process Graph IR. Common behavior: `analyze_common.md`. XML is parsed safely: DTDs and entities are refused, nesting depth and element counts are capped.

## Input

`{ path?, respectGitignore?, render?, theme?, rankdir?, preview?, name? }`. Directory mode reads `*.bpmn`, `*.bpmn2` and `*.xml` files; `.xml` files must contain a `definitions` element in their first 4 KiB, otherwise they are `skipped.unclassified`. A single file is parsed regardless of name; a well-formed XML document without a `definitions` root is counted in `files.skipped.unclassified`.

## Safety (parse errors, the file is skipped and counted in `parseErrors`)

`DTD_NOT_ALLOWED` (any `<!...>` construct other than comments and CDATA: DOCTYPE, ENTITY, ELEMENT), `XML_TOO_DEEP` (more than 64 open elements), `XML_TOO_MANY_ELEMENTS` (more than 100,000), `XML_MALFORMED` (unbalanced or invalid markup; `line` when known), `XML_PARSE_FAILED`. Entities are not processed by the parser; only the five predefined entities and numeric character references are decoded in names (single pass). Namespace prefixes (`bpmn:`, `bpmn2:`, `semantic:`, none) are ignored. `bpmndi` diagram interchange is ignored for layout (layout comes from the renderer) and only counted (`diagramShapes`).

## IR

Scope = relative file path; node id `bpmn:<file>:<element id>`.

- Groups: a participant with a process in the same file gives `group:participant:<file>:<participantId>` (label = participant name, else id); a process without participant gives `group:process:<file>:<processId>` (label = process name, else id). Lanes (also nested through `childLaneSet`) give `group:lane:<file>:<laneId>` with the participant/process group (or the parent lane) as parent, label = lane name else id. A sub-process (`subProcess`, `transaction`, `adHocSubProcess`) gives `group:sub:<file>:<id>` (label = its name else id, parent = the group of the sub-process node) that holds its inner flow nodes.
- Node `group` = deepest lane that lists it in `flowNodeRef`, else its container group (process/participant group, or the sub-process group).
- Flow node: kind = the element name (`task`, `userTask`, `serviceTask`, `scriptTask`, `sendTask`, `receiveTask`, `manualTask`, `businessRuleTask`, `callActivity`, `subProcess`, `transaction`, `adHocSubProcess`, `startEvent`, `endEvent`, `intermediateCatchEvent`, `intermediateThrowEvent`, `boundaryEvent`, `exclusiveGateway`, `inclusiveGateway`, `parallelGateway`, `eventBasedGateway`, `complexGateway`, `dataObject`, `dataObjectReference`, `dataStoreReference`); label = its `name` with whitespace runs collapsed (else the element id); attrs `bpmnId`, `file`, and when applicable `eventDefinition` (comma-joined, sorted: element names ending `EventDefinition` without that suffix, e.g. `timer`, `message`), `attachedTo` (boundary events), `cancelActivity` (false only), `triggeredByEvent` (true only), `calledElement`, `default` (default flow id of a gateway/activity), `loop` (`multiInstance` | `standard`).
- Participant node (`kind: "participant"`): created for pools that have no process in the file (black boxes), and for any pool addressed by a message flow. A pool whose `processRef` names a process missing from the file is an unresolved participant node, reason `undefined-process`.
- Edges: sequence flow `kind: "sequence"`; message flow `kind: "message"`; boundary event to its host `kind: "attached"`. Sequence and message flow edges have id `flow:<file>:<flowId>`, label = flow name, attrs `bpmnId`, `conditional: true` (has a `conditionExpression`; the expression itself is never captured), `default: true` (the flow is the source's default flow). Edges are not deduplicated.
- Elements without `id` get a synthetic id `#auto<n>`, no `bpmnId` attr, and are counted in `unsupported["element without id"]`.

## Unresolved

`undefined-element`: a flow or boundary reference to an id that is not in the file. Placeholder node id `unresolved:bpmn:<file>:<ref>`, `kind: "element"`, label = the ref, no group; the edge is unresolved too. `undefined-process` as above.

## Summary fields

`processes`, `participants`, `lanes`, `sequenceFlows`, `messageFlows`, `elements` (`{ <kind>: n }` sorted, flow nodes), `diagramShapes`. `unsupported`: process children that are not handled (for example `textAnnotation`, `association`, `group`, `dataInputAssociation`, `dataOutputAssociation`, counted by element name), `element without id`, `sequenceFlow without endpoints`, `messageFlow without endpoints`, `process without id`.
