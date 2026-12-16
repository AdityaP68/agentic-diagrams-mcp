/* eslint-disable @typescript-eslint/no-explicit-any */
// Unknown-key errors name the allowed keys (contract: docs/knowledge/spec/agent-friction.md section 1, E1-E7).
// Black box: the tools over stdio, and the exported parse functions. Expected lists come from the spec's table or,
// where it fixes none, from the schemas.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { guideFor } from '../../src/authoring/guides.ts';
import { loadConfig } from '../../src/config.ts';
import { parseSpec } from '../../src/diagrams/common.ts';
import { KIND_IDS, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { RowSchema } from '../../src/ir/draw.ts';
import { EdgeSchema, GraphSchema, GroupSchema, NodeSchema } from '../../src/ir/schema.ts';
import { parseGraph } from '../../src/tools/context.ts';
import { testConfig } from '../helpers/config.ts';
import { callTool, cp, errorOf, startServer, type Server } from '../helpers/draw.ts';
import {
  FALLBACK,
  hintFor,
  keysAt,
  kindSchemas,
  PREFIX,
  segmentsOf,
} from '../helpers/schema-keys.ts';
import { loadParse } from '../helpers/sequence-frames.ts';

let server: Server;
let dir: string;
let kinds: Map<string, any>;
beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'friction-')));
  server = await startServer({ DIAGRAM_MCP_READ_ROOTS: dir });
  kinds = await kindSchemas();
}, 60_000);
afterAll(async () => server?.close());

/** The structured error of a call that must be refused as INVALID_INPUT. */
async function refused(tool: string, args: Record<string, unknown>): Promise<any> {
  const r = await callTool(server, tool, args);
  expect(r.isError, `${tool} accepted the input`).toBe(true);
  expect(errorOf(r).code, JSON.stringify(errorOf(r)).slice(0, 400)).toBe('INVALID_INPUT');
  return errorOf(r);
}
const unknownIssues = (issues: any[]): any[] =>
  issues.filter((i) => /^Unrecognized keys?:|^a key of this object$/.test(i.expected));
const issueAt = (e: any, path: string): any => {
  const found = unknownIssues(e.issues).filter((i) => i.path === path);
  expect(found, `no unknown-key issue at ${path}: ${JSON.stringify(e.issues)}`).toHaveLength(1);
  return found[0];
};

const P = [{ id: 'a' }, { id: 'b' }];
const m = (extra: Record<string, unknown> = {}) => ({ from: 'a', to: 'b', text: 'hi', ...extra });
const seq = (messages: unknown[], extra: Record<string, unknown> = {}) => ({
  participants: P,
  messages,
  ...extra,
});

const MESSAGE = PREFIX + 'from, to, text, kind, activate, deactivate, color, strong, time';
const SEQUENCE_ROWS: [string, unknown, string, string, unknown, string][] = [
  ['message', seq([m({ arrow: '->' })]), 'messages[0].arrow', 'arrow', '->', MESSAGE],
  [
    'frame',
    seq([m(), m(), { frame: 'opt', guard: 'g', messages: [m()], label: 'x' }]),
    'messages[2].label',
    'label',
    'x',
    PREFIX + 'frame, guard, over, messages, else',
  ],
  [
    'else branch',
    seq([
      m(),
      m(),
      {
        frame: 'alt',
        guard: 'g',
        messages: [m()],
        else: [{ guard: 'h', messages: [m()], frame: 'opt' }],
      },
    ]),
    'messages[2].else[0].frame',
    'frame',
    'opt',
    PREFIX + 'guard, messages',
  ],
  [
    'inline note',
    seq([
      m(),
      m(),
      m(),
      { frame: 'opt', guard: 'g', messages: [{ note: 'n', over: 'a', after: 1 }] },
    ]),
    'messages[3].messages[0].after',
    'after',
    1,
    PREFIX + 'note, over, color',
  ],
  [
    'top level',
    seq([m()], { subtitle: 'x' }),
    'subtitle',
    'subtitle',
    'x',
    PREFIX + 'title, takeaway, numbered, participants, messages, notes, legend, panels',
  ],
  [
    'legend entry (refined object)',
    seq([m({ color: 'green' })], { legend: [{ label: 'l', color: 'green', style: 'dashed' }] }),
    'legend[0].style',
    'style',
    'dashed',
    PREFIX + 'label, color, kind, strong',
  ],
];

