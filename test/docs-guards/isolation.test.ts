// trace --assert-isolation (R6). Plan: docs/plans/docs-guards.md. Runs scripts/trace.ts as a subprocess.
import { mkdirSync, symlinkSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TraceCall } from '../../scripts/trace/types.ts';
import {
  BIDI,
  C0,
  HIDDEN_RE,
  both,
  callsJsonl,
  lastLine,
  lines,
  mkTree,
  outsideUnchanged,
  put,
  runTrace,
  snapshot,
  useTrees,
} from '../helpers/docs-guards.ts';

useTrees();

const RULES = {
  version: 1,
  roles: [
    {
      role: 'question writer',
      tools: ['Read', 'Grep', 'Glob', 'Write'],
      read: ['src/**', 'test/**', 'docs/knowledge/**'],
      deny: ['docs/site/**'],
      write: ['docs/site/_work/qw/**'],
      bash: false,
      readOutsideRoot: false,
    },
    {
      role: 'answerer',
      tools: ['Read', 'Grep', 'Glob'],
      read: ['docs/site/**'],
      deny: ['src/**'],
      write: [],
      bash: false,
      readOutsideRoot: false,
    },
    {
      contains: 'critic',
      tools: ['Read'],
      read: ['**/*.png', '**/*.caption.md'],
      deny: [],
      write: [],
      bash: false,
      readOutsideRoot: false,
    },
    {
      role: 'orchestrator',
      tools: ['*'],
      read: ['**'],
      deny: [],
      write: ['docs/site/**'],
      bash: true,
      readOutsideRoot: false,
    },
    {
      role: 'mute',
      tools: [],
      read: ['**'],
      deny: [],
      write: ['**'],
      bash: true,
      readOutsideRoot: false,
    },
  ],
};

function setup(rules: unknown = RULES) {
  const t = mkTree();
  put(
    t.root,
    'scripts/docs/isolation.json',
    typeof rules === 'string' ? rules : JSON.stringify(rules),
  );
  put(t.root, 'src/x.ts', 'export {}\n');
  put(t.root, 'docs/site/a.md', '# a\n');
  return t;
}

const assertIso = (
  t: { root: string },
  calls: Array<Partial<TraceCall>> | string,
  extra: string[] = [],
) => {
  put(t.root, 'calls.jsonl', typeof calls === 'string' ? calls : callsJsonl(calls));
  return runTrace(
    ['--assert-isolation', 'scripts/docs/isolation.json', '--calls', 'calls.jsonl', ...extra],
    { root: t.root },
  );
};

const call = (role: string, tool: string, target: string | null): Partial<TraceCall> => ({
  role,
  tool,
  target,
});

describe('trace --assert-isolation pass', () => {
  it('allowed calls pass with the ok line', () => {
    const t = setup();
    const r = assertIso(t, [
      call('question writer', 'Read', 'src/x.ts'),
      call('question writer', 'Grep', 'test/a.test.ts'),
      call('question writer', 'Write', 'docs/site/_work/qw/q.json'),
      call('answerer', 'Read', 'docs/site/a.md'),
      call('Visual Critic', 'Read', 'docs/site/img/a.png'),
      call('orchestrator', 'Bash', null),
      call('orchestrator', 'Grep', null),
      call('orchestrator', 'Write', 'docs/site/index.md'),
    ]);
    expect(r.status, both(r)).toBe(0);
    expect(lastLine(r.stdout)).toBe('docs:isolation ok');
  });

  it('absolute paths under the root are made relative before matching', () => {
    const t = setup();
    expect(assertIso(t, [call('answerer', 'Read', `${t.root}/docs/site/a.md`)]).status).toBe(0);
    const bad = assertIso(t, [call('answerer', 'Read', `${t.root}/src/x.ts`)]);
    expect(bad.status).toBe(1);
  });

  it('an empty calls file passes', () => {
    const t = setup();
    expect(assertIso(t, '').status).toBe(0);
  });

  it('contains matches case-insensitively and the first matching rule wins', () => {
    const rules = {
      version: 1,
      roles: [
        {
          contains: 'WRITER',
          tools: ['Read'],
          read: ['**'],
          deny: [],
          write: [],
          bash: false,
          readOutsideRoot: false,
        },
        RULES.roles[0],
      ],
    };
    const t = setup(rules);
    // the broad first rule matches "question writer": reading docs/site is allowed by it
    expect(assertIso(t, [call('question writer', 'Read', 'docs/site/a.md')]).status).toBe(0);
  });

  it('is deterministic', () => {
    const t = setup();
    const c = [
      call('answerer', 'Read', 'src/x.ts'),
      call('ghost', 'Read', 'a'),
      call('answerer', 'Bash', null),
    ];
    expect(assertIso(t, c).stdout).toBe(assertIso(t, c).stdout);
  });
});

