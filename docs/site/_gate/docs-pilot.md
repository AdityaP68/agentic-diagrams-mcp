# Gate packet: docs-pilot

Status: FAIL

## Red flags
- R10:finding:F1: open HIGH finding F1 (workflow)
- R10:finding:F2: open MEDIUM finding F2 (workflow)
- R10:finding:F3: open MEDIUM finding F3 (workflow)
- R10:finding:F4: open MEDIUM finding F4 (workflow)
- R10:finding:F5: open MEDIUM finding F5 (workflow)
- R10:finding:F6: open MEDIUM finding F6 (workflow)
- R10:finding:F7: open MEDIUM finding F7 (mcp)
- R10:finding:F8: open MEDIUM finding F8 (mcp)
- R10:finding:F9: open MEDIUM finding F9 (mcp)
- R12:metric:M11: metric M11 has n=0
- R5:leaks: 5 leak hit(s) under docs/site
- R6:isolation: isolation report missing or not ok

## Metrics (value, n, target)
- M1 fact accuracy: confirmed/(confirmed+wrong), 6 unve...: 0.931 (n=145) target >= 0.97 NOT met
- M2 coverage of tools+config keys by mention (upper bo...: 1 (n=32) target >= 1 met
- M2b coverage of src folders by mention (upper bound): 1 (n=21) target >= 0.9 met
- M3 newcomer answerability (orchestrator-graded, 17 of...: 0.567 (n=30) target >= 0.85 NOT met
- M4 lowest lay-reader clarity (parts 3 of 5): 0.6 (n=2) target >= 0.8 NOT met
- M5 diagram fit, first critic (7 of 14); repeat critic...: 0.5 (n=14) target >= 0.9 NOT met
- M7 cost: output tokens used / estimate: 0.201 (n=12) target <= 1.4 met
- M7b failed diagram-mcp calls / calls: 0.156 (n=32) target < 0.05 NOT met
- M8 structures where analyzer wins or ties the reader: 0.5 (n=6) target >= 0.5 met
- M10 tool fit: right / labelled calls: 0.96 (n=418) target >= 0.85 met
- M11 tool payoff (no delivered list built; not measured...: 0 (n=0) target >= 0.6 NOT met
- M12 redundancy: top-5 patterns tokens / all tokens (lo...: 0.123 (n=423) target < 0.1 NOT met
- M13 review tokens / generation tokens (trace tokens): 0.54 (n=5) target < 0.5 NOT met

## Cost
used 200877 of 1000000 (0.20x)

## Findings: mcp (4 open)
- F7 MEDIUM: analyze_calls cannot follow registerAll loop-variable dispatch: one node, no edg...
- F8 MEDIUM: analyze_types finds 0 types in the zod-defined IR and needs a directory path; A4...
- F9 MEDIUM: render readability: 130-edge hairball (A2), 6 of 35 bar labels (P3), truncated p...
- 1 LOW not listed

## Findings: workflow (8 open)
- F1 HIGH: 5 wrong security-relevant body sentences (guard caveat, single write path, sandb...
- F2 MEDIUM: Bash used 11 times by page and lay writers despite the no-Bash prompt; tool limi...
- F3 MEDIUM: isolation.json gaps: ToolSearch, SubagentHandback, transform_graph, diagram-out ...
- F4 MEDIUM: M3 0.57: pages cover a narrow slice of the code; question bank also narrow (12 f...
- F5 MEDIUM: M4: parts section 3 of 5, about 60 undefined terms, milestone codes (m7a) appear...
- F6 MEDIUM: critics disagree on 5 of 14 diagrams; M5 rubric needs sharpening before the numb...
- 2 LOW not listed

## 10 claims to spot-check
- The sandbox is the only way code touches the filesystem | src/sandbox.ts:1 | code: // Sandbox: the only way analyzers/renderers touch the filesystem. Deny by defau...
- Configuration is loaded before the server is created | src/index.ts:10 | code: config = loadConfig();
- The data-structure code serves two tools | src/ds/render.ts:1 | code: // Main-thread orchestration for render_data_structure / render_algorithm_trace:...
- The git analyzer backs analyze_git | src/gitlog/analyze.ts:1 | code: // analyze_git: commit/branch graph plus churn and ownership tables. Mechanism a...
- The fast gate is typecheck, lint and unit tests | package.json:16 | code: "check": "npm run -s typecheck && npm run -s lint && npm run -s test:unit",
- Hard group cap is 20,000 | src/ir/schema.ts:7 | code: export const MAX_GROUPS = 20_000;
- Unit tests run through a guard script | package.json:14 | code: "test:unit": "node scripts/run-guarded.mjs vitest run",
- Goldens change only through one script | package.json:18 | code: "snapshots:update": "tsx scripts/snapshots-update.ts",
- The process entry loads the config before starting the serve... | src/index.ts:3 | code: import { loadConfig } from './config.ts';
- PNG output uses resvg WASM | package.json:72 | code: "@resvg/resvg-wasm": "2.6.2",

## 5 diagrams to open
- docs/site/img/A3.png
- docs/site/img/A4.png
- docs/site/img/P1.png
- docs/site/img/A5.png
- docs/site/img/P2.png
