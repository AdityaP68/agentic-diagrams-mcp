#!/usr/bin/env node
// A two-call check before any trial (a few cents with haiku): does `claude -p` start with the trial flags under each
// condition, is the diagram server connected and the skill visible, how many tools does each condition give the
// model, and what does a trivial prompt cost with and without the plugin (the fixed price of having it installed).
// Run from a normal terminal: inside a Claude session `claude -p` returns an empty synthetic reply.
//   node scripts/trial/probe.mjs [--repos-dir <path>] [--model haiku]
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest, totalTokens } from './lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const reposDir = resolve(arg('repos-dir', join(root, 'diagram-out/trial/repos')));
const model = arg('model', 'haiku');
const { common, conditions } = JSON.parse(
  readFileSync(join(root, 'test/trials/conditions.json'), 'utf8'),
);
const repoDir = join(reposDir, 'axios');
const work = join(root, 'diagram-out/trial/probe');
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

for (const [id, c] of Object.entries(conditions)) {
  const mcp = join(work, `${id}-mcp.json`);
  writeFileSync(
    mcp,
    JSON.stringify({
      mcpServers: c.mcp
        ? {
            'diagram-mcp': {
              command: process.execPath,
              args: [join(root, 'bin/diagram-mcp.mjs')],
              env: {
                DIAGRAM_MCP_READ_ROOTS: repoDir,
                DIAGRAM_MCP_OUT_DIR: join(work, `${id}-out`),
              },
            },
          }
        : {},
    }),
  );
  const skill = join(work, 'skill-plugin');
  if (c.skill) {
    mkdirSync(join(skill, '.claude-plugin'), { recursive: true });
    mkdirSync(join(skill, 'skills/diagrams'), { recursive: true });
    writeFileSync(
      join(skill, '.claude-plugin/plugin.json'),
      JSON.stringify({ name: 'diagram-skill', version: '0.0.0', description: 'trial: skill only' }),
    );
    cpSync(join(root, 'plugin/skills/diagrams/SKILL.md'), join(skill, 'skills/diagrams/SKILL.md'));
  }
  const args = [
    '-p',
    'Reply with the single word ok.',
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    model,
    '--max-budget-usd',
    '0.2',
    ...common.claudeArgs,
    '--mcp-config',
    mcp,
    '--allowedTools',
    [...common.allowedTools, ...(c.extraAllowed ?? [])].join(' '),
    ...(c.skill ? ['--plugin-dir', skill] : []),
  ];
  const r = spawnSync('claude', args, {
    cwd: repoDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 180_000,
  });
  const lines = (r.stdout ?? '').split('\n').filter(Boolean);
  const d = digest(lines);
  const init =
    lines
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return {};
        }
      })
      .find((o) => o.type === 'system' && o.subtype === 'init') ?? {};
  console.log(`\ncondition ${id}: ${c.label}`);
  console.log(`  started: ${d.ok ? 'yes' : `NO ${d.error ?? r.stderr?.slice(0, 200) ?? ''}`}`);
  console.log(
    `  tools given to the model: ${d.toolCount}; mcp servers: ${d.mcpServers.join(', ') || 'none'}`,
  );
  console.log(
    `  diagram tools: ${(init.tools ?? []).filter((t) => t.includes('diagram-mcp')).length}; skills visible: ${JSON.stringify((init.skills ?? []).filter((s) => String(s).includes('diagram')))}`,
  );
  console.log(
    `  trivial prompt: first-turn input ${d.firstTurnInput} tokens, total ${totalTokens(d.tokens)}, cost $${d.costUsd.toFixed(4)}`,
  );
}
console.log(
  '\nIf both conditions started and condition B shows 18 diagram tools and the skill, run the pilot:\n  node scripts/trial/run.mjs --tasks pilot --conditions A,B --repeat 1 --model sonnet',
);