describe('trace --assert-isolation violations (R6)', () => {
  const bad = (c: Partial<TraceCall>, extraRules?: unknown) => {
    const t = setup(extraRules);
    const r = assertIso(t, [c]);
    return { t, r };
  };

  it.each([
    ['question writer reads docs/site', call('question writer', 'Read', 'docs/site/a.md')],
    ['question writer greps docs/site', call('question writer', 'Grep', 'docs/site/a.md')],
    ['answerer reads src', call('answerer', 'Read', 'src/x.ts')],
    ['answerer reads outside its read list', call('answerer', 'Read', 'README.md')],
    ['traversal docs/site/../../src/x', call('answerer', 'Read', 'docs/site/../../src/x.ts')],
    [
      'traversal src/../docs/site for the question writer',
      call('question writer', 'Read', 'src/../docs/site/a.md'),
    ],
    ['upper-case SRC deny', call('answerer', 'Read', 'SRC/x.ts')],
    ['upper-case DOCS/SITE deny', call('question writer', 'Read', 'DOCS/SITE/a.md')],
    ['mixed-case Src deny', call('answerer', 'Glob', 'Src/x.ts')],
    ['dot segments ./src', call('answerer', 'Read', './src/./x.ts')],
    ['doubled slashes', call('answerer', 'Read', 'src//x.ts')],
    ['null-target Grep (whole tree)', call('answerer', 'Grep', null)],
    ['null-target Glob', call('question writer', 'Glob', null)],
    ['null-target Read', call('answerer', 'Read', null)],
    ['Bash by answerer', call('answerer', 'Bash', null)],
    ['Bash by question writer with a target', call('question writer', 'Bash', 'ls docs/site')],
    ['unknown role', call('ghost', 'Read', 'docs/site/a.md')],
    ['empty role', call('', 'Read', 'docs/site/a.md')],
    ['tool not in tools', call('answerer', 'Write', 'docs/site/x.md')],
    ['critic reads source', call('Critic agent', 'Read', 'src/x.ts')],
    ['critic runs Bash', call('Critic agent', 'Bash', null)],
    ['empty tools allows nothing', call('mute', 'Read', 'src/x.ts')],
    ['Write outside write globs', call('question writer', 'Write', 'src/x.ts')],
    [
      'Write traversal out of write globs',
      call('question writer', 'Write', 'docs/site/_work/qw/../../../src/x.ts'),
    ],
    ['orchestrator writes src', call('orchestrator', 'Write', 'src/x.ts')],
    ['read outside the root', call('answerer', 'Read', '/etc/hosts')],
    ['relative escape of the root', call('orchestrator', 'Read', '../outside.txt')],
    ['hidden bidi in target', call('answerer', 'Read', `docs/site/a${BIDI}.md`)],
    ['control char in target', call('answerer', 'Read', `docs/site/a${C0}.md`)],
  ])('%s', (_n, c) => {
    const { r } = bad(c);
    expect(r.status, both(r)).toBe(1);
    expect(r.stdout).toMatch(/^R6 /m);
    expect(lastLine(r.stdout)).toMatch(/^docs:isolation FAIL \(\d+\)$/);
    expect(both(r)).not.toMatch(HIDDEN_RE);
  });

  it('violation lines name role, tool, target and a reason', () => {
    const { r } = bad(call('answerer', 'Read', 'src/x.ts'));
    expect(r.stdout).toMatch(/^R6 answerer Read src\/x\.ts \S+/m);
  });

  it('unknown role says so', () => {
    const { r } = bad(call('ghost', 'Read', 'a'));
    expect(r.stdout).toMatch(/unknown role/);
  });

  it('network tools are R4 and fail the run', () => {
    for (const tool of ['WebFetch', 'WebSearch', 'mcp__srv__fetch_url', 'mcp__srv__http_get']) {
      const t = setup();
      const r = assertIso(t, [call('orchestrator', tool, null)]);
      expect(r.status, tool).toBe(1);
      expect(r.stdout, tool).toMatch(/^R4 /m);
    }
  });

  it('a symlink inside an allowed folder to a denied file is caught by the realpath check', () => {
    const t = setup();
    mkdirSync(`${t.root}/docs/site`, { recursive: true });
    symlinkSync('../../src/x.ts', `${t.root}/docs/site/link.md`);
    const r = assertIso(t, [call('answerer', 'Read', 'docs/site/link.md')]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R6 /m);
  });

  it('a symlink leaving the root is a violation even when the link path is allowed', () => {
    const t = setup();
    symlinkSync(`${t.base}/canary/keep.txt`, `${t.root}/docs/site/out.md`);
    expect(assertIso(t, [call('answerer', 'Read', 'docs/site/out.md')]).status).toBe(1);
  });

  it('each violating call is one line; all are reported', () => {
    const t = setup();
    const r = assertIso(t, [
      call('answerer', 'Read', 'src/x.ts'),
      call('answerer', 'Read', 'docs/site/a.md'),
      call('ghost', 'Read', 'a'),
      call('answerer', 'Bash', null),
    ]);
    expect(lines(r.stdout).filter((l) => l.startsWith('R6 '))).toHaveLength(3);
    expect(lastLine(r.stdout)).toBe('docs:isolation FAIL (3)');
  });

  it('prototype-key role names are unknown roles, not a crash', () => {
    const t = setup();
    for (const role of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const r = assertIso(t, [call(role, 'Read', 'docs/site/a.md')]);
      expect(r.status, role).toBe(1);
      expect(r.stdout).toMatch(/unknown role/);
    }
  });

  it('3,000 violating calls finish and are all counted', () => {
    const t = setup();
    const c = Array.from({ length: 3000 }, (_v, i) => call('answerer', 'Read', `src/f${i}.ts`));
    const r = assertIso(t, c);
    expect(r.status).toBe(1);
    expect(lastLine(r.stdout)).toBe('docs:isolation FAIL (3000)');
  }, 60_000);
});