describe('sequence rows of the spec table (E1, E3, E5)', () => {
  it.each(SEQUENCE_ROWS)('%s', async (_name, spec, path, key, got, hint) => {
    const expected = `Unrecognized key: "${key}"`;
    const r = await refused('render_diagram', { kind: 'sequence', spec, preview: false });
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0]).toEqual({ path: `spec.${path}`, expected, got, hint });
    expect(r.hint).toBe(hint);
    expect(r.expected).toBe(expected);
    expect(r.path).toBe(`spec.${path}`);
    expect(r.message).toBe(`Invalid sequence spec: 1 issue(s); first at ${path}: ${hint}`);
    const v = await refused('validate_diagram', { kind: 'sequence', source: spec });
    expect(v.issues[0]).toEqual({ path, expected, got, hint });
    const p = (await loadParse())(structuredClone(spec));
    expect(p.issues[0].hint).toBe(hint);
  });

  it('export_mermaid takes flat messages only: a frame item lists the flat keys at the item', async () => {
    const spec = { participants: P, messages: [m(), { frame: 'opt', messages: [] }] };
    const e = await refused('export_mermaid', { type: 'sequence', spec });
    const i = issueAt(e, 'messages[1]');
    expect(i.hint).toBe(PREFIX + 'from, to, text, kind');
    expect(i.expected).toBe('Unrecognized keys: "frame", "messages"');
    expect(i.got).toBe('object');
  });
});

const graph = (over: Record<string, unknown> = {}) => ({
  version: 1,
  nodes: [{ id: 'a' }, { id: 'b' }],
  edges: [],
  ...over,
});
const badNode = graph({ nodes: [{ id: 'a', label: 'A', shape: 'box' }] });
const nodeHint = () => hintFor(keysAt(NodeSchema)!);

describe('Graph IR (issuesFromZod of errors.ts)', () => {
  it('node: lists draw, not shape, and the headline carries the list (E5)', async () => {
    const e = await refused('render_graph', { graph: badNode, preview: false });
    const hint = nodeHint();
    expect(hint.slice(PREFIX.length).split(', ')).toContain('draw');
    expect(hint.slice(PREFIX.length).split(', ')).not.toContain('shape');
    expect(e.issues).toEqual([
      { path: 'nodes[0]', expected: 'Unrecognized key: "shape"', got: 'object', hint },
    ]);
    expect(e.hint).toBe(hint);
    expect(e.path).toBe('nodes[0]');
    expect(e.message).toBe(`Invalid graph: 1 issue(s); first at nodes[0]: ${hint}`);
  });

  const CASES: [string, unknown, string, () => string[]][] = [
    [
      'edge',
      graph({ edges: [{ source: 'a', target: 'b', color: 'red' }] }),
      'edges[0]',
      () => keysAt(EdgeSchema)!,
    ],
    [
      'group',
      graph({ groups: [{ id: 'g', color: 'red' }] }),
      'groups[0]',
      () => keysAt(GroupSchema)!,
    ],
    ['root', graph({ title: 'x' }), '(root)', () => keysAt(GraphSchema)!],
    [
      'graph draw block',
      graph({ draw: { subtitle: 'x' } }),
      'draw',
      () => keysAt(GraphSchema, ['draw'])!,
    ],
    [
      'member row with a nullable key',
      graph({
        nodes: [{ id: 'a', draw: { compartments: [{ rows: [{ name: 'n', nullable: true }] }] } }],
      }),
      'nodes[0].draw.compartments[0].rows[0]',
      () => keysAt(RowSchema)!,
    ],
  ];
  it.each(CASES)('%s', async (_name, g, path, keys) => {
    const e = await refused('validate_diagram', { kind: 'graph', source: g });
    expect(issueAt(e, path).hint).toBe(hintFor(keys()));
  });

  it('graphFile and export_mermaid graph specs list the keys too', async () => {
    // graphFile takes a plain file name inside the output directory
    mkdirSync(server.out, { recursive: true });
    writeFileSync(join(server.out, 'bad.json'), JSON.stringify(badNode));
    const a = await refused('render_graph', { graphFile: 'bad.json', preview: false });
    expect(issueAt(a, 'nodes[0]').hint).toBe(nodeHint());
    const b = await refused('export_mermaid', { type: 'state-machine', spec: badNode });
    expect(issueAt(b, 'nodes[0]').hint).toBe(nodeHint());
  });

  it('config file errors list the config keys (O3)', () => {
    writeFileSync(join(dir, 'diagram-mcp.config.json'), JSON.stringify({ outdirectory: 'x' }));
    let thrown: any;
    try {
      loadConfig({ cwd: dir, env: {} });
    } catch (e) {
      thrown = e;
    }
    expect(thrown?.code).toBe('INVALID_INPUT');
    const hint = thrown.detail.hint as string;
    expect(hint.startsWith(PREFIX), hint).toBe(true);
    const names = hint.slice(PREFIX.length).split(', ');
    for (const k of ['readRoots', 'outDir', 'outLayout', 'style', 'limits'])
      expect(names).toContain(k);
    expect(hint).not.toContain('outdirectory');
    expect(thrown.detail.expected).toBe('Unrecognized key: "outdirectory"');
    expect(thrown.message).toBe(`Invalid config file: 1 issue(s); first at (root): ${hint}`);
  });
});

