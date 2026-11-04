// Format, lint-fix and typecheck after an edit. Failures go to stderr with exit 2.
// Only problems in the edited file are returned: while a change spans several files the rest of the project is
// legitimately broken, and repeating those errors after every edit only fills the context.
import { spawnSync } from 'node:child_process';
import { relative, resolve } from 'node:path';
import { isMain, readPayload, root } from './lib.mjs';

/** Keep the tsc lines that belong to `rel`, plus the indented continuation lines under them. */
export function onlyFile(output, rel) {
  const keep = [];
  let on = false;
  for (const line of output.split('\n')) {
    if (/^\S.*\(\d+,\d+\): /.test(line)) on = line.startsWith(`${rel}(`);
    if (on && line) keep.push(line);
  }
  return keep.join('\n');
}

export function postEdit(p, cwd = root()) {
  const f = p.tool_input?.file_path ?? '';
  const run = (args) => spawnSync('npx', ['--no-install', ...args], { cwd, encoding: 'utf8' });
  if (/\.(ts|mts|js|mjs|json|md)$/.test(f) && !/package-lock\.json$/.test(f))
    run(['prettier', '--write', f]);
  if (!/\.(ts|mts|js|mjs)$/.test(f)) return '';
  const rel = relative(cwd, resolve(cwd, f)).split('\\').join('/');
  const l = run(['eslint', '--fix', f]);
  const t = /\.m?ts$/.test(f)
    ? run(['tsc', '--noEmit', '--incremental', '--tsBuildInfoFile', '.tsbuildinfo'])
    : { status: 0, stdout: '' };
  const own = t.status ? onlyFile(t.stdout, rel) : '';
  const lint = l.status ? l.stdout : '';
  return `${lint}${own}`.slice(0, 2000);
}

if (isMain(import.meta.url)) {
  const out = postEdit(readPayload());
  if (out) {
    process.stderr.write(out);
    process.exit(2);
  }
}
