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
});
