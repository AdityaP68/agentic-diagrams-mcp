// Reader child for the atomic-output-writes race tests (plain JS, no project imports).
// Usage: node atomic-output-writes-reader.mjs <durationMs> <json: [{ "path": string, "hashes": string[] }]>
// Prints `ready`, waits for `go` on stdin, then reads every path in a loop for the given time. A read is bad when
// the bytes are not exactly one of the allowed payloads (by sha256) or the name is missing. Prints one JSON line
// { reads, bad, samples } and exits 0.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const duration = Number(process.argv[2]);
const targets = JSON.parse(process.argv[3] ?? '[]');

function run() {
  let reads = 0;
  let bad = 0;
  const samples = [];
  const end = Date.now() + duration;
  while (Date.now() < end) {
    for (const t of targets) {
      let what;
      try {
        const buf = readFileSync(t.path);
        const h = createHash('sha256').update(buf).digest('hex');
        if (!t.hashes.includes(h)) what = `len=${buf.length} first=${buf.length ? buf[0] : -1}`;
      } catch (e) {
        what = `error=${e && e.code ? e.code : 'unknown'}`;
      }
      reads++;
      if (what !== undefined) {
        bad++;
        if (samples.length < 10) samples.push(what);
      }
    }
  }
  process.stdout.write(`${JSON.stringify({ reads, bad, samples })}\n`, () => process.exit(0));
}

const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (line.trim() !== 'go') return;
  rl.close();
  run();
});
process.stdout.write('ready\n');
