/* eslint-disable @typescript-eslint/no-explicit-any */
// The dress step (spec: docs/knowledge/spec/member-rows.md section 6 and 7, test list 12 in part): `dressMembers(graph,
// analyzer, { threshold: 40, rowsPerNode: 40 }) -> { graph, rows }`, pure, IR only. Graphs are built by hand with the
// attrs the analyzers emit (`field:<vis><name>`, `method:<vis><name>(...)`, `col.<name>` + `flags.<name>`, `ports`).
import { describe, expect, it } from 'vitest';
import { dressMembers } from '../../src/graph/dress-members.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { cp, edge, ir, node } from '../helpers/draw.ts';

const OPTS = { threshold: 40, rowsPerNode: 40 } as const;
const dress = (raw: unknown, analyzer: 'types' | 'schema' | 'infra') => {
  const graph = GraphSchema.parse(raw);
  const before = JSON.stringify(graph);
  const out: any = dressMembers(graph, analyzer, OPTS);
  expect(JSON.stringify(graph), 'the input graph is not modified').toBe(before);
  return out as { graph: any; rows: any };
};
const typeNode = (
  id: string,
  kind: string,
  attrs: Record<string, unknown>,
  extra: Record<string, unknown> = {},
) => node(id, { label: id, kind, attrs, ...extra });
const comps = (g: any, id: string): any[] =>
  g.nodes.find((n: any) => n.id === id)?.draw?.compartments ?? [];
const nodeDraw = (g: any, id: string): any => g.nodes.find((n: any) => n.id === id)?.draw;
const edgeDraw = (g: any, i = 0): any => g.edges[i]?.draw;

