// docs:claims (R1, R7): every claim on a page cites path:line and a quoted identifier that is on that line.
import { pathToFileURL } from 'node:url';
import { Cannot, clean, codeUnit, finish, guarded, parseArgs, rootOf } from './lib.ts';
import { verifyPage } from './claimsLib.ts';

function main(): void {
  guarded('claims', 'R1', () => {
    const a = parseArgs(process.argv.slice(2), 'R1', ['--root'], ['--json']);
    if (a.positional.length === 0) throw new Cannot('R1', 'no page given');
    if (a.positional.length > 500) throw new Cannot('R1', 'more than 500 pages');
    const root = rootOf(a);
    const lines: string[] = [];
    const pages: { page: string; verified: number; total: number }[] = [];
    for (const p of a.positional) {
      const v = verifyPage(root, p);
      pages.push({ page: v.rel, verified: v.verified, total: v.total });
      for (const m of v.misses) lines.push(`R1 ${clean(v.rel)}:${m.row} ${m.reason}`);
    }
    pages.sort((x, y) => codeUnit(x.page, y.page));
    if (a.flags.has('--json')) {
      const verified = pages.reduce((s, x) => s + x.verified, 0);
      const total = pages.reduce((s, x) => s + x.total, 0);
      process.stdout.write(JSON.stringify({ pages, verified, total }) + '\n');
    }
    finish('claims', lines);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
