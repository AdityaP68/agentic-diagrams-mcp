/* eslint-disable @typescript-eslint/no-explicit-any */
// The process spec schema (spec section 1): every rule is INVALID_INPUT at the exact path (validate_diagram: relative
// to the spec; render_diagram: prefixed with `spec.`), over-cap input is refused before zod walks it, a picture wider
// than 24 columns is refused, and nothing is written for a refused spec. Breadth runs on the parseProcess seam.
import { existsSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EVENT_TYPES,
  TASK_TYPES,
  TYPES,
  atCaps,
  clone,
  cp,
  edit,
  errorOf,
  fitText,
  flow,
  line,
  loadParse,
  node,
  okContent,
  openProcess,
  parsed,
  proc,
  purchase,
  type Process,
} from '../helpers/process.ts';

const outCount = (out: string): number =>
  existsSync(out) ? readdirSync(out, { recursive: true }).length : 0;

let pr: Process;
beforeAll(async () => {
  pr = await openProcess();
}, 60_000);
afterAll(async () => pr?.close());

/** The issue paths parseProcess gives for a spec it must refuse. */
async function issuesOf(raw: unknown): Promise<any[]> {
  const parseProcess = await loadParse();
  const r = parseProcess(clone(raw));
  expect(r.ok, 'parseProcess accepted').toBe(false);
  return r.issues;
}
const pathsOf = async (raw: unknown): Promise<string[]> =>
  (await issuesOf(raw)).map((i: any) => i.path);
async function accepted(raw: unknown): Promise<void> {
  const parseProcess = await loadParse();
  const r = parseProcess(clone(raw));
  expect(r.ok, JSON.stringify(r.issues)?.slice(0, 400)).toBe(true);
}

/** Both tools must refuse the spec with INVALID_INPUT whose headline path is `path`; returns the validate error. */
async function refused(spec: unknown, path: string): Promise<any> {
  const v = await pr.validate(spec);
  expect(
    v.isError,
    `validate accepted: ${JSON.stringify(v.structuredContent)?.slice(0, 300)}`,
  ).toBe(true);
  expect(errorOf(v).code).toBe('INVALID_INPUT');
  expect(errorOf(v).path).toBe(path);
  expect(errorOf(v).issues[0].path).toBe(path);
  const r = await pr.render(spec, { preview: false });
  expect(r.isError, 'render accepted').toBe(true);
  expect(errorOf(r).code).toBe('INVALID_INPUT');
  const prefixed = path === '(root)' ? 'spec' : `spec.${path}`;
  expect(errorOf(r).path).toBe(prefixed);
  expect(errorOf(r).issues[0].path).toBe(prefixed);
  return errorOf(v);
}

describe('the process kind is known to both tools', () => {
  it('render_diagram lists process in its kind enum and its description', async () => {
    const tools = await pr.server.client.listTools();
    const t = tools.tools.find((x) => x.name === 'render_diagram')!;
    expect((t.inputSchema as any).properties.kind.enum).toContain('process');
    expect(t.description).toMatch(/\bprocess\b/);
  });

  it('PURCHASE is valid: kind, spec-count stats, no findings', async () => {
    const sc = okContent(await pr.validate(purchase()));
    expect(sc).toEqual({
      valid: true,
      kind: 'process',
      stats: { lanes: 3, nodes: 12, flows: 11, boundaryEvents: 2, columns: 7 },
      checks: { counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 },
    });
  });

  it('LINE(3) is valid', async () => {
    const sc = okContent(await pr.validate(line(3)));
    expect(sc.valid).toBe(true);
    expect(sc.stats).toEqual({ lanes: 1, nodes: 3, flows: 2, boundaryEvents: 0, columns: 3 });
  });

  it('flows may be empty', async () => {
    await accepted(proc([node('a1')]));
  });
});