describe('types: selection and rows', () => {
  const cls = typeNode('C', 'class', {
    'field:+id': 'string',
    'field:-secret': '',
    'field:#prot': 'number',
    'field:~pkg': 'Map<string, X>',
    'method:+save(a, b)': 'void',
    'method:-hide()': '',
  });
  it('a class gets two compartments, fields then methods, in attr order, vis words and optional types', () => {
    const { graph, rows } = dress(ir([cls]), 'types');
    const c = comps(graph, 'C');
    expect(c).toHaveLength(2);
    expect(c[0].rows).toEqual([
      { name: 'id', type: 'string', vis: 'public' },
      { name: 'secret', vis: 'private' },
      { name: 'prot', type: 'number', vis: 'protected' },
      { name: 'pkg', type: 'Map<string, X>', vis: 'package' },
    ]);
    expect(c[1].rows).toEqual([
      { name: 'save(a, b)', type: 'void', vis: 'public' },
      { name: 'hide()', vis: 'private' },
    ]);
    expect(rows).toMatchObject({ shown: true, nodes: 1, rows: 6, more: 0 });
    expect(Object.hasOwn(rows, 'reason')).toBe(false);
    expect(GraphSchema.safeParse(graph).success).toBe(true);
  });
  it('an abstract class keeps both compartments even when empty; an empty interface or enum has none', () => {
    const { graph } = dress(
      ir([
        typeNode('A', 'abstract', {}),
        typeNode('I', 'interface', {}),
        typeNode('E', 'enum', {}),
        typeNode('K', 'class', {}),
      ]),
      'types',
    );
    expect(comps(graph, 'A')).toHaveLength(2);
    expect(comps(graph, 'K')).toHaveLength(2);
    expect(comps(graph, 'I')).toHaveLength(0);
    expect(comps(graph, 'E')).toHaveLength(0);
  });
  it('an interface and an enum have one compartment with every member', () => {
    const { graph } = dress(
      ir([
        typeNode('I', 'interface', { 'method:+run()': 'void', 'field:+x': 'int' }),
        typeNode('E', 'enum', { 'field:+RED': '', 'field:+GREEN': '' }),
      ]),
      'types',
    );
    expect(comps(graph, 'I')).toHaveLength(1);
    expect(comps(graph, 'I')[0].rows.map((r: any) => r.name)).toEqual(['run()', 'x']);
    expect(comps(graph, 'E')[0].rows.map((r: any) => r.name)).toEqual(['RED', 'GREEN']);
  });
  it('stereotype subtitles are the fixed words with guillemets; a class has none', () => {
    const l = cp(0xab);
    const r = cp(0xbb);
    const { graph } = dress(
      ir([
        typeNode('I', 'interface', {}),
        typeNode('A', 'abstract', {}),
        typeNode('E', 'enum', {}),
        typeNode('K', 'class', {}),
      ]),
      'types',
    );
    expect(nodeDraw(graph, 'I').subtitle).toBe(`${l}interface${r}`);
    expect(nodeDraw(graph, 'A').subtitle).toBe(`${l}abstract${r}`);
    expect(nodeDraw(graph, 'E').subtitle).toBe(`${l}enumeration${r}`);
    expect(nodeDraw(graph, 'K')?.subtitle).toBeUndefined();
  });
  it('only resolved nodes of the four kinds are selected', () => {
    const { graph, rows } = dress(
      ir([
        typeNode('K', 'class', { 'field:+a': 'int' }),
        typeNode('F', 'function', { 'field:+a': 'int' }),
        typeNode('U', 'class', { 'field:+a': 'int' }, { unresolved: true, reason: 'not analyzed' }),
        typeNode('P', 'package', {}),
      ]),
      'types',
    );
    expect(rows.nodes).toBe(1);
    expect(comps(graph, 'F')).toHaveLength(0);
    expect(comps(graph, 'U')).toHaveLength(0);
    expect(comps(graph, 'P')).toHaveLength(0);
    expect(nodeDraw(graph, 'F')).toBeUndefined();
  });
  it('a key with an unknown visibility character gives no row and counts in rows.skipped', () => {
    const { graph, rows } = dress(
      ir([
        typeNode('K', 'class', {
          'field:+ok': 'int',
          'field:?bad': 'int',
          'method:*bad()': '',
          'field:': 'int',
        }),
      ]),
      'types',
    );
    expect(comps(graph, 'K').flatMap((c: any) => c.rows.map((r: any) => r.name))).toEqual(['ok']);
    expect(rows.skipped).toBe(3);
  });
  it('hostile member names stay data: __proto__ and constructor are own rows, nothing is read through the prototype', () => {
    const attrs = JSON.parse(
      '{"field:+__proto__":"a","field:+constructor":"b","method:+toString()":"c"}',
    );
    const { graph } = dress(ir([typeNode('K', 'class', attrs)]), 'types');
    const names = comps(graph, 'K').flatMap((c: any) => c.rows.map((r: any) => r.name));
    expect(names).toEqual(['__proto__', 'constructor', 'toString()']);
    expect(Object.hasOwn(Object.getPrototypeOf({}), 'name')).toBe(false);
  });
});

describe('row cap per node', () => {
  const many = (nf: number, nm: number, extra: Record<string, unknown> = {}) => {
    const attrs: Record<string, unknown> = {};
    for (let i = 0; i < nf; i++) attrs[`field:+f${i}`] = 'int';
    for (let i = 0; i < nm; i++) attrs[`method:+m${i}()`] = 'void';
    return typeNode('K', 'class', { ...attrs, ...extra });
  };
  it('at most 40 rows over all compartments in order; the rest goes to `more` of the last compartment plus membersTruncated', () => {
    const { graph, rows } = dress(ir([many(30, 30, { membersTruncated: 3 })]), 'types');
    const c = comps(graph, 'K');
    expect(c[0].rows).toHaveLength(30);
    expect(c[1].rows).toHaveLength(10);
    expect(c[1].more).toBe(23); // 20 rows cut by the cap plus 3 cut by the analyzer
    expect(Object.hasOwn(c[0], 'more')).toBe(false);
    expect(rows).toMatchObject({ shown: true, nodes: 1, rows: 40, more: 23 });
  });
  it('membersTruncated 7 on a node under the cap gives +7 more', () => {
    const { graph, rows } = dress(ir([many(5, 5, { membersTruncated: 7 })]), 'types');
    expect(comps(graph, 'K')[1].more).toBe(7);
    expect(rows.more).toBe(7);
  });
  it('a node with fields beyond the cap leaves the methods compartment empty and puts everything in `more`', () => {
    const { graph } = dress(ir([many(45, 4)]), 'types');
    const c = comps(graph, 'K');
    expect(c[0].rows).toHaveLength(40);
    expect(c[1].rows).toHaveLength(0);
    expect(c[1].more).toBe(9);
  });
});

