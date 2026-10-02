---
name: token-ledger
description: How to record per-task token usage and baseline estimates.
---

- Tasks are planned in `docs/ledger/tasks.jsonl` (via `npm run ledger -- plan <file.json>`; never hand-edit the file).
- Start a task: `npm run ledger -- start <task-id>` (writes `.current.json`); the Stop hook records actuals each turn (latest line per task wins).
- Manual: `npm run ledger -- record <task-id> --transcript <path> --rework N --tests N --notes "..."`.
- Fresh = input + cache write + output (incl. subagents). Cache reads are reported separately.
- Baseline: `plan-time` until calibrated; then `actual * class_multiplier` (see `docs/ledger/calibration.md`).
- Report: `npm run ledger:report`. No prices are hardcoded; convert at report time from the current price sheet.
- Past 1.5x the estimate: stop and report why.