const life = (state: Record<string, unknown> = {}) => ({
  title: 't',
  subject: 's',
  initial: 'a',
  states: [{ id: 'a', label: 'A', ...state }],
  transitions: [],
});
const canvas = (over: Record<string, unknown> = {}, box: Record<string, unknown> = {}) => ({
  title: 't',
  rows: [{ id: 'r' }],
  columns: [{ id: 'c' }],
  boxes: [{ id: 'b', row: 'r', col: 'c', label: 'B', ...box }],
  ...over,
});

describe('lifecycle and kit kinds (issuesFromZod of common.ts)', () => {
  it('lifecycle state with an extra key: the path ends in the key, the walk stops before it', async () => {
    const e = await refused('render_diagram', {
      kind: 'lifecycle',
      spec: life({ colour: 'red' }),
      preview: false,
    });
    const hint = hintFor(keysAt(kinds.get('lifecycle'), ['states', 0])!);
    expect(hint.slice(PREFIX.length).split(', ').sort()).toEqual(
      ['description', 'id', 'internalName', 'jumpsInto', 'label', 'tone', 'type'].sort(), // tone: authored-kind-fixes section 4; jumpsInto: lifecycle-weight-and-colour W1
    );
    expect(e.issues).toEqual([
      { path: 'spec.states[0].colour', expected: 'Unrecognized key: "colour"', got: 'red', hint },
    ]);
    expect(e.message).toBe(
      `Invalid lifecycle spec: 1 issue(s); first at states[0].colour: ${hint}`,
    );
  });

  it('a key inside a union or lazy branch gets the fixed fallback text (E4)', async () => {
    const spec = {
      title: 't',
      rules: [{ name: 'r', body: { type: 'terminal', text: 'a', extra: 1 } }],
    };
    const e = await refused('render_diagram', { kind: 'railroad', spec, preview: false });
    expect(issueAt(e, 'spec.rules[0].body.extra').hint).toBe(FALLBACK);
    expect(e.hint).toBe(FALLBACK);
  });
});

