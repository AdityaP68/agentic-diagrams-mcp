// Writer child for the race tests. Run with `node --experimental-transform-types --no-warnings writer.ts
// <outDir> <flat|daily> <write|publish> <durationMs>`. Prints `ready`, waits for `go` on stdin, then for the given
// time either alternates writeOutFile('race.png', A|B) or repeats publishOut of same.svg + same.png. Prints one JSON
// line { writes, errors } and exits 0 only when no call failed.
import { createInterface } from 'node:readline';
import { Sandbox } from '../../../src/sandbox.ts';
import { fixedNow, raceA, raceB, samePng, sameSvg } from './payloads.ts';

const [outDir, layout, mode, durationText] = process.argv.slice(2);
if (!outDir || (layout !== 'flat' && layout !== 'daily') || !mode || !durationText) {
  process.stderr.write('usage: writer.ts <outDir> <flat|daily> <write|publish> <durationMs>\n');
  process.exit(2);
}
const duration = Number(durationText);
const sb = new Sandbox({ readRoots: [outDir], outDir, outLayout: layout, now: fixedNow });
const a = raceA();
const b = raceB();
const svg = sameSvg();
const png = samePng();

function run(): void {
  const errors: string[] = [];
  let writes = 0;
  const end = Date.now() + duration;
  while (Date.now() < end) {
    try {
      if (mode === 'write') sb.writeOutFile('race.png', writes % 2 === 0 ? b : a);
      else
        sb.publishOut([
          { name: 'same.svg', data: svg },
          { name: 'same.png', data: png },
        ]);
      writes++;
    } catch (e) {
      const code = (e as { code?: unknown }).code;
      if (errors.length < 20) errors.push(typeof code === 'string' ? code : String(e));
      else errors[19] = 'more';
    }
  }
  process.stdout.write(`${JSON.stringify({ writes, errors })}\n`, () =>
    process.exit(errors.length === 0 ? 0 : 1),
  );
}

const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (line.trim() !== 'go') return;
  rl.close();
  run();
});
process.stdout.write('ready\n');