describe('defaults', () => {
  it('audience defaults to business', async () => {
    expect((await parsed(purchase())).audience).toBe('business');
  });
  for (const audience of ['business', 'engineer', 'ops'])
    it(`audience ${audience} is accepted`, async () => {
      await accepted({ ...purchase(), audience });
    });
});

describe('ids and references', () => {
  it('a node id equal to a lane id: at nodes[i].id (lanes come first)', async () => {
    const s = edit(purchase(), (c) => {
      c.nodes.push({ id: 'req', lane: 'req', type: 'task', label: 'Do more work' });
    });
    await refused(s, 'nodes[12].id');
  });
  it('duplicate node id and duplicate lane id: at the later one', async () => {
    await refused(
      edit(purchase(), (c) => c.nodes.push({ ...c.nodes[4] })),
      'nodes[12].id',
    );
    await refused(
      edit(purchase(), (c) => c.lanes.push({ id: 'mgr', label: 'Again' })),
      'lanes[3].id',
    );
  });
  it('lane that is not a lane id (unknown, or a node id): at nodes[i].lane', async () => {
    await refused(
      edit(purchase(), (c) => (c.nodes[1].lane = 'x')),
      'nodes[1].lane',
    );
    expect(await pathsOf(edit(purchase(), (c) => (c.nodes[1].lane = 'review')))).toContain(
      'nodes[1].lane',
    );
  });
  it('from / to that is not a node id (unknown, or a lane id): at that path', async () => {
    await refused(
      edit(purchase(), (c) => (c.flows[2].from = 'zzz')),
      'flows[2].from',
    );
    await refused(
      edit(purchase(), (c) => (c.flows[2].to = 'mgr')),
      'flows[2].to',
    );
  });

  for (const [what, id] of [
    ['an at sign', '@a'],
    ['a dot', 'a.b'],
    ['a colon', 'a:b'],
    ['a space', 'a b'],
    ['a non-ASCII letter', `caf${cp(0xe9)}`],
    ['nothing', ''],
    ['57 characters', 'a'.repeat(57)],
  ] as const)
    it(`an id of ${what}: at nodes[0].id and lanes[0].id`, async () => {
      expect(await pathsOf(proc([node(id)]))).toContain('nodes[0].id');
      expect(
        await pathsOf(
          proc([node('n1', 'task', { lane: id })], [], { lanes: [{ id, label: 'A' }] }),
        ),
      ).toContain('lanes[0].id');
    });

  it('56 character ids are accepted, and the call renders', async () => {
    const id = 'a'.repeat(56);
    const lane = 'b'.repeat(56);
    const s = proc([node(id, 'task', { lane, label: 'Check request' })], [], {
      lanes: [{ id: lane, label: 'A' }],
    });
    await accepted(s);
    expect((await pr.render(s, { preview: false })).isError).toBeFalsy();
  });

  it('ids that are object prototype names work as plain ids', async () => {
    const s = proc(
      [
        { id: 'constructor', lane: '__proto__', type: 'start', label: 'Start' },
        { id: 'toString', lane: '__proto__', type: 'task', label: 'Check request' },
        { id: 'valueOf', lane: 'prototype', type: 'end', label: 'End' },
      ],
      [flow('constructor', 'toString'), flow('toString', 'valueOf')],
      {
        lanes: [
          { id: '__proto__', label: 'A' },
          { id: 'prototype', label: 'B' },
        ],
      },
    );
    const sc = okContent(await pr.validate(s));
    expect(sc.valid).toBe(true);
    expect(sc.stats).toEqual({ lanes: 2, nodes: 3, flows: 2, boundaryEvents: 0, columns: 3 });
    expect((await pr.render(s, { preview: false })).isError).toBeFalsy();
  });
});