describe('types: edges', () => {
  const g = (kind: string, attrs?: Record<string, unknown>) =>
    ir(
      [typeNode('A', 'class', {}), typeNode('B', 'class', {})],
      [edge('A', 'B', { id: 'e', kind, ...(attrs ? { attrs } : {}) })],
    );
  it('extends: hollow triangle; implements: hollow triangle, dashed; uses: open arrow, dashed', () => {
    expect(edgeDraw(dress(g('extends'), 'types').graph)).toMatchObject({ head: 'triangle-hollow' });
    expect(edgeDraw(dress(g('extends'), 'types').graph).style).toBeUndefined();
    expect(edgeDraw(dress(g('implements'), 'types').graph)).toMatchObject({
      head: 'triangle-hollow',
      style: 'dashed',
    });
    expect(edgeDraw(dress(g('uses'), 'types').graph)).toMatchObject({
      head: 'open',
      style: 'dashed',
    });
  });
  it('association: open arrow, plus the head end label from targetCard when present', () => {
    for (const card of ['1', '0..1', '0..*'])
      expect(edgeDraw(dress(g('association', { targetCard: card }), 'types').graph)).toMatchObject({
        head: 'open',
        endLabels: { head: card },
      });
    const none = edgeDraw(dress(g('association'), 'types').graph);
    expect(none.head).toBe('open');
    expect(none.endLabels).toBeUndefined();
    expect(none.style).toBeUndefined();
  });
  it('an unknown card value is ignored (no label, no end) and counted in rows.unknownCards', () => {
    for (const bad of ['many', '*', '1..*', '', 5])
      expect(
        dress(g('association', { targetCard: bad }), 'types').rows.unknownCards,
        String(bad),
      ).toBe(1);
    const { graph } = dress(g('association', { targetCard: '1..*' }), 'types');
    expect(edgeDraw(graph)?.endLabels).toBeUndefined();
  });
  it('no sourceCard label is ever drawn on types', () => {
    const { graph } = dress(g('association', { targetCard: '0..*', sourceCard: '1' }), 'types');
    expect(edgeDraw(graph).endLabels).toEqual({ head: '0..*' });
  });
  it('an unresolved edge keeps its flags; the draw is merged, never replaced', () => {
    const raw = ir(
      [typeNode('A', 'class', {}), typeNode('B', 'class', {})],
      [
        edge('A', 'B', {
          id: 'e',
          kind: 'uses',
          unresolved: true,
          reason: 'not analyzed',
          draw: { emphasis: 'highlight', style: 'dotted' },
        }),
      ],
    );
    const { graph } = dress(raw, 'types');
    expect(graph.edges[0].unresolved).toBe(true);
    expect(graph.edges[0].reason).toBe('not analyzed');
    expect(edgeDraw(graph).emphasis).toBe('highlight');
    expect(edgeDraw(graph).head).toBe('open');
  });
  it('existing node draw fields are merged: a badge or emphasis survives', () => {
    const raw = ir([
      typeNode(
        'A',
        'interface',
        { 'field:+x': 'int' },
        { draw: { badge: '3', emphasis: 'muted' } },
      ),
    ]);
    const d = nodeDraw(dress(raw, 'types').graph, 'A');
    expect(d.badge).toBe('3');
    expect(d.emphasis).toBe('muted');
    expect(d.compartments).toHaveLength(1);
  });
});

