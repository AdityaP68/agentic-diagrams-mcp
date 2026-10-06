/* eslint-disable @typescript-eslint/no-explicit-any */
// The shipped plugin: manifests validate, the packed runtime works after the plugin directory is copied elsewhere
// (what Claude Code does when it installs from a marketplace), and it works with all network denied.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeRepo, type Fixture } from '../helpers/m7b.ts';

const repo = resolve(import.meta.dirname, '../..');
const plugin = join(repo, 'plugin');
const copy = join(repo, 'diagram-out', `plugin-copy-${process.pid}`);
const hasClaude = spawnSync('claude', ['--version']).status === 0;

const fixtures: Fixture[] = [];
const clients: Client[] = [];
beforeAll(() => {
  execFileSync(process.execPath, [join(repo, 'scripts/plugin-pack.mjs')], { stdio: 'ignore' });
  rmSync(copy, { recursive: true, force: true });
  mkdirSync(copy, { recursive: true });
  cpSync(plugin, copy, { recursive: true });
}, 180_000);
afterAll(async () => {
  await Promise.all(clients.map((c) => c.close().catch(() => undefined)));
  fixtures.forEach((f) => f.cleanup());
  rmSync(copy, { recursive: true, force: true });
});

async function connect(
  opts: { sandbox?: boolean; env?: Record<string, string>; args?: string[] } = {},
) {
  const fx = makeRepo(
    { 'a.ts': "import { b } from './b';\nexport const a = b;\n", 'b.ts': 'export const b = 1;\n' },
    'plug-',
  );
  fixtures.push(fx);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS' && k !== 'DIAGRAM_MCP_HOME') env[k] = v;
  const server = join(copy, 'server.mjs');
  const transport = new StdioClientTransport({
    command: opts.sandbox ? '/usr/bin/sandbox-exec' : process.execPath,
    args: opts.sandbox
      ? ['-p', '(version 1)(allow default)(deny network*)', process.execPath, server]
      : [...(opts.args ?? []), server],
    env: { ...env, DIAGRAM_MCP_OUT_DIR: fx.outDir, DIAGRAM_MCP_READ_ROOTS: fx.base, ...opts.env },
    cwd: fx.root,
    stderr: 'pipe',
  });
  const c = new Client({ name: 'plugin-e2e', version: '0.0.0' });
  await c.connect(transport);
  clients.push(c);
  return { c, fx };
}
const call = (c: Client, name: string, args: Record<string, unknown>) =>
  c.callTool({ name, arguments: args }, undefined, { timeout: 120_000 }) as Promise<any>;

describe('plugin files', () => {
  it('has a manifest, an MCP config pointing at the launcher, a skill and the commands', () => {
    const manifest = JSON.parse(readFileSync(join(plugin, '.claude-plugin/plugin.json'), 'utf8'));
    expect(manifest.name).toBe('diagram-mcp');
    const mcp = JSON.parse(readFileSync(join(plugin, '.mcp.json'), 'utf8'));
    expect(mcp.mcpServers['diagram-mcp'].args).toEqual(['${CLAUDE_PLUGIN_ROOT}/server.mjs']);
    expect(existsSync(join(plugin, 'skills/diagrams/SKILL.md'))).toBe(true);
    const commands = readdirSync(join(plugin, 'commands')).sort();
    expect(commands).toEqual([
      'diagram-calls.md',
      'diagram-git.md',
      'diagram-imports.md',
      'diagram-infra.md',
      'diagram-schema.md',
      'diagram-tree.md',
      'diagram-types.md',
      'diagram.md',
    ]);
    for (const f of commands) {
      const text = readFileSync(join(plugin, 'commands', f), 'utf8');
      expect(text).toMatch(/^---\ndescription: .+\nargument-hint: .+\n---\n/);
      expect(text).toContain('$ARGUMENTS');
    }
  });

  it('skill descriptions name the tools that exist', async () => {
    const skill = readFileSync(join(plugin, 'skills/diagrams/SKILL.md'), 'utf8');
    const { c } = await connect();
    const names = new Set((await c.listTools()).tools.map((t) => t.name));
    for (const m of skill.matchAll(
      /`((?:analyze|render|validate|list|get|query|transform|export)_[a-z_]+)`/g,
    ))
      expect(names.has(m[1]!), `skill mentions ${m[1]}`).toBe(true);
    const commandsText = readdirSync(join(plugin, 'commands'))
      .map((f) => readFileSync(join(plugin, 'commands', f), 'utf8'))
      .join('\n');
    for (const m of commandsText.matchAll(
      /\b((?:analyze|render|validate|list|get|query|transform|export)_[a-z_]+)\b/g,
    ))
      expect(names.has(m[1]!), `commands mention ${m[1]}`).toBe(true);
  });

  it.skipIf(!hasClaude)(
    'claude plugin validate accepts the plugin (strict) and the marketplace',
    () => {
      expect(
        spawnSync('claude', ['plugin', 'validate', plugin, '--strict'], { encoding: 'utf8' })
          .status,
      ).toBe(0);
      expect(spawnSync('claude', ['plugin', 'validate', repo], { encoding: 'utf8' }).status).toBe(
        0,
      );
    },
    60_000,
  );
});

