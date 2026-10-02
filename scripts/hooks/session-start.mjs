import { readFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { root } from './lib.mjs';

const r = root();
const read = (f) =>
  existsSync(`${r}/${f}`) ? readFileSync(`${r}/${f}`, 'utf8') : `(missing ${f})`;
const sh = (c) => {
  try {
    return execSync(c, { cwd: r, encoding: 'utf8' });
  } catch {
    return '';
  }
};
console.log('## docs/STATE.md\n' + read('docs/STATE.md'));
console.log('## git status -sb\n' + sh('git status -sb'));
console.log(
  '## lessons.md (last 20 lines)\n' + read('docs/lessons.md').split('\n').slice(-20).join('\n'),
);
