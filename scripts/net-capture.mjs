#!/usr/bin/env node
// Empirical network capture: starts the server WITHOUT any OS sandbox, drives every tool (scripts/tool-tour.mjs) and
// samples the server process and its child processes (the git runner) for open internet sockets with lsof for the
// whole tour. Any socket that is not loopback-to-loopback fails the run.
// What this proves and does not: the in-process guard refuses a connection before a socket exists, so a blocked
// attempt is never visible here; this check shows that nothing was left open that the guard let through, for any
// socket that lives at least one sample (about 30 ms: lsof itself takes about 10 ms). A socket opened and closed
// between samples is not seen. The guard (prevention) and the OS-level sandbox run (macOS sandbox-exec, Linux
// unshare) are the strong controls; this is corroboration.
// Needs lsof and pgrep (macOS and Linux). Usage: npm run net:capture
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { clearInterval, setInterval, setTimeout } from 'node:timers';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ensureBuilt } from './lib-built.mjs';
import { buildWorkspace, runTour } from './tool-tour.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
ensureBuilt(root);

const LOOPBACK = /^(?:127\.\d+\.\d+\.\d+|\[::1\]|localhost|::1)$/;

/** Hosts of an lsof `-Fn` name field: `local` or `local->remote`; the host is everything before the last colon. */
function endpointsOf(name) {
  return name.split('->').map((e) => e.replace(/:[^:\]]*$/, ''));
}
/** True when every endpoint of the socket is loopback (a wildcard listener `*` is NOT loopback). */
function isLoopbackOnly(name) {
  return endpointsOf(name).every((h) => LOOPBACK.test(h));
}

/** Names of internet sockets of `pids` (lsof exit 1 with no output means none; anything else is a failure). */
function socketsOf(pids) {
  if (pids.length === 0) return [];
  try {
    const out = execFileSync('lsof', ['-a', '-i', '-P', '-n', '-p', pids.join(','), '-Fn'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return out
      .split('\n')
      .filter((l) => l.startsWith('n'))
      .map((l) => l.slice(1));
  } catch (e) {
    if (e.status === 1 && !String(e.stdout ?? '').trim()) return [];
    throw new Error(
      `lsof failed (status ${e.status}): ${String(e.stderr ?? e.message).slice(0, 200)}`,
      { cause: e },
    );
  }
}

function childrenOf(pid) {
  try {
    return execFileSync('pgrep', ['-P', String(pid)], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .split('\n')
      .filter(Boolean)
      .map(Number);
  } catch {
    return []; // pgrep exits 1 when there is no child
  }
}

// positive control with a process that is NOT this script: one child listens on all interfaces and on loopback; the
// sampler and the classifier must tell them apart
const code =
  "const n=require('node:net');n.createServer().listen(0,'0.0.0.0');n.createServer().listen(0,'127.0.0.1');setTimeout(()=>{},20000);";
const probe = spawn(process.execPath, ['-e', code], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const seenByControl = socketsOf([probe.pid]);
probe.kill('SIGKILL');
if (
  !seenByControl.some((s) => !isLoopbackOnly(s)) ||
  !seenByControl.some((s) => isLoopbackOnly(s)) ||
  isLoopbackOnly('127.0.0.1:5000->1.2.3.4:443') ||
  !isLoopbackOnly('127.0.0.1:5000->127.0.0.1:6000')
) {
  process.stderr.write(`positive control failed: sampler saw ${JSON.stringify(seenByControl)}\n`);
  process.exit(3);
}

const work = join(root, 'work', 'scratch', `netcap-${process.pid}`);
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
if (!pid) {
  process.stderr.write('could not determine the server pid\n');
  process.exit(3);
}

const seen = new Set();
let samples = 0;
let sampleError;
const timer = setInterval(() => {
  try {
    samples++;
    for (const s of socketsOf([pid, ...childrenOf(pid)])) if (!isLoopbackOnly(s)) seen.add(s);
  } catch (e) {
    sampleError = e;
  }
}, 20);
const listed = (await client.listTools()).tools.map((t) => t.name);
const results = await runTour(client, work);
clearInterval(timer);
await client.close();
rmSync(work, { recursive: true, force: true });

const driven = new Set(results.map((r) => r.tool));
const undriven = listed.filter((n) => !driven.has(n));
const failed = results.filter((r) => !r.ok);
process.stdout.write(
  `tools driven: ${results.length} calls over ${driven.size} of ${listed.length} tools, failures: ${failed.length}\n`,
);
for (const f of failed) process.stdout.write(`  failed ${f.tool}: ${f.error}\n`);
for (const u of undriven) process.stdout.write(`  not driven: ${u}\n`);
process.stdout.write(`lsof samples: ${samples}; non-loopback sockets seen: ${seen.size}\n`);
for (const s of seen) process.stdout.write(`  ${s}\n`);
if (sampleError) process.stdout.write(`sampling error: ${sampleError.message}\n`);
process.exit(seen.size > 0 || failed.length > 0 || undriven.length > 0 || sampleError ? 1 : 0);