describe('schema', () => {
  const table = (
    id: string,
    cols: [string, string, string?][],
    extra: Record<string, unknown> = {},
  ) => {
    const attrs: Record<string, unknown> = { columns: cols.length };
    for (const [n, t, f] of cols) {
      attrs[`col.${n}`] = t;
      if (f !== undefined) attrs[`flags.${n}`] = f;
    }
    return node(id, { label: id, kind: 'table', attrs: { ...attrs, ...extra } });
  };
  it('a table gets one compartment of columns in attr order with the key from flags, (none) meaning no type', () => {
    const t = table('t', [
      ['id', 'bigint', 'PK,NN'],
      ['uid', 'int', 'FK'],
      ['both', 'int', 'PK,FK,NN'],
      ['mail', 'text', 'UQ,NN'],
      ['uqfk', 'int', 'UQ,FK'],
      ['plain', '(none)', 'NN'],
      ['bare', 'text'],
    ]);
    const { graph, rows } = dress(ir([t]), 'schema');
    const c = comps(graph, 't');
    expect(c).toHaveLength(1);
    expect(c[0].rows).toEqual([
      { name: 'id', type: 'bigint', key: 'pk' },
      { name: 'uid', type: 'int', key: 'fk' },
      { name: 'both', type: 'int', key: 'pk-fk' },
      { name: 'mail', type: 'text', key: 'uq' },
      { name: 'uqfk', type: 'int', key: 'uq-fk' },
      { name: 'plain' },
      { name: 'bare', type: 'text' },
    ]);
    expect(rows).toMatchObject({ shown: true, nodes: 1, rows: 7, more: 0 });
  });
  it('selection: a table with at least one col. attr, resolved; others are left alone', () => {
    const { graph, rows } = dress(
      ir([
        table('t', [['a', 'int']]),
        node('empty', { kind: 'table', attrs: { columns: 0 } }),
        node('u', { kind: 'table', unresolved: true, reason: 'undefined-table' }),
        node('v', { kind: 'view', attrs: { 'col.a': 'int' } }),
      ]),
      'schema',
    );
    expect(rows.nodes).toBe(1);
    for (const id of ['empty', 'u', 'v']) expect(comps(graph, id)).toHaveLength(0);
  });
  it('the 40 row cap shows the analyzer cut too: more = columns minus rows drawn', () => {
    const cols = Array.from({ length: 500 }, (_, i) => [`c${i}`, 'int'] as [string, string]);
    const { graph, rows } = dress(ir([table('t', cols, { columns: 640 })]), 'schema');
    expect(comps(graph, 't')[0].rows).toHaveLength(40);
    expect(comps(graph, 't')[0].more).toBe(600);
    expect(rows).toMatchObject({ rows: 40, more: 600 });
  });
  it('column names that look like prototype keys stay data and read their own flags only', () => {
    const attrs = JSON.parse(
      '{"columns":2,"col.__proto__":"int","flags.__proto__":"PK","col.constructor":"text"}',
    );
    const { graph } = dress(ir([node('t', { kind: 'table', attrs })]), 'schema');
    expect(comps(graph, 't')[0].rows).toEqual([
      { name: '__proto__', type: 'int', key: 'pk' },
      { name: 'constructor', type: 'text' },
    ]);
  });
  it('fk edges: tail from sourceCard, head from targetCard; a missing card is none; no end labels', () => {
    const mk = (attrs: Record<string, unknown>) =>
      ir(
        [table('a', [['x', 'int']]), table('b', [['y', 'int']])],
        [edge('a', 'b', { id: 'e', kind: 'fk', attrs })],
      );
    const cases: [Record<string, unknown>, string, string][] = [
      [{ sourceCard: '0..*', targetCard: '1' }, 'crow-zero-many', 'crow-one'],
      [{ sourceCard: '0..1', targetCard: '0..1' }, 'crow-zero-one', 'crow-zero-one'],
      [{ sourceCard: '0..*', targetCard: '0..1' }, 'crow-zero-many', 'crow-zero-one'],
      [{ sourceCard: '0..1' }, 'crow-zero-one', 'none'],
      [{ targetCard: '1' }, 'none', 'crow-one'],
      [{}, 'none', 'none'],
    ];
    for (const [attrs, tail, head] of cases) {
      const d = edgeDraw(dress(mk(attrs), 'schema').graph);
      expect([d.tail, d.head], JSON.stringify(attrs)).toEqual([tail, head]);
      expect(d.endLabels).toBeUndefined();
    }
    expect(dress(mk({ sourceCard: 'many', targetCard: '1' }), 'schema').rows.unknownCards).toBe(1);
  });
  it('an unresolved fk edge keeps its flags and both ends from its cards', () => {
    const raw = ir(
      [
        table('a', [['x', 'int']]),
        node('u', { kind: 'table', unresolved: true, reason: 'undefined-table' }),
      ],
      [
        edge('a', 'u', {
          id: 'e',
          kind: 'fk',
          unresolved: true,
          reason: 'undefined-table',
          attrs: { sourceCard: '0..*', targetCard: '1' },
        }),
      ],
    );
    const { graph } = dress(raw, 'schema');
    expect(graph.edges[0].unresolved).toBe(true);
    expect(edgeDraw(graph)).toMatchObject({ tail: 'crow-zero-many', head: 'crow-one' });
  });
  it('a graph with nothing selected and no fk edge is returned unchanged in bytes (the dependency view)', () => {
    const raw = ir(
      [node('a', { kind: 'table' }), node('b', { kind: 'table' })],
      [edge('a', 'b', { kind: 'depends' })],
    );
    const { graph, rows } = dress(raw, 'schema');
    expect(JSON.stringify(graph)).toBe(JSON.stringify(GraphSchema.parse(raw)));
    expect(rows).toEqual({ shown: false, nodes: 0, rows: 0, more: 0 });
  });
});

