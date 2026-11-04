import { describe, expect, it } from 'vitest';
import { readPrompts } from '../../scripts/trace/prompts.ts';
import { readServerRecords } from '../../scripts/trace/serverrec.ts';
import { readTasks } from '../../scripts/trace/tasks.ts';
import {
  assistantLine,
  jsonl,
  mcp,
  ownerLine,
  resultLine,
  srvRec,
  sub,
  timedCall,
} from '../helpers/trace-fixtures.ts';

type Spec = { name: string; use: number; res?: number | null; err?: boolean; side?: boolean };
const calls = (specs: Spec[]) =>
  specs.flatMap((s) =>
    timedCall({
      name: s.name,
      input: s.name === 'Read' ? { file_path: '/r/a.ts' } : { root: '/repo/src' },
      useMs: s.use,
      resMs: s.res === undefined ? s.use + 1000 : s.res,
      isError: s.err,
      sidechain: s.side,
    }),
  );
const main = (...parts: unknown[][]) => jsonl(parts.flat());
const D = (n: string) => mcp(n);
const RENDER = D('render_diagram');
const IMPORTS = D('analyze_imports');

describe('readTasks: segmentation', () => {
  it('no owner message -> no tasks', () => {
    expect(readTasks(main(calls([{ name: 'Read', use: 1000 }])), [])).toEqual([]);
    expect(readTasks('', [])).toEqual([]);
  });

  it('one task per owner message, numbered from 0; calls before the first form no task', () => {
    const text = main(
      calls([{ name: 'Read', use: 1000 }]),
      [ownerLine('first', 5000)],
      calls([
        { name: 'Read', use: 6000 },
        { name: 'Read', use: 8000 },
      ]),
      [ownerLine('second', 20_000)],
      calls([{ name: 'Read', use: 21_000 }]),
    );
    const t = readTasks(text, []);
    expect(t.map((x) => [x.index, x.calls])).toEqual([
      [0, 2],
      [1, 1],
    ]);
  });

  it('tool_result user lines are not owner messages; text blocks are', () => {
    const text = main([ownerLine('block owner', 0, true)], calls([{ name: 'Read', use: 1000 }]), [
      ownerLine('plain owner', 10_000),
    ]);
    expect(readTasks(text, [])).toHaveLength(2);
    const onlyResults = main(calls([{ name: 'Read', use: 1000 }]));
    expect(readTasks(onlyResults, [])).toEqual([]);
  });

  it('an owner message with no calls is still a task with calls 0 and outcome no-diagram', () => {
    const t = readTasks(main([ownerLine('hi', 0)]), []);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({
      calls: 0,
      tokens: 0,
      ms: 0,
      outcome: 'no-diagram',
      classes: ['other'],
    });
  });

  it('startedAt is the owner line timestamp string; promptHash matches readPrompts', () => {
    const text = main([ownerLine('draw the repo', 4000)], calls([{ name: 'Read', use: 5000 }]), [
      ownerLine('and again', 30_000),
    ]);
    const t = readTasks(text, []);
    const users = readPrompts(text, []).filter((p) => p.kind === 'user');
    expect(t.map((x) => x.promptHash)).toEqual(users.map((p) => p.hash));
    expect(t[0]!.promptHash).toMatch(/^[0-9a-f]{12}$/);
    expect(t[0]!.startedAt).toMatch(/^2026-11-04T10:00:04/);
    expect(t[0]!.startedAt).toBe(users[0]!.ts);
  });

  it('startedAt is null when the owner line has no timestamp', () => {
    const line = { type: 'user', message: { role: 'user', content: 'no clock' } };
    const t = readTasks(jsonl([line]), []);
    expect(t).toHaveLength(1);
    expect(t[0]!.startedAt).toBeNull();
  });

  it('the same text gives the same promptHash, different text a different one', () => {
    const text = main(
      [ownerLine('same', 0)],
      [ownerLine('same', 1000)],
      [ownerLine('other', 2000)],
    );
    const t = readTasks(text, []);
    expect(t[0]!.promptHash).toBe(t[1]!.promptHash);
    expect(t[2]!.promptHash).not.toBe(t[0]!.promptHash);
  });
});

describe('readTasks: sums', () => {
  it('calls, tokens (input + cacheWrite + output) and ms; a call without result counts 0 ms', () => {
    const text = main(
      [ownerLine('go', 0)],
      calls([
        { name: 'Read', use: 1000, res: 1400 },
        { name: 'Read', use: 3000, res: 3600 },
        { name: 'Read', use: 5000, res: null },
      ]),
    );
    const [t] = readTasks(text, []);
    expect(t!.calls).toBe(3);
    expect(t!.tokens).toBe(180); // 10 + 20 + 30 per call, cacheRead excluded
    expect(t!.ms).toBe(1000);
  });
});