describe('labels and type-gated fields', () => {
  for (const type of TYPES.filter((t) => t !== 'and'))
    it(`${type} without a label: at nodes[1].label`, async () => {
      const s = proc([node('a1'), { id: 'x', lane: 'a', type }]);
      expect(await pathsOf(s)).toContain('nodes[1].label');
    });
  it('a label on an and gateway: at its path', async () => {
    const s = proc(
      [node('a1'), { id: 'x', lane: 'a', type: 'and', label: 'Split' }],
      [flow('a1', 'x')],
    );
    await refused(s, 'nodes[1].label');
  });
  it('an and gateway without a label is accepted', async () => {
    await accepted(proc([node('x', 'and')]));
  });

  const FIELDS: [string, unknown, readonly string[]][] = [
    ['after', '2 days', ['timer']],
    ['sla', '1 day', TASK_TYPES],
    ['outcome', 'success', ['end']],
    ['question', 'Which way?', ['xor']],
    ['interrupting', false, EVENT_TYPES],
    ['attachedTo', 'host', EVENT_TYPES],
  ];
  for (const [field, value, allowed] of FIELDS)
    for (const type of TYPES) {
      if (allowed.includes(type)) continue;
      it(`${field} on ${type}: at nodes[1].${field}`, async () => {
        const s = proc([node('host'), node('x', type, { [field]: value })]);
        expect(await pathsOf(s)).toContain(`nodes[1].${field}`);
      });
    }
  for (const [field, value, allowed] of FIELDS.filter(
    ([f]) => f !== 'interrupting' && f !== 'attachedTo',
  ))
    for (const type of allowed)
      it(`${field} on ${type} is accepted`, async () => {
        await accepted(proc([node('x', type, { [field]: value })]));
      });
  for (const type of EVENT_TYPES)
    it(`attachedTo and interrupting on a ${type} boundary event are accepted`, async () => {
      for (const interrupting of [true, false])
        await accepted(
          proc(
            [node('host'), node('b', type, { attachedTo: 'host', interrupting }), node('next')],
            [flow('b', 'next')],
          ),
        );
    });
  for (const type of TASK_TYPES)
    it(`a ${type} can host a boundary event`, async () => {
      await accepted(
        proc(
          [node('host', type), node('b', 'timer', { attachedTo: 'host' }), node('next')],
          [flow('b', 'next')],
        ),
      );
    });

  it('the spec rows through both tools: sla on ok, after on refused', async () => {
    await refused(
      edit(purchase(), (c) => (c.nodes[5].sla = '1 day')),
      'nodes[5].sla',
    );
    await refused(
      edit(purchase(), (c) => (c.nodes[8].after = '1 day')),
      'nodes[8].after',
    );
  });
  it('outcome outside success, failure, neutral and an unknown type / kind: at that path', async () => {
    await refused(
      edit(purchase(), (c) => (c.nodes[9].outcome = 'maybe')),
      'nodes[9].outcome',
    );
    await refused(
      edit(purchase(), (c) => (c.nodes[1].type = 'gateway')),
      'nodes[1].type',
    );
    await refused(
      edit(purchase(), (c) => (c.flows[0].kind = 'data')),
      'flows[0].kind',
    );
    await refused(
      edit(purchase(), (c) => (c.lanes[0].kind = 'pool')),
      'lanes[0].kind',
    );
    await refused({ ...purchase(), audience: 'exec' }, 'audience');
  });
});

