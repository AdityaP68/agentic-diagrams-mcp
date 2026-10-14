#!/usr/bin/env node
// Run trial tasks with `claude -p` under one or more conditions and score them against ground truth that is
// computed from the repository by independent code (truth.mjs). Run it from a normal terminal: `claude -p` does
// not work inside a Claude session. Results: docs/trials/results.jsonl (one line per run), raw streams under
// work/trial/runs/.
//
// node scripts/trial/run.mjs --tasks smoke|pilot|default|all|<group>|id1,id2 --conditions C [--repeat 1] [--model sonnet] [--seed N]
//      [--repos-dir <path>] [--budget 2] [--selftest]
// --selftest scores the truth itself and an empty answer for every task (no claude calls): proves the scoring.
import { spawn } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
  collectArtifacts,
  coverage,
  digest,
  extractAnswer,
  finalDocs,
  score,
  selectTasks,
  shuffled,
  totalTokens,
} from './lib.mjs';
import { parseDiagramFiles, scoreArtifacts } from './artifacts.mjs';
import { computeTruth } from './truth.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const flag = (name) => process.argv.includes(`--${name}`);

const {
  repos,
  tasks: ALL,
  pilot,
  smoke,
} = JSON.parse(readFileSync(join(root, 'test/trials/tasks.json'), 'utf8'));
const { common, conditions } = JSON.parse(
  readFileSync(join(root, 'test/trials/conditions.json'), 'utf8'),
);
const reposDir = resolve(arg('repos-dir', join(root, 'work/trial/repos')));
const model = arg('model', 'sonnet');
const budget = arg('budget', '2');
const repeat = Number(arg('repeat', '1'));
const results = join(root, 'docs/trials/results.jsonl');
const rawDir = join(root, 'work/trial/runs');

const pick = arg('tasks', 'pilot');
const areas = JSON.parse(readFileSync(join(root, 'test/trials/areas.json'), 'utf8'));
const tasks = selectTasks(ALL, pick, pilot, smoke, areas, pick === 'changed' ? changedFiles() : []);
if (pick === 'changed')
  console.log(`changed -> ${tasks.map((t) => t.id).join(', ') || 'nothing to run'}`);
if (flag('dry')) {
  console.log(`${tasks.length} tasks selected (--dry: nothing was run)`);
  process.exit(0);
}
const condIds = arg('conditions', 'C').split(',');
const seed = arg('seed', '20261012');

/** Files changed since --since <ref> (commits), or the uncommitted ones when no ref is given. */
function changedFiles() {
  const since = arg('since', '');
  const run = (...a) =>
    execFileSync('git', a, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  if (since) return run('diff', '--name-only', since);
  return run('status', '--porcelain').map((l) => l.slice(3).replace(/^.* -> /, ''));
}

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();

function resetRepo(dir, task) {
  if (!dir.startsWith(reposDir))
    throw new Error('refusing to reset a directory outside the repos dir');
  git(
    dir,
    'reset',
    '--hard',
    '--quiet',
    repos[task.repo].sha === 'HEAD' ? 'HEAD' : repos[task.repo].sha,
  );
  git(dir, 'clean', '-fdxq');
}

function scoreRun(task, answer, artifacts, resultText, calls, outDir) {
  if (task.mode === 'control') {
    const mention = (task.mustMention ?? []).every((w) => resultText.toLowerCase().includes(w));
    return { kind: 'control', mentions: mention, overtrigger: calls > 0 };
  }
  const truth = computeTruth(task, reposDir);
  const s = score(answer, truth, task.normalize);
  return {
    kind: task.mode,
    truthSize: truth.length,
    ...s,
    ...(task.mode === 'diagram'
      ? {
          artifactImages: artifacts.images,
          coverage: coverage(truth, artifacts.text, task.coverageEntities),
          // pictures of things that are not graphs (a board, a chart, a matrix) are scored by `coverage` alone
          ...(task.artifact === 'text'
            ? {}
            : scoreArtifacts(truth, parseDiagramFiles(finalDocs(artifacts.docs, outDir)))),
        }
      : {}),
  };
}

if (flag('selftest')) {
  let bad = 0;
  for (const t of ALL.filter((x) => x.truth)) {
    const truth = computeTruth(t, reposDir);
    const full = score(truth, truth, t.normalize);
    const none = score([], truth, t.normalize);
    const ok = full.f1 === 1 && (truth.length === 0 ? none.f1 === 1 : none.f1 === 0);
    if (!ok) bad++;
    console.log(`${ok ? 'ok ' : 'BAD'} ${t.id.padEnd(26)} truth=${truth.length}`);
  }
  console.log(
    extractAnswer('text\nANSWER: ["a","b"]\n')?.join(',') === 'a,b'
      ? 'ok  answer parsing'
      : 'BAD answer parsing',
  );
  process.exit(bad ? 1 : 0);
}

mkdirSync(dirname(results), { recursive: true });
mkdirSync(rawDir, { recursive: true });

function skillPlugin() {
  const dir = join(root, 'work/trial/skill-plugin');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, '.claude-plugin'), { recursive: true });
  mkdirSync(join(dir, 'skills/diagrams'), { recursive: true });
  writeFileSync(
    join(dir, '.claude-plugin/plugin.json'),
    JSON.stringify({
      name: 'diagram-skill',
      version: '0.0.0',
      description: 'trial: the diagrams skill only',
    }),
  );
  cpSync(join(root, 'plugin/skills/diagrams/SKILL.md'), join(dir, 'skills/diagrams/SKILL.md'));
  return dir;
}

