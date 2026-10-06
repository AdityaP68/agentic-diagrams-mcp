#!/usr/bin/env node
// Empirical network capture: starts the server WITHOUT any OS sandbox, drives every tool (scripts/tool-tour.mjs)
// and samples the server process (and its children) for open network sockets with lsof every 20 ms. Any socket
// that is not a unix-domain socket or a loopback address fails the run. The in-process guard would already refuse
// the attempt; this check shows that nothing is even opened. Needs lsof (macOS and Linux have it).
// Usage: npm run net:capture
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { clearInterval, setInterval } from 'node:timers';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { buildWorkspace, runTour } from './tool-tour.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const work = join(root, 'diagram-out', `netcap-${process.pid}`);
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
buildWorkspace(work);

const env = {};
for (const [k, v] of Object.entries(process.env))
  if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(root, 'bin/diagram-mcp.mjs')],
  env: { ...env, DIAGRAM_MCP_OUT_DIR: join(work, 'out'), DIAGRAM_MCP_READ_ROOTS: work },
  cwd: root,
  stderr: 'pipe',
});
const client = new Client({ name: 'netcap', version: '0.0.0' });
await client.connect(transport);
const pid = transport.pid;

// positive control: the sampler must see a non-loopback listener when one exists (this script itself is not guarded)
const control = createServer();
await new Promise((r) => control.listen(0, '0.0.0.0', r));
const probe = execFileSync('lsof', ['-a', '-i', '-P', '-n', '-p', String(process.pid), '-Fn'], {
  encoding: 'utf8',
});
control.close();
if (!/^n\*:\d+/m.test(probe) && !/^n0\.0\.0\.0:\d+/m.test(probe)) {
  process.stderr.write(
    'positive control failed: lsof did not show a listening non-loopback socket\n',
  );
  process.exit(3);
}

const seen = new Set();
let samples = 0;
function sample() {
  let out;
  try {
    // -a: AND the filters; -i: internet sockets only; -P -n: no name resolution; children of the server included
    out = execFileSync('lsof', ['-a', '-i', '-P', '-n', '-p', String(pid), '-Fn'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return; // lsof exits 1 when it finds nothing
  }
  samples++;
  for (const line of out.split('\n'))
    if (line.startsWith('n') && !/^n(?:127\.0\.0\.1|\[::1\]|localhost)[:\]]/.test(line))
      seen.add(line.slice(1));
}
const timer = setInterval(sample, 20);
const results = await runTour(client, work);
clearInterval(timer);
await client.close();
rmSync(work, { recursive: true, force: true });

const failed = results.filter((r) => !r.ok);
process.stdout.write(
  `tools driven: ${results.length} calls (${new Set(results.map((r) => r.tool)).size} distinct tools), failures: ${failed.length}\n`,
);
for (const f of failed) process.stdout.write(`  ${f.tool}: ${f.error}\n`);
process.stdout.write(
  `lsof samples with internet sockets: ${samples}; non-loopback endpoints seen: ${seen.size}\n`,
);
for (const s of seen) process.stdout.write(`  ${s}\n`);
process.exit(seen.size > 0 || failed.length > 0 ? 1 : 0);