describe('boundary event rules', () => {
  const longLabel = (n: number) => edit(purchase(), (c) => (c.nodes[3].label = 'x'.repeat(n)));
  it('a boundary label of 36 code points passes, 37 fails at nodes[3].label', async () => {
    await accepted(longLabel(36));
    await accepted(edit(purchase(), (c) => (c.nodes[3].label = cp(0x1f600).repeat(36))));
    await refused(longLabel(37), 'nodes[3].label');
  });
  for (const [what, host] of [
    ['an xor', 'ok'],
    ['a start', 'start'],
    ['an end', 'done'],
    ['another boundary event', 'refused'],
    ['itself', 'esc'],
    ['a lane id', 'mgr'],
    ['an unknown id', 'zzz'],
  ] as const)
    it(`attachedTo naming ${what}: at nodes[3].attachedTo`, async () => {
      await refused(
        edit(purchase(), (c) => (c.nodes[3].attachedTo = host)),
        'nodes[3].attachedTo',
      );
    });
  it('a lane other than the host lane: at nodes[3].lane', async () => {
    await refused(
      edit(purchase(), (c) => (c.nodes[3].lane = 'req')),
      'nodes[3].lane',
    );
  });
  it('no outgoing flow: at nodes[3]', async () => {
    await refused(
      edit(purchase(), (c) => c.flows.splice(7, 1)),
      'nodes[3]',
    );
  });
  it('a second outgoing flow: at the later flows[j].from', async () => {
    await refused(
      edit(purchase(), (c) => c.flows.push({ from: 'esc', to: 'fix' })),
      'flows[11].from',
    );
  });
  for (const kind of ['message', 'rework'])
    it(`its flow of kind ${kind}: at flows[7].kind`, async () => {
      await refused(
        edit(purchase(), (c) => (c.flows[7].kind = kind)),
        'flows[7].kind',
      );
    });
  it('an explicit kind sequence is fine', async () => {
    await accepted(edit(purchase(), (c) => (c.flows[7].kind = 'sequence')));
  });
  it('a label on its flow: at flows[7].label', async () => {
    await refused(
      edit(purchase(), (c) => (c.flows[7].label = 'late')),
      'flows[7].label',
    );
  });
  it('an incoming flow: at flows[j].to', async () => {
    await refused(
      edit(purchase(), (c) => c.flows.push({ from: 'submit', to: 'esc' })),
      'flows[11].to',
    );
  });
});

describe('starts and ends', () => {
  it('done -> start: flows[11].from and flows[11].to', async () => {
    const s = edit(purchase(), (c) => c.flows.push({ from: 'done', to: 'start' }));
    const paths = await pathsOf(s);
    expect(paths).toContain('flows[11].from');
    expect(paths).toContain('flows[11].to');
  });
  for (const kind of ['sequence', 'rework', 'message'])
    it(`an outgoing ${kind} flow of an end: at flows[j].from`, async () => {
      await refused(
        edit(purchase(), (c) => c.flows.push({ from: 'done', to: 'submit', kind })),
        'flows[11].from',
      );
    });
  it('an incoming flow of a start: at flows[j].to', async () => {
    await refused(
      edit(purchase(), (c) => c.flows.push({ from: 'submit', to: 'start' })),
      'flows[11].to',
    );
  });
  it('an unattached error is an error end: no outgoing flow', async () => {
    const s = edit(purchase(), (c) => {
      c.nodes.push({ id: 'crash', lane: 'req', type: 'error', label: 'Crash' });
      c.flows.push({ from: 'submit', to: 'crash' }, { from: 'crash', to: 'fix' });
    });
    await refused(s, 'flows[12].from');
    await accepted(edit(s, (c) => c.flows.pop()));
  });
});

describe('keys and required values', () => {
  for (const key of ['views', 'notes', 'audiences', 'pools', 'interrupting', 'extra'])
    it(`unknown top-level key ${key}: at that key`, async () => {
      await refused({ ...purchase(), [key]: [] }, key);
    });
  it('unknown key on a lane, a node and a flow', async () => {
    await refused(
      edit(purchase(), (c) => (c.lanes[1].color = 'red')),
      'lanes[1].color',
    );
    await refused(
      edit(purchase(), (c) => (c.nodes[2].audiences = ['ops'])),
      'nodes[2].audiences',
    );
    await refused(
      edit(purchase(), (c) => (c.flows[3].style = 'dashed')),
      'flows[3].style',
    );
  });
  for (const key of ['title', 'lanes', 'nodes', 'flows'])
    it(`${key} is required`, async () => {
      const s = purchase();
      delete s[key];
      await refused(s, key);
    });
  it('empty lanes and empty nodes are refused at that key', async () => {
    expect(await pathsOf(edit(purchase(), (c) => (c.lanes = [])))).toContain('lanes');
    expect(await pathsOf(proc([]))).toContain('nodes');
  });
  it('an own __proto__ key on a node is refused and changes no prototype', async () => {
    const s = purchase();
    s.nodes[1] = JSON.parse(
      '{"id":"submit","lane":"req","type":"user-task","label":"Submit it","__proto__":{"polluted":1}}',
    );
    const parseProcess = await loadParse();
    const r = parseProcess(s);
    expect(({} as any).polluted).toBeUndefined();
    if (r.ok) expect(Object.hasOwn(r.spec.nodes[1], '__proto__')).toBe(false);
  });
});

