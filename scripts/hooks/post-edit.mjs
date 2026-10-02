// Format, lint-fix and typecheck after an edit. Failures go to stderr with exit 2.
import { spawnSync } from 'node:child_process';
import { readPayload, root } from './lib.mjs';

const p = readPayload();
const f = p.tool_input?.file_path ?? '';
const cwd = root();
const run = (args) => spawnSync('npx', ['--no-install', ...args], { cwd, encoding: 'utf8' });
if (/\.(ts|mts|js|mjs|json|md)$/.test(f) && !/package-lock\.json$/.test(f))
  run(['prettier', '--write', f]);
if (/\.(ts|mts|js|mjs)$/.test(f)) {
  const l = run(['eslint', '--fix', f]);
  const t = /\.m?ts$/.test(f)
    ? run(['tsc', '--noEmit', '--incremental', '--tsBuildInfoFile', '.tsbuildinfo'])
    : { status: 0, stdout: '' };
  if (l.status || t.status) {
    process.stderr.write(`${l.stdout}${t.stdout}`.slice(0, 4000));
    process.exit(2);
  }
}