describe('canvas mapper', () => {
  it('box with an extra key: list from the schema, expected, got and path as before', async () => {
    const e = await refused('render_diagram', {
      kind: 'canvas',
      spec: canvas({}, { colour: 'red' }),
      preview: false,
    });
    const hint = hintFor(keysAt(kinds.get('canvas'), ['boxes', 0])!);
    expect(e.issues).toEqual([
      { path: 'spec.boxes[0].colour', expected: 'a key of this object', got: 'red', hint },
    ]);
    expect(e.message).toBe(`Invalid canvas spec: 1 issue(s); first at boxes[0].colour: ${hint}`);
  });

  it('every strict object of the canvas lists its own keys', async () => {
    const spec = canvas({
      zzz: 1,
      rows: [{ id: 'r', zzz: 1 }],
      columns: [{ id: 'c', zzz: 1 }],
      edges: [{ id: 'e', from: 'b', to: 'b', zzz: 1 }],
      zones: [{ id: 'z', rows: ['r', 'r'], cols: ['c', 'c'], zzz: 1 }],
      legend: [{ id: 'l', color: 'red', label: 'x', zzz: 1 }],
    });
    const e = await refused('validate_diagram', { kind: 'canvas', source: spec });
    const s = kinds.get('canvas');
    expect(issueAt(e, 'zzz').hint).toBe(hintFor(keysAt(s)!));
    for (const part of ['rows', 'columns', 'edges', 'zones', 'legend'])
      expect(issueAt(e, `${part}[0].zzz`).hint, part).toBe(hintFor(keysAt(s, [part, 0])!));
  });

  it('a hostile key becomes ? in the path and no code point of it reaches the hint (E2)', async () => {
    const key = cp(0x202e, 0x200b, 0x3a9, 0x2066, 0xfeff);
    const e = await refused('validate_diagram', {
      kind: 'canvas',
      source: canvas({}, { [key]: 1 }),
    });
    const i = issueAt(e, 'boxes[0].?');
    expect(i.hint).toBe(hintFor(keysAt(kinds.get('canvas'), ['boxes', 0])!));
    for (const ch of key) expect(i.hint).not.toContain(ch);
  });
});

describe('prototype keys given as own keys', () => {
  const own = (o: unknown): any =>
    JSON.parse(JSON.stringify(o).replace('"MARK":1', '"__proto__":1'));

  it('graph node, lifecycle state and canvas box: rejected as before, the hint lists schema keys only', async () => {
    const cases: [string, unknown, string, () => string[]][] = [
      [
        'graph',
        own(graph({ nodes: [{ id: 'a', MARK: 1 }] })),
        'nodes[0]',
        () => keysAt(NodeSchema)!,
      ],
      [
        'lifecycle',
        own(life({ MARK: 1 })),
        'states[0].__proto__',
        () => keysAt(kinds.get('lifecycle'), ['states', 0])!,
      ],
      [
        'canvas',
        own(canvas({}, { MARK: 1 })),
        'boxes[0].__proto__',
        () => keysAt(kinds.get('canvas'), ['boxes', 0])!,
      ],
    ];
    for (const [kind, source, path, keys] of cases) {
      expect(JSON.stringify(source)).toContain('"__proto__":1');
      const e = await refused('validate_diagram', { kind, source });
      const i = issueAt(e, path);
      expect(i.hint, kind).toBe(hintFor(keys()));
      expect(i.hint).not.toContain('__proto__');
    }
    expect(Object.keys(Object.prototype)).toEqual([]);
  });
});

describe('other errors are unchanged (E7)', () => {
  it('a wrong type keeps its zod hint, also beside an unknown key', async () => {
    const e = await refused('validate_diagram', {
      kind: 'graph',
      source: graph({ nodes: [{ id: 'a', label: 5 }] }),
    });
    expect(e.issues).toEqual([
      {
        path: 'nodes[0].label',
        expected: 'string',
        got: 5,
        hint: 'Invalid input: expected string, received number',
      },
    ]);
    const both = await refused('validate_diagram', {
      kind: 'sequence',
      source: seq([m({ text: 5, arrow: 1 })]),
    });
    expect(both.issues.find((i: any) => i.path === 'messages[0].text').hint).toBe(
      'Invalid input: expected string, received number',
    );
    expect(issueAt(both, 'messages[0].arrow').hint).toBe(MESSAGE);
  });

  it('render_data_structure keeps its own list', async () => {
    const e = await refused('render_data_structure', {
      kind: 'bst',
      params: { keys: [1], zzz: 1 },
      preview: false,
    });
    expect(e.issues).toEqual([
      {
        path: 'params',
        expected: 'only these fields: keys, ops',
        got: 'zzz',
        hint: 'Unrecognized key: "zzz"',
      },
    ]);
  });

  it('a union that matches no branch keeps its hint', async () => {
    const e = await refused('validate_diagram', {
      kind: 'graph',
      source: graph({ nodes: [{ id: 'a', attrs: { k: {} } }] }),
    });
    expect(e.issues).toEqual([
      { path: 'nodes[0].attrs.k', expected: 'Invalid input', got: 'object', hint: 'Invalid input' },
    ]);
  });
});

