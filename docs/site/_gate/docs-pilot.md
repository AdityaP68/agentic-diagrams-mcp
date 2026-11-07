# Gate packet: docs-pilot

Status: FAIL

## Red flags
- R10:finding:F1: open HIGH finding F1 (workflow)
- R10:finding:F13: open MEDIUM finding F13 (workflow)
- R10:finding:F14: open MEDIUM finding F14 (workflow)
- R10:finding:F4: open MEDIUM finding F4 (workflow)
- R10:finding:F7: open MEDIUM finding F7 (mcp)
- R10:finding:F8: open MEDIUM finding F8 (mcp)
- R12:metric:M10: metric M10 has n=0
- R12:metric:M11: metric M11 has n=0
- R12:metric:M12: metric M12 has n=0
- R12:metric:M13: metric M13 has n=0
- R6:isolation: isolation report missing or not ok

## Metrics (value, n, target)
- M1 fact accuracy, round 2 changed claims, first pass:...: 0.833 (n=66) target >= 0.97 NOT met
- M2 coverage of tools+config keys by mention (upper bo...: 1 (n=34) target >= 1 met
- M2b coverage of src folders by mention (upper bound; c...: 0.952 (n=21) target >= 0.9 met
- M3 newcomer answerability: round 1 value carried, ans...: 0.567 (n=30) target >= 0.85 NOT met
- M4 lay-reader clarity, lowest section (overview 4, pa...: 0.8 (n=2) target >= 0.8 met
- M5 diagram fit: both critics pass 7 of 14; disagreeme...: 0.5 (n=14) target >= 0.9 NOT met
- M7 cost: used / estimate (cumulative, 674k of 1.0M): 0.674 (n=12) target <= 1.4 met
- M7b failed diagram-mcp calls / diagrams drawn (0 of 13...: 0 (n=13) target < 0.05 met
- M8 analyzer value: round 1 value carried, not re-run ...: 0.5 (n=6) target >= 0.5 met
- M10 tool fit: calls not labelled in round 2: 0 (n=0) target >= 0.85 NOT met
- M11 tool payoff: not measured in round 2: 0 (n=0) target >= 0.6 NOT met
- M12 redundancy: not measured in round 2: 0 (n=0) target < 0.1 met
- M13 review economics: not measured in round 2: 0 (n=0) target < 0.5 met

## Cost
used 674065 of 1000000 (0.67x)

## Findings: mcp (2 open)
- F7 MEDIUM: analyze_calls cannot follow registerAll loop-variable dispatch: A3 drawn from re...
- F8 MEDIUM: analyze_types finds 0 types in the zod-defined IR and needs a directory path; A4...

## Findings: workflow (6 open)
- F1 HIGH: Round 2 fact-check found 11 wrong claims in rewritten text, many on security: re...
- F4 MEDIUM: M3 0.567: pages cover a narrow slice of the code; question bank also narrow; not...
- F13 MEDIUM: 31 terms still undefined on the pages (overview before its glossary, picture kin...
- F14 MEDIUM: 7 of 14 diagrams fail the critic: O2 and A6 too wide, A4 and A7 wrong kind, m7a ...
- 2 LOW not listed

## 10 claims to spot-check
- Configuration is loaded before the server is created | src/index.ts:10 | code: config = loadConfig();
- The data-structure code serves two tools | src/ds/render.ts:1 | code: // Main-thread orchestration for render_data_structure / render_algorithm_trace:...
- The git analyzer backs analyze_git | src/gitlog/analyze.ts:1 | code: // analyze_git: commit/branch graph plus churn and ownership tables. Mechanism a...
- The fast gate is typecheck, lint and unit tests | package.json:16 | code: "check": "npm run -s typecheck && npm run -s lint && npm run -s test:unit",
- Hard group cap is 20,000 | src/ir/schema.ts:7 | code: export const MAX_GROUPS = 20_000;
- Unit tests run through a guard script | package.json:14 | code: "test:unit": "node scripts/run-guarded.mjs vitest run",
- Goldens change only through one script | package.json:18 | code: "snapshots:update": "tsx scripts/snapshots-update.ts",
- The process entry loads the config before starting the serve... | src/index.ts:3 | code: import { loadConfig } from './config.ts';
- PNG output uses resvg WASM | package.json:72 | code: "@resvg/resvg-wasm": "2.6.2",
- The bill of materials is CycloneDX | docs/evidence/sbom.cdx.json:3 | code: "bomFormat": "CycloneDX",

## 5 diagrams to open
- docs/site/img/A3.png
- docs/site/img/A4.png
- docs/site/img/P1.png
- docs/site/img/A5.png
- docs/site/img/P2.png
