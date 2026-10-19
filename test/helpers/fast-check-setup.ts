// Caps for every property test (vitest setupFiles): a synchronous property cannot be stopped by the test timeout, so
// fast-check itself must stop. A failure ends the run at once (no shrinking: shrinking nested `chain` arbitraries
// once ran for 14 hours); the report keeps the seed and path to replay and shrink by hand. Each property also stops
// starting new runs after a time limit (fewer runs, not a failure, so a loaded machine cannot make it flaky).
import fc from 'fast-check';

export const PROPERTY_TIME_LIMIT_MS = 20_000;

fc.configureGlobal({
  ...fc.readConfigureGlobal(),
  endOnFailure: true,
  interruptAfterTimeLimit: PROPERTY_TIME_LIMIT_MS,
  markInterruptAsFailure: false,
});