describe('readTasks: subagent calls by time', () => {
  it('a subagent call lands in the task whose span holds its tool_use time', () => {
    const mainText = main(
      [ownerLine('one', 10_000)],
      calls([{ name: 'Read', use: 11_000 }]),
      [ownerLine('two', 100_000)],
      calls([{ name: 'Read', use: 101_000 }]),
    );
    const subText = jsonl(
      calls([
        { name: 'Read', use: 50_000, side: true },
        { name: 'Read', use: 150_000, side: true },
        { name: 'Read', use: 160_000, side: true },
        { name: 'Read', use: 5_000, side: true }, // before the first owner message: owned by nobody
      ]),
    );
    const t = readTasks(mainText, [sub('agent-a.jsonl', 'helper', subText)]);
    expect(t.map((x) => x.calls)).toEqual([2, 3]);
  });

  it('the boundary belongs to the later task when the owner line is at the same instant as a call', () => {
    const mainText = main([ownerLine('one', 10_000)], [ownerLine('two', 100_000)]);
    const subText = jsonl(calls([{ name: 'Read', use: 100_000, side: true }]));
    const t = readTasks(mainText, [sub('agent-a.jsonl', 'helper', subText)]);
    // ambiguity pinned: [start, nextStart) spans
    expect(t.map((x) => x.calls)).toEqual([0, 1]);
  });

  it('subagent calls count into classes and outcomes of the task', () => {
    const mainText = main([ownerLine('one', 10_000)]);
    const subText = jsonl(calls([{ name: RENDER, use: 20_000, side: true }]));
    const [t] = readTasks(mainText, [sub('agent-a.jsonl', 'helper', subText)]);
    expect(t!.classes).toEqual(['hand-drawn']);
    expect(t!.outcome).toBe('delivered');
  });
});

describe('readTasks: classes', () => {
  const one = (...names: string[]) =>
    readTasks(
      main([ownerLine('go', 0)], calls(names.map((name, i) => ({ name, use: 1000 + i * 3000 })))),
      [],
    )[0]!;

  it('only other tools -> ["other"]', () => {
    expect(one('Read', 'Bash').classes).toEqual(['other']);
  });

  it('distinct classes except other, sorted by code unit', () => {
    expect(one('Read', RENDER, IMPORTS, RENDER, D('analyze_git')).classes).toEqual([
      'code-structure',
      'git-history',
      'hand-drawn',
    ]);
    expect(one(D('diagram_catalog'), D('export_mermaid'), D('query_graph')).classes).toEqual([
      'catalog',
      'export-validate',
      'graph-transform',
    ]);
  });
});

describe('readTasks: outcome', () => {
  const outcome = (specs: [string, boolean?][]) =>
    readTasks(
      main(
        [ownerLine('go', 0)],
        calls(specs.map(([name, err], i) => ({ name, use: 1000 + i * 3000, err }))),
      ),
      [],
    )[0]!.outcome;

  it('no diagram call -> no-diagram (other, catalog and export-validate do not count)', () => {
    expect(outcome([])).toBe('no-diagram');
    expect(outcome([['Read']])).toBe('no-diagram');
    expect(
      outcome([[D('diagram_catalog')], [D('export_mermaid')], [D('validate_diagram'), true]]),
    ).toBe('no-diagram');
    expect(outcome([['Bash', true]])).toBe('no-diagram');
  });

  it('delivered: last diagram call ok and none failed before', () => {
    expect(outcome([[RENDER]])).toBe('delivered');
    expect(outcome([[IMPORTS], [RENDER]])).toBe('delivered');
  });

  it('retried: last ok after an earlier failure', () => {
    expect(outcome([[RENDER, true], [RENDER]])).toBe('retried');
    expect(outcome([[IMPORTS, true], [RENDER, true], [RENDER]])).toBe('retried');
  });

  it('abandoned: last diagram call failed', () => {
    expect(outcome([[RENDER, true]])).toBe('abandoned');
    expect(outcome([[RENDER], [RENDER, true]])).toBe('abandoned');
    expect(
      outcome([
        [RENDER, true],
        [RENDER, true],
      ]),
    ).toBe('abandoned');
  });

  it('failures of non-diagram tools do not change the outcome', () => {
    expect(outcome([['Read', true], [RENDER], [D('validate_diagram'), true]])).toBe('delivered');
    expect(outcome([[RENDER], ['Bash', true]])).toBe('delivered');
  });
});