function runClaude(task, cond, repoDir, runDir) {
  const c = conditions[cond];
  const mcpFile = join(runDir, 'mcp.json');
  const servers = c.mcp
    ? {
        'diagram-mcp': {
          command: process.execPath,
          args: [join(root, 'bin/diagram-mcp.mjs')],
          env: { DIAGRAM_MCP_READ_ROOTS: repoDir, DIAGRAM_MCP_OUT_DIR: join(runDir, 'out') },
        },
      }
    : {};
  writeFileSync(mcpFile, JSON.stringify({ mcpServers: servers }));
  const args = [
    '-p',
    task.prompt + common.suffix[task.mode] + (c.suffix?.[task.mode] ?? ''),
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    model,
    '--max-budget-usd',
    budget,
    ...common.claudeArgs,
    '--mcp-config',
    mcpFile,
    '--allowedTools',
    [...common.allowedTools, ...(c.extraAllowed ?? [])].join(' '),
    ...(c.skill ? ['--plugin-dir', skillPlugin()] : []),
  ];
  return new Promise((res) => {
    const child = spawn('claude', args, {
      cwd: repoDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    let out = '';
    let err = '';
    // a run that prints nothing for 3 minutes is stalled (API retries on a bad connection), not slow: runs take 10 to 60 s
    let killed;
    const stop = (why) => () => {
      killed = why;
      child.kill('SIGKILL');
    };
    // and no run lasts longer than 15 minutes however much it prints
    const cap = setTimeout(stop('over the 15 minute cap'), 15 * 60_000);
    let timer = setTimeout(stop('stalled: no output for 3 minutes'), 3 * 60_000);
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(stop('stalled: no output for 3 minutes'), 3 * 60_000);
    };
    child.stdout.on('data', (d) => {
      out += d;
      alive();
    });
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => {
      clearTimeout(timer);
      clearTimeout(cap);
      res({ out, err, code, killed });
    });
  });
}

// repetitions outermost and the order of conditions shuffled (seeded) for every task and repetition: prompt caching
// then favours no condition systematically
for (const task of tasks)
  for (let rep = 1; rep <= repeat; rep++)
    for (const cond of shuffled(condIds, `${seed}/${task.id}/${rep}`)) {
      const repoDir = join(reposDir, task.repo);
      if (!existsSync(repoDir))
        throw new Error(`missing ${repoDir}: run node scripts/trial/setup.mjs first`);
      resetRepo(repoDir, task);
      const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${task.id}-${cond}-${rep}`;
      const runDir = join(rawDir, id);
      mkdirSync(runDir, { recursive: true });
      process.stdout.write(`${task.id} [${cond}] #${rep} ... `);
      const t0 = Date.now();
      const r = await runClaude(task, cond, repoDir, runDir);
      writeFileSync(join(runDir, 'stream.jsonl'), r.out);
      if (r.err) writeFileSync(join(runDir, 'stderr.txt'), r.err);
      const d = digest(r.out.split('\n').filter(Boolean));
      const artifacts = collectArtifacts([join(runDir, 'out'), join(repoDir, 'trial-output')]);
      if (existsSync(join(repoDir, 'trial-output')))
        cpSync(join(repoDir, 'trial-output'), join(runDir, 'artifacts'), { recursive: true });
      const sc = scoreRun(
        task,
        extractAnswer(d.resultText),
        artifacts,
        d.resultText,
        d.diagramCalls,
        join(runDir, 'out'),
      );
      const line = {
        id,
        time: new Date().toISOString(),
        task: task.id,
        phase: task.phase,
        repo: task.repo,
        mode: task.mode,
        condition: cond,
        rep,
        group: task.group,
        seed,
        model,
        exit: r.code,
        wallMs: Date.now() - t0,
        ...d,
        error: d.error ?? r.killed,
        resultText: undefined,
        totalTokens: totalTokens(d.tokens),
        score: sc,
      };
      // the plan limit or the login is gone: every further run would fail the same way, so stop here and record nothing
      if (
        !d.ok &&
        /session limit|usage limit|rate limit|OAuth|authenticate/i.test(String(d.error))
      ) {
        console.log(`\nstopped: ${d.error}`);
        process.exit(2);
      }
      appendFileSync(results, `${JSON.stringify(line)}\n`);
      console.log(
        d.ok
          ? `f1=${sc.f1?.toFixed?.(2) ?? '-'} tokens=${line.totalTokens} cost=$${d.costUsd.toFixed(3)} turns=${d.turns} diagramCalls=${d.diagramCalls} diagramErrors=${d.diagramErrors}`
          : `FAILED ${d.error ?? `exit ${r.code}`}`,
      );
      resetRepo(repoDir, task);
    }
