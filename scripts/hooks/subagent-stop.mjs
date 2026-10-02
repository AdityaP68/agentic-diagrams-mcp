// Append the raw SubagentStop payload so the ledger can attribute subagent tokens later.
import { appendFileSync } from 'node:fs';
import { readPayload, root } from './lib.mjs';

const p = readPayload();
appendFileSync(
  `${root()}/docs/ledger/.subagent-events.jsonl`,
  JSON.stringify({ ts: new Date().toISOString(), ...p }) + '\n',
);