describe('determinism (E6)', () => {
  it('the same input gives the same bytes; the input keys never change the list', async () => {
    const call = (g: unknown) => refused('validate_diagram', { kind: 'graph', source: g });
    const a = await call(badNode);
    const b = await call(badNode);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    const c = await call(graph({ nodes: [{ zz: 1, label: 'A', yy: 2, id: 'a' }] }));
    expect(c.hint).toBe(nodeHint());
    expect(c.expected).toBe('Unrecognized keys: "zz", "yy"');
  });
});

describe('the schema walk through exported parse functions (E1, E4, E6)', () => {
  const inner = () => z.strictObject({ zeta: z.number().optional(), alpha: z.number().optional() });
  const LIST = PREFIX + 'zeta, alpha';
  const hintOf = (schema: z.ZodType, value: unknown): string => {
    const p = parseSpec(schema, value, 100) as any;
    expect(p.ok).toBe(false);
    const found = p.issues.filter((i: any) => /^Unrecognized/.test(i.expected));
    expect(found, JSON.stringify(p.issues).slice(0, 300)).toHaveLength(1);
    return found[0].hint;
  };
  const bad = { extra: 1 };

  const THROUGH: [string, z.ZodType, unknown][] = [
    ['object shape', z.strictObject({ w: inner() }), { w: bad }],
    ['array element', z.strictObject({ w: z.array(inner()) }), { w: [bad] }],
    ['optional', z.strictObject({ w: inner().optional() }), { w: bad }],
    ['nullable', z.strictObject({ w: inner().nullable() }), { w: bad }],
    ['default', z.strictObject({ w: inner().default({}) }), { w: bad }],
    ['readonly', z.strictObject({ w: inner().readonly() }), { w: bad }],
    ['pipe input', z.strictObject({ w: inner().transform((v) => v) }), { w: bad }],
    ['refine', z.strictObject({ w: inner().refine(() => true) }), { w: bad }],
    ['superRefine', z.strictObject({ w: inner().superRefine(() => undefined) }), { w: bad }],
    ['root', inner(), bad],
  ];
  it.each(THROUGH)('steps through %s, in declaration order', (_name, schema, value) => {
    expect(hintOf(schema, value)).toBe(LIST);
  });

  const UNRESOLVED: [string, z.ZodType, unknown][] = [
    ['union', z.strictObject({ w: z.union([inner(), z.string()]) }), { w: bad }],
    [
      'discriminated union',
      z.strictObject({
        w: z.discriminatedUnion('t', [
          z.strictObject({ t: z.literal('a') }),
          z.strictObject({ t: z.literal('b') }),
        ]),
      }),
      { w: { t: 'a', extra: 1 } },
    ],
    ['record', z.strictObject({ w: z.record(z.string(), inner()) }), { w: { k: bad } }],
    ['lazy', z.strictObject({ w: z.lazy(() => inner()) }), { w: bad }],
    ['tuple', z.strictObject({ w: z.tuple([inner()]) }), { w: [bad] }],
  ];
  it.each(UNRESOLVED)('%s gives the fixed text and no throw (E4)', (_name, schema, value) => {
    expect(hintOf(schema, value)).toBe(FALLBACK);
  });

  it('resolves 32 path segments and gives up past 32', () => {
    const nest = (depth: number): [z.ZodType, unknown] => {
      let schema: z.ZodType = inner();
      let value: unknown = bad;
      for (let i = 0; i < depth; i++) {
        schema = z.strictObject({ n: schema });
        value = { n: value };
      }
      return [schema, value];
    };
    expect(hintOf(...nest(32))).toBe(LIST);
    expect(hintOf(...nest(33))).toBe(FALLBACK);
  });

  it('lists at most 40 names, then says how many are left out', () => {
    for (const n of [39, 40, 41, 45]) {
      const names = Array.from({ length: n }, (_, i) => `k${i}`);
      const schema = z.strictObject(
        Object.fromEntries(names.map((k) => [k, z.number().optional()])),
      );
      const head = PREFIX + names.slice(0, 40).join(', ');
      expect(hintOf(schema, bad), String(n)).toBe(n > 40 ? `${head}, ...(+${n - 40})` : head);
    }
  });

  it('memoizes per schema object, not per path', () => {
    const a = z.strictObject({ w: z.strictObject({ one: z.number().optional() }) });
    const b = z.strictObject({ w: z.strictObject({ two: z.number().optional() }) });
    for (const [schema, name] of [
      [a, 'one'],
      [b, 'two'],
      [a, 'one'],
      [b, 'two'],
    ] as const)
      expect(hintOf(schema, { w: bad })).toBe(PREFIX + name);
  });
});