describe('packed runtime in a copied plugin directory', () => {
  it('starts, lists every tool and answers authoring, render and analyzer calls', async () => {
    const { c, fx } = await connect();
    const tools = (await c.listTools()).tools.map((t) => t.name);
    expect(tools).toEqual(
      expect.arrayContaining([
        'get_syntax_guide',
        'render_batch',
        'analyze_calls',
        'analyze_types',
        'render_graph',
      ]),
    );
    expect(tools.length).toBeGreaterThanOrEqual(20);
    const guide = await call(c, 'get_syntax_guide', { type: 'swot' });
    expect(guide.structuredContent.markdown).toContain('Strengths');
    const g = await call(c, 'render_graph', {
      graph: {
        version: 1,
        nodes: [{ id: 'a' }, { id: 'b' }],
        edges: [{ source: 'a', target: 'b' }],
      },
    });
    expect(g.isError, JSON.stringify(g.structuredContent)).toBeFalsy();
    const imports = await call(c, 'analyze_imports', { path: fx.root, render: true });
    expect(imports.structuredContent.summary.edges).toBe(1);
    expect(imports.structuredContent.render.status).toBe('rendered');
  }, 180_000);

  it('never loads HTTP, auth or network packages, though the runtime ships them (module-load trace)', async () => {
    const log = join(repo, 'diagram-out', `modules-${process.pid}.log`);
    const tracer = join(repo, 'test/helpers/trace-modules.cjs');
    const { c } = await connect({
      args: ['--require', tracer],
      env: { DIAGRAM_MCP_MODULE_LOG: log },
    });
    await c.listTools();
    await call(c, 'get_syntax_guide', { type: 'swot' });
    await c.close();
    const lines = readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split('\t') as [string, string])
      .filter(([parent]) => !parent.endsWith('/no-network.cjs'));
    const specs = new Set(lines.map(([, s]) => s.replace(/^node:/, '')));
    const banned = [
      'http',
      'https',
      'http2',
      'net',
      'tls',
      'dns',
      'dgram',
      'express',
      'hono',
      '@hono/node-server',
      'cors',
      'eventsource',
      'jose',
      'express-rate-limit',
      'raw-body',
      'pkce-challenge',
    ];
    expect(banned.filter((b) => [...specs].some((s) => s === b || s.startsWith(`${b}/`)))).toEqual(
      [],
    );
    rmSync(log, { force: true });
  }, 120_000);

  it('refuses a relative DIAGRAM_MCP_HOME and a directory that is not diagram-mcp', () => {
    const run = (home: string) =>
      spawnSync(process.execPath, [join(copy, 'server.mjs')], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH ?? '', DIAGRAM_MCP_HOME: home },
        timeout: 20_000,
      });
    const rel = run('relative/dir');
    expect(rel.status).toBe(2);
    expect(rel.stderr).toMatch(/must be an absolute path/);
    const other = join(repo, 'diagram-out', `plugin-other-${process.pid}`);
    mkdirSync(join(other, 'bin'), { recursive: true });
    cpSync(join(repo, 'bin/diagram-mcp.mjs'), join(other, 'bin/diagram-mcp.mjs'));
    try {
      const r = run(other);
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/not a diagram-mcp checkout/);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))(
    'works with the network denied by the OS sandbox',
    async () => {
      const { c, fx } = await connect({ sandbox: true });
      const r = await call(c, 'analyze_calls', { path: fx.root });
      expect(r.isError).toBeFalsy();
      const t = await call(c, 'analyze_types', { path: fx.root });
      expect(t.isError).toBeFalsy();
    },
    180_000,
  );

  it('explains itself when the server cannot be found', () => {
    const empty = join(repo, 'diagram-out', `plugin-empty-${process.pid}`);
    mkdirSync(empty, { recursive: true });
    try {
      cpSync(join(plugin, 'server.mjs'), join(empty, 'server.mjs'));
      const r = spawnSync(process.execPath, [join(empty, 'server.mjs')], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH ?? '', DIAGRAM_MCP_HOME: join(empty, 'nowhere') },
      });
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/no server found at .*DIAGRAM_MCP_HOME/);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});
