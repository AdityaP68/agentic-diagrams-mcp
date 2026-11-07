# Task 4: failed model evaluations no longer exit 0 (audit F4)

## Problem and invariant

`scripts/run-evals.mjs` exited non-zero only for invalid runs (never reached the model). A valid but wrong decisive tool call scored 0/1 and exited 0, so a gate relying on the exit status would accept it. Invariant: exit 0 only when the positive and negative pass rates meet explicit thresholds; a scored failure exits 1; an unusable run exits 2.

## Before (captured before the edit)

`test/m9/run-evals.test.ts` with a stand-in `claude` that makes one valid but wrong call (`render_data_structure` for `imp-cycles`): old script printed `passed: 0` and exited 0. Also red: negative prompt using a diagram tool exited 0; empty selection (`--ids no-such-id`) did not exit 2; a threshold of 2 was accepted.

## Design decision

Thresholds `--min-positive` and `--min-negative`, default 0.9 each (exit criterion 6 in `docs/evidence/exit-criteria.md` asks 90%), validated to 0..1 (else exit 2). Each category is judged on its own and only when it has prompts, so a run of negatives only is not failed for lacking positives. An empty selection exits 2 with a message. Invalid runs keep exit 2 and take precedence. Rejected: a single combined pass rate (a model that never calls the tool still passes on negatives).

## After

11 of 11 tests in `test/m9/run-evals.test.ts` and `evals.test.ts` pass, including the previous invalid-run cases unchanged.

## Verification and limits

Real model runs stay owner-run (`npm run evals`); the tests use a shell stand-in. Defaults are a policy choice taken from the exit criterion, not a measured baseline: the first real run may need `--min-positive` adjusted, with the reason recorded.

## Design practice learned

A gate is only as strong as the weakest exit path: test the scored-failure path separately from the infrastructure-failure path.

## Independent review (Opus, read-only)

- M2 (fixed): the threshold tests only covered exit 0. Added: partial pass fails by default, `--min-negative` honored and range-checked, `--min-positive 0.5` on a wrong call still fails.
- L1 (fixed): `--min-positive ""` and `0x1` were accepted by `Number()`; thresholds must now be a decimal 0..1.
- L2 (partly fixed): `--limit` must be a whole number (exit 2). Unknown ids and misspelled flags are still ignored (accepted, owner-run script).
- L3/L4 (accepted): a category with no prompts is not scored; a crash after scoring exits 1, not 2.