describe('infra compose: ports', () => {
  const svc = (
    ports: string | undefined,
    extra: Record<string, unknown> = {},
    id = 'compose:docker-compose.yml:service:web',
  ) =>
    node(id, {
      label: 'web',
      kind: 'service',
      attrs: { ...(ports !== undefined ? { ports } : {}), ...extra },
    });
  const rowsOf = (g: any, id = 'compose:docker-compose.yml:service:web') =>
    comps(g, id)[0]?.rows.map((r: any) => r.name);
  it('one compartment titled ports with the items as names, in order', () => {
    const { graph, rows } = dress(ir([svc('8080:80,443,53/udp')]), 'infra');
    expect(comps(graph, 'compose:docker-compose.yml:service:web')[0].title).toBe('ports');
    expect(rowsOf(graph)).toEqual(['8080:80', '443', '53/udp']);
    expect(rows).toMatchObject({ shown: true, nodes: 1, rows: 3, more: 0 });
  });
  it('the grammar: ipv4, published (maybe empty), ranges, protocols tcp udp sctp, at most 40 characters', () => {
    const ok = [
      '80',
      '80/tcp',
      '8080:80',
      ':80',
      '8000-8010:80-90/udp',
      '127.0.0.1:8080:80',
      '127.0.0.1::80/sctp',
      '999.999.999.999:1:2',
      '1.2.3.4:80',
    ];
    const bad = [
      '${WEB_PORT}:80',
      'CANARY:80',
      '80/http',
      '80/TCP',
      '123456:80',
      '1.2.3:80:90',
      '1.2.3.4.5:80:90',
      '80-:90',
      '8080:80:90',
      '80:',
      '80/',
      '',
      ' 80',
      '80 ',
      '1-2-3:4',
      `${'1'.repeat(41)}`,
      '80:80/tcp/udp',
      '$(id):80',
      `8080:80${cp(0x202e)}`,
    ];
    const { graph, rows } = dress(ir([svc([...ok, ...bad].join(','))]), 'infra');
    expect(rowsOf(graph)).toEqual(ok);
    expect(rows.rejectedPorts).toBe(bad.length);
    expect(comps(graph, 'compose:docker-compose.yml:service:web')[0].more).toBe(bad.length);
  });
  it('rejected text never reaches the dressed graph', () => {
    const { graph } = dress(ir([svc('${WEB_PORT}:80,CANARY:80,8080:80')]), 'infra');
    const text = JSON.stringify(graph.nodes[0].draw);
    expect(text).not.toContain('WEB_PORT');
    expect(text).not.toContain('CANARY');
    expect(rowsOf(graph)).toEqual(['8080:80']);
  });
  it('more = portsTruncated plus the rejected items', () => {
    const { graph, rows } = dress(ir([svc('8080:80,${X}:1', { portsTruncated: 5 })]), 'infra');
    expect(comps(graph, 'compose:docker-compose.yml:service:web')[0].more).toBe(6);
    expect(rows).toMatchObject({ rows: 1, more: 6, rejectedPorts: 1 });
  });
  it('the compartment is omitted when there is no item and no portsTruncated; kept with only `more` otherwise', () => {
    expect(
      comps(dress(ir([svc(undefined)]), 'infra').graph, 'compose:docker-compose.yml:service:web'),
    ).toHaveLength(0);
    const only = comps(
      dress(ir([svc(undefined, { portsTruncated: 4 })]), 'infra').graph,
      'compose:docker-compose.yml:service:web',
    );
    expect(only).toHaveLength(1);
    expect(only[0].rows).toEqual([]);
    expect(only[0].more).toBe(4);
  });
  it('selection: resolved nodes of kind service whose id starts with compose: only', () => {
    const { graph, rows } = dress(
      ir([
        svc('80'),
        node('k8s:ns:default:Service:s', { kind: 'service', attrs: { ports: '80/TCP' } }),
        node('compose:x', { kind: 'job', attrs: { ports: '80' } }),
        node('compose:y', {
          kind: 'service',
          unresolved: true,
          reason: 'r',
          attrs: { ports: '80' },
        }),
      ]),
      'infra',
    );
    expect(rows.nodes).toBe(1);
    expect(comps(graph, 'k8s:ns:default:Service:s')).toHaveLength(0);
    expect(comps(graph, 'compose:x')).toHaveLength(0);
    expect(comps(graph, 'compose:y')).toHaveLength(0);
  });
  it('compose edges are not changed', () => {
    const raw = ir(
      [svc('80'), svc('81', {}, 'compose:docker-compose.yml:service:db')],
      [
        edge('compose:docker-compose.yml:service:web', 'compose:docker-compose.yml:service:db', {
          id: 'e',
          kind: 'depends_on',
        }),
      ],
    );
    expect(dress(raw, 'infra').graph.edges[0].draw).toBeUndefined();
  });
  it('an infra graph without compose services is unchanged in bytes', () => {
    const raw = ir(
      [node('k8s:a', { kind: 'workload' }), node('k8s:b', { kind: 'workload' })],
      [edge('k8s:a', 'k8s:b', { kind: 'selects' })],
    );
    const { graph, rows } = dress(raw, 'infra');
    expect(JSON.stringify(graph)).toBe(JSON.stringify(GraphSchema.parse(raw)));
    expect(rows).toEqual({ shown: false, nodes: 0, rows: 0, more: 0 });
  });
});

