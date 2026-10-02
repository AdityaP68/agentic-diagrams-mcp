// Before compaction, stamp STATE.md so the next context knows a compaction happened.
import { appendFileSync } from 'node:fs';
import { readPayload, root } from './lib.mjs';

const p = readPayload();
appendFileSync(
  `${root()}/docs/STATE.md`,
  `\n> ${new Date().toISOString()} context compaction (${p.trigger ?? 'unknown'}). Agent: rewrite "Next steps" above with the current plan and open questions.\n`,
);
console.log(
  'Before compacting: update docs/STATE.md with current plan, open questions and next step.',
);