describe('readTasks: size from joined server nodes', () => {
  const mainText = main(
    [ownerLine('go', 0)],
    calls([
      { name: RENDER, use: 10_000, res: 11_000 },
      { name: IMPORTS, use: 20_000, res: 21_000 },
    ]),
  );
  const recs = (...r: Parameters<typeof srvRec>[0][]) =>
    readServerRecords(jsonl(r.map((x) => srvRec(x))));

  it('unknown without servers or without joins', () => {
    expect(readTasks(mainText, [])[0]!.size).toBe('unknown');
    expect(readTasks(mainText, [], { servers: [] })[0]!.size).toBe('unknown');
    expect(
      readTasks(mainText, [], {
        servers: recs({ tsMs: 10_500, tool: 'render_diagram', nodes: 9999 }).slice(0, 0),
      })[0]!.size,
    ).toBe('unknown');
  });

  it('unknown when the joined record has no node count', () => {
    const servers = recs({ tsMs: 10_500, tool: 'render_diagram' });
    expect(readTasks(mainText, [], { servers })[0]!.size).toBe('unknown');
  });

  it('uses the largest joined node count among the task calls', () => {
    const servers = recs(
      { tsMs: 10_500, tool: 'render_diagram', nodes: 30 },
      { tsMs: 20_500, tool: 'analyze_imports', nodes: 600 },
    );
    expect(readTasks(mainText, [], { servers })[0]!.size).toBe('large');
  });

  it('band boundaries 50 and 500', () => {
    const at = (n: number) =>
      readTasks(mainText, [], {
        servers: recs({ tsMs: 10_500, tool: 'render_diagram', nodes: n }),
      })[0]!.size;
    expect([at(50), at(51), at(500), at(501)]).toEqual(['small', 'medium', 'medium', 'large']);
  });

  it('a record outside the join window is ignored', () => {
    const servers = recs({ tsMs: 14_000, tool: 'render_diagram', nodes: 600 });
    expect(readTasks(mainText, [], { servers })[0]!.size).toBe('unknown');
  });

  it('records of one task do not leak into another', () => {
    const two = main(
      [ownerLine('one', 0)],
      calls([{ name: RENDER, use: 10_000, res: 11_000 }]),
      [ownerLine('two', 50_000)],
      calls([{ name: RENDER, use: 60_000, res: 61_000 }]),
    );
    const servers = recs({ tsMs: 10_500, tool: 'render_diagram', nodes: 700 });
    expect(readTasks(two, [], { servers }).map((t) => t.size)).toEqual(['large', 'unknown']);
  });

  it('does not mutate the servers list', () => {
    const servers = recs({ tsMs: 10_500, tool: 'render_diagram', nodes: 5 });
    const before = JSON.stringify(servers);
    readTasks(mainText, [], { servers });
    expect(JSON.stringify(servers)).toBe(before);
  });
});

describe('readTasks: hostile input and determinism', () => {
  it('never throws on garbage transcripts', () => {
    const garbage = [
      '',
      'not json\n{"type":"user"',
      '{"type":"user","message":null}\n{"type":"user","message":{"content":5}}\n',
      '{"type":"user","timestamp":12,"message":{"role":"user","content":"x"}}',
      '{"type":"user","timestamp":"bad","message":{"role":"user","content":""}}',
      '{"__proto__":{"type":"user"},"type":"user","message":{"role":"user","content":"__proto__"}}',
      jsonl([ownerLine('x'.repeat(2_000_000), 0)]),
      '['.repeat(50_000),
    ];
    for (const g of garbage) {
      expect(() => readTasks(g, [])).not.toThrow();
      expect(() => readTasks(jsonl([ownerLine('a', 0)]), [sub('x', null, g)])).not.toThrow();
      expect(() => readTasks(g, [sub('x', null, g)], { servers: [] })).not.toThrow();
    }
  });

  it('survives hostile server records and subagents with proto-key names', () => {
    const servers = readServerRecords('{"tool":"__proto__"}\n{"__proto__":1}\nbad');
    const mainText = main([ownerLine('go', 0)], calls([{ name: RENDER, use: 1000 }]));
    expect(() =>
      readTasks(mainText, [sub('__proto__', '__proto__', '')], { servers }),
    ).not.toThrow();
  });

  it('is byte-identical for equal input and does not mutate subs', () => {
    const mainText = main([ownerLine('go', 0)], calls([{ name: RENDER, use: 1000 }]));
    const subs = [sub('a.jsonl', 'h', jsonl(calls([{ name: IMPORTS, use: 2000, side: true }])))];
    const snap = JSON.stringify(subs);
    const a = JSON.stringify(readTasks(mainText, subs));
    expect(JSON.stringify(readTasks(mainText, subs))).toBe(a);
    expect(JSON.stringify(subs)).toBe(snap);
  });

  it('lines of other types do not break segmentation', () => {
    const text = main(
      [ownerLine('go', 0)],
      [assistantLine({ requestId: 'r', tsMs: 10, tools: [], text: 'thinking' })],
      [{ type: 'summary', summary: 'x' }],
      [resultLine({ toolUseId: 'unknown', tsMs: 20 })],
    );
    expect(readTasks(text, [])).toHaveLength(1);
  });
});