describe('no input text reaches the hint (E2, property)', () => {
  const anyKey = (taken: string[]) =>
    fc.string({ unit: 'binary', maxLength: 24 }).filter((k) => !taken.includes(k));

  it('Graph IR node', () => {
    const taken = keysAt(NodeSchema)!;
    const config = testConfig();
    fc.assert(
      fc.property(anyKey(taken), (key) => {
        const node = Object.fromEntries<unknown>([
          ['id', 'a'],
          [key, 1],
        ]);
        let thrown: any;
        try {
          parseGraph({ version: 1, nodes: [node] }, config);
        } catch (e) {
          thrown = e;
        }
        expect(thrown?.detail?.hint).toBe(hintFor(taken));
      }),
    );
  });

  it('kit kind', () => {
    const schema = kinds.get('bar');
    const taken = keysAt(schema)!;
    fc.assert(
      fc.property(anyKey(taken), (key) => {
        const spec = Object.fromEntries<unknown>([
          ['title', 't'],
          ['categories', ['q']],
          ['series', [{ name: 's', values: [1] }]],
          [key, 1],
        ]);
        const p = parseSpec(schema, spec) as any;
        expect(p.ok).toBe(false);
        const found = p.issues.filter((i: any) => /^Unrecognized/.test(i.expected));
        for (const i of found) expect(i.hint).toBe(hintFor(taken));
      }),
    );
  });
});

/** One copy of `value` per distinct kind of object in it, each with the extra key in that object. */
function injected(value: unknown, key: string): unknown[] {
  const out = new Map<string, unknown>();
  const visit = (v: any, at: (string | number)[]): void => {
    if (Array.isArray(v)) v.forEach((c, i) => visit(c, [...at, i]));
    else if (v && typeof v === 'object') {
      const shape = at.map((s) => (typeof s === 'number' ? '[]' : s)).join('.');
      if (!out.has(shape)) {
        const copy = structuredClone(value) as any;
        at.reduce((o, s) => o[s], copy)[key] = 1;
        out.set(shape, copy);
      }
      for (const [k, c] of Object.entries(v)) visit(c, [...at, k]);
    }
  };
  visit(value, []);
  return [...out.values()];
}

describe('every render_diagram kind: unknown keys at each object of its guide example', () => {
  it.each([...KIND_IDS])('%s', (kind) => {
    const schema = kinds.get(kind);
    if (kind !== 'sequence') expect(schema, `no schema found for ${kind}`).toBeDefined();
    let checked = 0;
    for (const spec of injected(guideFor(kind).example, 'zzqx')) {
      const v = validateCustomDiagram(kind, spec);
      if (v.valid) continue;
      for (const i of unknownIssues(v.issues)) {
        checked++;
        const hint = i.hint as string;
        expect(hint, i.path).not.toContain('zzqx');
        if (schema) {
          const keys = keysAt(schema, segmentsOf(i.path).slice(0, -1));
          expect(hint, `${kind} ${i.path}`).toBe(keys ? hintFor(keys) : FALLBACK);
        } else expect(hint.startsWith(PREFIX), `${kind} ${i.path}: ${hint}`).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
