// The eval runner never counts a run that did not reach the model as a pass (a failed or missing `claude` would
// otherwise make every negative prompt "pass").
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '../..');
const work = join(repo, 'work', 'scratch', `run-evals-test-${process.pid}`);
afterAll(() => rmSync(work, { recursive: true, force: true }));

function run(path: string, extra: string[] = []) {
  return spawnSync(
    process.execPath,
    [
      join(repo, 'scripts/run-evals.mjs'),
      '--ids',
      'imp-cycles,neg-sql',
      '--timeout',
      '20',
      ...extra,
    ],
    { encoding: 'utf8', env: { PATH: path, HOME: process.env.HOME ?? '' }, timeout: 90_000 },
  );
}
const summary = (out: string) => JSON.parse(out.split('\n').find((l) => l.startsWith('{"total"'))!);

describe('scripts/run-evals.mjs', () => {
  it('a claude that fails immediately gives invalid runs and exit code 2, not passes', () => {
    const bin = join(work, 'fail');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'claude'), '#!/bin/sh\necho "Invalid API key" >&2\nexit 1\n');
    chmodSync(join(bin, 'claude'), 0o755);
    const r = run(`${bin}:${dirname(process.execPath)}:/usr/bin:/bin`);
    expect(r.status).toBe(2);
    expect(summary(r.stdout)).toMatchObject({ total: 2, invalid: 2, passed: 0 });
  });

  it('a missing claude binary is invalid too, without a crash', () => {
    const r = run(dirname(process.execPath));
    expect(r.status).toBe(2);
    expect(summary(r.stdout)).toMatchObject({ total: 2, invalid: 2, passed: 0 });
    expect(r.stderr).not.toMatch(/at .*\.mjs:\d+/);
  });

  it('a bad --concurrency falls back to a working default', () => {
    const r = run(dirname(process.execPath), ['--concurrency', 'abc']);
    expect(summary(r.stdout).total).toBe(2);
  });

  /** A claude stand-in that makes one decisive call (or none) and then ends the turn normally. */
  function fakeClaude(name: string, toolUse?: string): string {
    const bin = join(work, name);
    mkdirSync(bin, { recursive: true });
    const call = toolUse
      ? `echo '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"${toolUse}","input":{}}]}}'\n`
      : `echo '{"type":"result","is_error":false}'\n`;
    writeFileSync(join(bin, 'claude'), `#!/bin/sh\n${call}`);
    chmodSync(join(bin, 'claude'), 0o755);
    return `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`;
  }
  function runIds(path: string, ids: string, extra: string[] = []) {
    return spawnSync(
      process.execPath,
      [join(repo, 'scripts/run-evals.mjs'), '--ids', ids, '--timeout', '20', ...extra],
      { encoding: 'utf8', env: { PATH: path, HOME: process.env.HOME ?? '' }, timeout: 90_000 },
    );
  }

  it('a valid but WRONG decisive tool call is a scored failure: exit code 1 (audit F4)', () => {
    const path = fakeClaude('wrong', 'mcp__diagram-mcp__render_data_structure');
    const r = runIds(path, 'imp-cycles');
    expect(summary(r.stdout)).toMatchObject({ total: 1, invalid: 0, passed: 0 });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/below/);
  });

  it('the expected tool passes: exit code 0', () => {
    const path = fakeClaude('right', 'mcp__diagram-mcp__analyze_imports');
    const r = runIds(path, 'imp-cycles');
    expect(summary(r.stdout)).toMatchObject({ total: 1, passed: 1 });
    expect(r.status).toBe(0);
  });

  it('a negative prompt that uses a diagram tool fails the negative threshold', () => {
    const path = fakeClaude('neg-wrong', 'mcp__diagram-mcp__analyze_imports');
    expect(runIds(path, 'neg-sql').status).toBe(1);
    const ok = runIds(fakeClaude('neg-ok'), 'neg-sql');
    expect(summary(ok.stdout)).toMatchObject({ total: 1, passed: 1 });
    expect(ok.status).toBe(0);
  });

  it('explicit thresholds are honored in both directions', () => {
    const path = fakeClaude('wrong2', 'mcp__diagram-mcp__render_data_structure');
    expect(runIds(path, 'imp-cycles', ['--min-positive', '0']).status).toBe(0);
    const right = fakeClaude('right2', 'mcp__diagram-mcp__analyze_imports');
    expect(runIds(right, 'imp-cycles', ['--min-positive', '1']).status).toBe(0);
  });

  it('thresholds fail a partial pass rate and apply to negatives too (review M2)', () => {
    // imp-cycles expects analyze_imports; the second positive id gets the same call and (probably) fails
    const right = fakeClaude('half', 'mcp__diagram-mcp__analyze_imports');
    const ids = 'imp-cycles,neg-sql';
    // neg-sql fails (a diagram tool is used), so with the default 0.9 the run fails ...
    expect(runIds(right, ids).status).toBe(1);
    // ... and lowering only the negative threshold lets it pass, so it is parsed and honored
    expect(runIds(right, ids, ['--min-negative', '0']).status).toBe(0);
    // raising the positive threshold on a wrong call fails
    const wrong = fakeClaude('wrong3', 'mcp__diagram-mcp__render_data_structure');
    expect(runIds(wrong, 'imp-cycles', ['--min-positive', '0.5']).status).toBe(1);
    expect(runIds(wrong, 'imp-cycles', ['--min-negative', '1.5']).status).toBe(2);
  });

  it('empty or non-decimal thresholds and bad --limit are rejected (review L1, L2)', () => {
    const p = fakeClaude('any3');
    expect(runIds(p, 'imp-cycles', ['--min-positive', '']).status).toBe(2);
    expect(runIds(p, 'imp-cycles', ['--min-positive', '0x1']).status).toBe(2);
    expect(runIds(p, 'imp-cycles', ['--limit', '-1']).status).toBe(2);
    expect(runIds(p, 'imp-cycles', ['--limit', 'abc']).status).toBe(2);
  });

  it('an empty selection is rejected, not reported as success', () => {
    const r = runIds(fakeClaude('any'), 'no-such-id');
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/no prompts/);
  });

  it('a malformed threshold is rejected', () => {
    const r = runIds(fakeClaude('any2'), 'imp-cycles', ['--min-positive', '2']);
    expect(r.status).toBe(2);
  });
});