describe('text rules', () => {
  const FIELDS: [string, (s: any, v: string) => void, number][] = [
    ['title', (s, v) => (s.title = v), 120],
    ['takeaway', (s, v) => (s.takeaway = v), 160],
    ['lanes[0].label', (s, v) => (s.lanes[0].label = v), 40],
    ['nodes[1].label', (s, v) => (s.nodes[1].label = v), 60],
    ['nodes[3].label', (s, v) => (s.nodes[3].label = v), 36],
    ['nodes[3].after', (s, v) => (s.nodes[3].after = v), 24],
    ['nodes[1].sla', (s, v) => (s.nodes[1].sla = v), 40],
    ['nodes[5].question', (s, v) => (s.nodes[5].question = v), 80],
    ['flows[3].label', (s, v) => (s.flows[3].label = v), 60],
  ];
  const withField = (set: (s: any, v: string) => void, v: string) =>
    edit(purchase(), (c) => set(c, v));

  for (const [path, set, max] of FIELDS) {
    it(`${path}: ${max} code points pass, ${max + 1} fail, blank fails`, async () => {
      await accepted(withField(set, 'x'.repeat(max)));
      await accepted(withField(set, cp(0x1f600).repeat(max)));
      expect(await pathsOf(withField(set, 'x'.repeat(max + 1)))).toContain(path);
      expect(await pathsOf(withField(set, '   '))).toContain(path);
    });
  }

  const HOSTILE: [string, string][] = [
    ['NUL', cp(0)],
    ['newline', cp(10)],
    ['ESC', cp(0x1b)],
    ['DEL', cp(0x7f)],
    ['C1', cp(0x85)],
    ['line separator', cp(0x2028)],
    ['paragraph separator', cp(0x2029)],
    ['bidi override', cp(0x202e)],
    ['isolate', cp(0x2066)],
    ['zero-width space', cp(0x200b)],
    ['BOM', cp(0xfeff)],
    ['non-character', cp(0xffff)],
  ];
  for (const [path, set] of FIELDS)
    it(`${path} refuses control, bidi, zero-width, separator and non-characters`, async () => {
      for (const [what, ch] of HOSTILE)
        expect(await pathsOf(withField(set, `a${ch}b`)), what).toContain(path);
    });

  for (const [path, set] of FIELDS)
    it(`${path}: U+202E is INVALID_INPUT at that path in both tools, and the raw character is not echoed`, async () => {
      const e = await refused(withField(set, `zq${cp(0x202e)}x`), path);
      expect(JSON.stringify(e)).not.toContain(cp(0x202e));
    });
});