describe('when rows are shown (test 12)', () => {
  const classes = (n: number, extra: Record<string, unknown> = {}) =>
    ir(
      Array.from({ length: n }, (_, i) =>
        typeNode(`C${i}`, 'class', { 'field:+a': 'int', 'method:+m()': 'void', ...extra }),
      ),
      Array.from({ length: n - 1 }, (_, i) =>
        edge(`C${i}`, `C${i + 1}`, { id: `e${i}`, kind: 'extends' }),
      ),
    );
  it('40 nodes: compartments on every selected node, shown true', () => {
    const { graph, rows } = dress(classes(40), 'types');
    expect(rows).toMatchObject({ shown: true, nodes: 40, rows: 80 });
    expect(Object.hasOwn(rows, 'reason')).toBe(false);
    for (let i = 0; i < 40; i++) expect(comps(graph, `C${i}`).length).toBe(2);
    expect(graph.draw?.notes ?? []).toEqual([]);
  });
  it('41 nodes: no compartments, a badge with the member count, the note, edge ends still applied, reason over-40', () => {
    const { graph, rows } = dress(classes(41, { membersTruncated: 3 }), 'types');
    expect(rows).toMatchObject({ shown: false, nodes: 41, reason: 'over-40' });
    for (let i = 0; i < 41; i++) {
      expect(comps(graph, `C${i}`)).toHaveLength(0);
      expect(nodeDraw(graph, `C${i}`).badge).toBe('5'); // 2 rows it would have had plus its more of 3
    }
    expect(graph.draw.notes.map((n: any) => n.text)).toContain(
      'Corner numbers count members; rows are drawn up to 40 boxes.',
    );
    expect(edgeDraw(graph, 0).head).toBe('triangle-hollow');
    expect(GraphSchema.safeParse(graph).success).toBe(true);
  });
  it('the badge counts rows plus more past the cap, and 9999999+ above 9,999,999', () => {
    const big = ir(
      Array.from({ length: 41 }, (_, i) =>
        typeNode(`C${i}`, 'class', {
          'field:+a': 'int',
          membersTruncated: i === 0 ? 9_999_998 : i === 1 ? 9_999_999 : 10,
        }),
      ),
    );
    const { graph } = dress(big, 'types');
    expect(nodeDraw(graph, 'C0').badge).toBe('9999999'); // 1 + 9,999,998
    expect(nodeDraw(graph, 'C1').badge).toBe('9999999+'); // 1 + 9,999,999
    expect(nodeDraw(graph, 'C2').badge).toBe('11');
  });
  it('over 40 nodes the nodes drawn counts only the selected ones as the threshold input N (all nodes of the graph)', () => {
    const raw = ir([
      ...Array.from({ length: 30 }, (_, i) => typeNode(`C${i}`, 'class', { 'field:+a': 'int' })),
      ...Array.from({ length: 11 }, (_, i) => node(`f${i}`, { kind: 'function' })),
    ]);
    const { rows } = dress(raw, 'types');
    expect(rows.reason).toBe('over-40'); // N = 41 nodes in the graph being drawn
    expect(rows.nodes).toBe(30);
  });
  it('a dressed graph over a draw cap falls back to badges for every node, reason draw-cap', () => {
    // 40 classes with 40 fields (1 + 2 + 40 items each = 1,720) plus 19,000 dressed association edges: over 20,000 items
    const nodes = Array.from({ length: 40 }, (_, i) => {
      const attrs: Record<string, unknown> = {};
      for (let k = 0; k < 40; k++) attrs[`field:+f${k}`] = 'int';
      return typeNode(`C${i}`, 'class', attrs);
    });
    const edges = Array.from({ length: 19_000 }, (_, i) =>
      edge(`C${i % 40}`, `C${(i + 1) % 40}`, { kind: 'association' }),
    );
    const { graph, rows } = dress(ir(nodes, edges), 'types');
    expect(rows.reason).toBe('draw-cap');
    expect(rows.shown).toBe(false);
    for (let i = 0; i < 40; i++) {
      expect(comps(graph, `C${i}`)).toHaveLength(0);
      expect(nodeDraw(graph, `C${i}`).badge).toBe('40');
    }
    expect(GraphSchema.safeParse(graph).success).toBe(true);
  }, 60_000);
  it('schema and infra use the same rule: 41 tables give badges and the note', () => {
    const tables = Array.from({ length: 41 }, (_, i) =>
      node(`t${i}`, { kind: 'table', attrs: { columns: 2, 'col.a': 'int', 'col.b': 'int' } }),
    );
    const { graph, rows } = dress(ir(tables), 'schema');
    expect(rows.reason).toBe('over-40');
    expect(nodeDraw(graph, 't0').badge).toBe('2');
    expect(graph.draw.notes).toHaveLength(1);
  });
});

describe('purity and determinism', () => {
  const raw = () =>
    ir(
      [
        typeNode('A', 'class', { 'field:+a': 'int', 'method:-b()': '' }),
        typeNode('B', 'interface', { 'method:+c()': 'x' }),
      ],
      [edge('A', 'B', { id: 'e', kind: 'implements' })],
    );
  it('same input, same output bytes, twice', () => {
    const a = dress(raw(), 'types');
    const b = dress(raw(), 'types');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  it('RowsInfo has only numbers, booleans and fixed words', () => {
    const { rows } = dress(raw(), 'types');
    for (const [k, v] of Object.entries(rows)) {
      expect([
        'shown',
        'nodes',
        'rows',
        'more',
        'skipped',
        'rejectedPorts',
        'unknownCards',
        'reason',
      ]).toContain(k);
      expect(['number', 'boolean', 'string']).toContain(typeof v);
      if (typeof v === 'string') expect(['collapsed', 'over-40', 'draw-cap']).toContain(v);
    }
    expect(Object.hasOwn(rows, 'skipped')).toBe(false); // optional counts only when above 0
  });
});
