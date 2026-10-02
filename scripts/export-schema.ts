// Writes schema/graph-ir.schema.json from the zod IR. `--check` fails when the file is out of date.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { graphJsonSchema } from '../src/ir/schema.ts';

const FILE = 'schema/graph-ir.schema.json';
const text = JSON.stringify(graphJsonSchema(), null, 2) + '\n';

if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(FILE, 'utf8');
  } catch {
    /* missing */
  }
  if (current !== text) {
    console.error(`${FILE} is out of date; run: npm run schema:export`);
    process.exit(1);
  }
} else {
  mkdirSync('schema', { recursive: true });
  writeFileSync(FILE, text);
}