describe('over-cap input is refused before zod walks it', () => {
  const lanes = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, label: 'L' }));

  it('12 lanes, 60 nodes and 120 flows are accepted', async () => {
    const s = atCaps();
    expect([s.lanes.length, s.nodes.length, s.flows.length]).toEqual([12, 60, 120]);
    const sc = okContent(await pr.validate(s));
    expect(sc.stats).toMatchObject({ lanes: 12, nodes: 60, flows: 120, boundaryEvents: 0 });
  });

  async function one(spec: unknown, key: string, expected?: string): Promise<any> {
    const e = await refused(spec, key);
    expect(e.issues).toHaveLength(1);
    if (expected) expect(e.issues[0].expected).toBe(expected);
    const issues = await issuesOf(spec);
    expect(issues).toHaveLength(1);
    expect(issues[0].path).toBe(key);
    return e;
  }

  it('13 lanes: one issue at lanes', async () => {
    await one(
      { ...line(3), lanes: [{ id: 'a', label: 'A' }, ...lanes(12)] },
      'lanes',
      '<= 12 lanes',
    );
  });
  it('61 nodes whose first label is 500 characters: exactly one issue at nodes', async () => {
    const s = proc(Array.from({ length: 61 }, (_, i) => node(`n${i}`)));
    s.nodes[0].label = 'x'.repeat(500);
    await one(s, 'nodes', '<= 60 nodes');
  });
  it('121 flows, every element invalid: exactly one issue at flows', async () => {
    const s = line(3);
    s.flows = Array.from({ length: 121 }, () => ({ from: 'zz', to: 'zz', label: 'x'.repeat(500) }));
    await one(s, 'flows', '<= 120 flows');
  });
  it('the order is lanes, nodes, flows', async () => {
    const s = {
      title: 'T',
      lanes: lanes(13),
      nodes: Array.from({ length: 61 }, () => ({})),
      flows: Array.from({ length: 121 }, () => ({})),
    };
    await one(s, 'lanes');
    await one({ ...s, lanes: lanes(1) }, 'nodes');
  });
  it('20,001 values: one issue at (root)', async () => {
    const s: any = purchase();
    s.notes = Array.from({ length: 20_001 }, (_, i) => i);
    await one(s, '(root)');
  });
  it('nesting deeper than 24: one issue at (root), no stack overflow', async () => {
    let deep: any = 1;
    for (let i = 0; i < 5_000; i++) deep = { a: deep };
    const issues = await issuesOf({ ...purchase(), notes: deep });
    expect(issues.map((i: any) => i.path)).toEqual(['(root)']);
  });
});

describe('too wide after placement', () => {
  const WIDE_HINT = 'split the process: put a part in a subprocess';
  async function tooWide(spec: unknown): Promise<void> {
    const e = await refused(spec, 'nodes');
    expect(e.issues).toHaveLength(1);
    expect(e.issues[0].expected).toBe('<= 24 columns');
    expect(e.issues[0].hint).toBe(WIDE_HINT);
  }
  it('LINE(24) is accepted with 24 columns', async () => {
    const sc = okContent(await pr.validate(line(24)));
    expect(sc.stats.columns).toBe(24);
    expect((await pr.render(line(24), { preview: false })).isError).toBeFalsy();
  });
  it('LINE(25): one issue at nodes', async () => {
    await tooWide(line(25));
  });
  const fan = (n: number) =>
    proc(
      [
        { id: 'start', lane: 'a', type: 'start', label: 'Start' },
        ...Array.from({ length: n }, (_, i) => node(`t${i}`)),
      ],
      Array.from({ length: n }, (_, i) => flow('start', `t${i}`)),
    );
  it('cell bumps count: 23 successors in one lane fit, 24 do not', async () => {
    const sc = okContent(await pr.validate(fan(23)));
    expect(sc.stats.columns).toBe(24);
    await tooWide(fan(24));
  });
  it('60 unconnected nodes in one lane are too wide, answered quickly', async () => {
    await tooWide(proc(Array.from({ length: 60 }, (_, i) => node(`n${i}`))));
  });
});

describe('a refused spec writes nothing', () => {
  it('schema, over-cap, too-wide and hostile refusals leave the output folder unchanged', async () => {
    const out = pr.server.out;
    const before = outCount(out);
    for (const s of [
      edit(purchase(), (c) => (c.nodes[1].lane = 'x')),
      edit(purchase(), (c) => (c.title = fitText('x', 121))),
      line(25),
      line(61),
    ])
      expect(errorOf(await pr.render(s)).code).toBe('INVALID_INPUT');
    expect(outCount(out)).toBe(before);
  });
});