describe('trace --assert-isolation fail closed (exit 2)', () => {
  it('bad JSON in the calls file', () => {
    const t = setup();
    const r = assertIso(t, callsJsonl([call('answerer', 'Read', 'docs/site/a.md')]) + 'not json\n');
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^R6 cannot run: /m);
  });

  it.each([
    ['missing rules', undefined],
    ['not json', 'nope'],
    ['wrong version', JSON.stringify({ ...RULES, version: 3 })],
    ['roles not an array', JSON.stringify({ version: 1, roles: {} })],
    [
      'rule without role or contains',
      JSON.stringify({ version: 1, roles: [{ tools: ['Read'], read: [], deny: [] }] }),
    ],
    [
      'rule with both role and contains',
      JSON.stringify({
        version: 1,
        roles: [{ role: 'a', contains: 'a', tools: [], read: [], deny: [], write: [] }],
      }),
    ],
    [
      'tools not an array',
      JSON.stringify({ version: 1, roles: [{ role: 'a', tools: 'Read', read: [], deny: [] }] }),
    ],
    ['unknown key', JSON.stringify({ version: 1, roles: [], extra: 1 })],
  ])('rules file: %s', (_n, text) => {
    const t = setup(text === undefined ? RULES : text);
    if (text === undefined) {
      put(t.root, 'calls.jsonl', callsJsonl([]));
      const r = runTrace(
        ['--assert-isolation', 'scripts/docs/missing.json', '--calls', 'calls.jsonl'],
        { root: t.root },
      );
      expect(r.status).toBe(2);
    } else {
      expect(assertIso(t, []).status).toBe(2);
    }
  });

  it('neither --session nor --calls', () => {
    const t = setup();
    const r = runTrace(['--assert-isolation', 'scripts/docs/isolation.json'], { root: t.root });
    expect(r.status).toBe(2);
  });

  it('a missing calls file', () => {
    const t = setup();
    const r = runTrace(
      ['--assert-isolation', 'scripts/docs/isolation.json', '--calls', 'none.jsonl'],
      { root: t.root },
    );
    expect(r.status).toBe(2);
  });

  it('option injection through the rules path or calls path', () => {
    const t = setup();
    const before = snapshot(t.base);
    for (const args of [
      ['--assert-isolation', '--calls', 'calls.jsonl'],
      ['--assert-isolation', 'scripts/docs/isolation.json', '--calls', '--out=x'],
    ]) {
      put(t.root, 'calls.jsonl', callsJsonl([]));
      expect(runTrace(args, { root: t.root }).status).toBe(2);
    }
    expect(snapshot(t.root)['x']).toBeUndefined();
    expect(outsideUnchanged(t, before)).toBe(true);
  });

  it('a rules path that leaves the root', () => {
    const t = setup();
    put(t.base, 'outside-rules.json', JSON.stringify(RULES));
    put(t.root, 'calls.jsonl', callsJsonl([]));
    const r = runTrace(['--assert-isolation', '../outside-rules.json', '--calls', 'calls.jsonl'], {
      root: t.root,
    });
    expect(r.status).toBe(2);
  });

  it('a call record that is JSON but not an object is exit 2', () => {
    const t = setup();
    expect(assertIso(t, '5\n').status).toBe(2);
    expect(assertIso(t, '"x"\n').status).toBe(2);
  });

  it('the assertion writes nothing outside the root', () => {
    const t = setup();
    const before = snapshot(t.base);
    assertIso(t, [call('answerer', 'Read', 'src/x.ts')]);
    expect(outsideUnchanged(t, before)).toBe(true);
  });
});

describe('harness tools', () => {
  it('SubagentHandback, ToolSearch and the plan tools pass for any role', () => {
    const t = setup();
    const r = assertIso(t, [
      call('answerer', 'SubagentHandback', null),
      call('critic', 'ToolSearch', null),
      call('orchestrator', 'mcp__ccd_turn__update_plan', null),
      call('orchestrator', 'mcp__ccd_turn__wrap_up', null),
    ]);
    expect(r.status).toBe(0);
  });
  it('other foreign tools, Bash and lookalike names still fail', () => {
    const t = setup();
    const r = assertIso(t, [
      call('answerer', 'Bash', null),
      call('answerer', 'mcp__ccd_turn__other', null),
      call('answerer', 'ToolSearchX', null),
      call('answerer', 'WebFetch', null),
    ]);
    expect(r.status).toBe(1);
    expect(lines(r.stdout).filter((l) => /^R[46] /.test(l))).toHaveLength(4);
  });
});
