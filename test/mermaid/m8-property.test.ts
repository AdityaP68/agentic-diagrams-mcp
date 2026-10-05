// Property tests: random specs full of hostile text always export to source that passes the structural validator,
// or fail with a structured INVALID_INPUT; never INTERNAL, never another exception.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { exportMermaid, type MermaidTypeId } from '../../src/mermaid/index.ts';
import { config } from '../helpers/m8-config.ts';
import { HOSTILE } from '../helpers/m8-hostile.ts';

const RUNS = { numRuns: Number(process.env.M8_RUNS ?? 120) };
const str = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 30 }),
  fc.constantFrom(...HOSTILE),
  fc.string({ maxLength: 20 }),
);
const dir = fc.constantFrom('TB', 'LR', 'BT', 'RL' as const);
const opt = <T>(a: fc.Arbitrary<T>) => fc.option(a, { nil: undefined });

function check(type: MermaidTypeId, spec: unknown, allowInvalid: boolean, direction?: string) {
  try {
    const r = exportMermaid({ type, spec, direction: direction as 'TB', config });
    expect(r.validate.ok).toBe(true);
    expect(r.text.endsWith('\n')).toBe(true);
    return r;
  } catch (e) {
    if (allowInvalid && e instanceof DiagramError && e.code === 'INVALID_INPUT') return undefined;
    throw e;
  }
}

const KINDS = [
  'start',
  'end',
  'decision',
  'database',
  'choice',
  'fork',
  'interface',
  'abstract',
  'person',
  'system_ext',
  'container_db',
  'component',
  'dotted',
  'thick',
  'inherits',
  'implements',
  'bidirectional',
  'composition',
  'EVIL"]',
  '',
];
const graphArb = fc
  .tuple(fc.integer({ min: 1, max: 10 }), fc.integer({ min: 0, max: 4 }))
  .chain(([n, g]) =>
    fc.record({
      labels: fc.array(opt(str), { minLength: n, maxLength: n }),
      kinds: fc.array(opt(fc.constantFrom(...KINDS)), { minLength: n, maxLength: n }),
      attrs: fc.array(
        fc.record({
          description: opt(str),
          technology: opt(str),
          'field:+x': opt(str),
          'method:m(a)': opt(str),
        }),
        { minLength: n, maxLength: n },
      ),
      unresolved: fc.array(fc.boolean(), { minLength: n, maxLength: n }),
      nodeGroup: fc.array(opt(fc.nat({ max: Math.max(g - 1, 0) })), { minLength: n, maxLength: n }),
      parents: fc.array(fc.nat({ max: 1000 }), { minLength: g, maxLength: g }),
      glabels: fc.array(opt(str), { minLength: g, maxLength: g }),
      gboundary: fc.array(opt(fc.constantFrom('enterprise', 'system', 'container', 'x')), {
        minLength: g,
        maxLength: g,
      }),
      edges: fc.array(
        fc.tuple(
          fc.nat({ max: n - 1 }),
          fc.nat({ max: n - 1 }),
          opt(str),
          opt(fc.constantFrom(...KINDS)),
          fc.boolean(),
        ),
        { maxLength: 15 },
      ),
      directed: fc.boolean(),
      title: opt(str),
    }),
  )
  .map((r) => ({
    version: 1,
    directed: r.directed,
    nodes: r.labels.map((label, i) => ({
      id: `id${i}`,
      ...(label === undefined ? {} : { label }),
      ...(r.kinds[i] === undefined ? {} : { kind: r.kinds[i] }),
      attrs: Object.fromEntries(Object.entries(r.attrs[i]!).filter(([, v]) => v !== undefined)),
      ...(r.unresolved[i] ? { unresolved: true } : {}),
      ...(r.nodeGroup[i] !== undefined && r.parents.length
        ? { group: `grp${r.nodeGroup[i]}` }
        : {}),
    })),
    edges: r.edges.map(([s, t, label, kind, unresolved]) => ({
      source: `id${s}`,
      target: `id${t}`,
      ...(label === undefined ? {} : { label }),
      ...(kind === undefined ? {} : { kind }),
      ...(unresolved ? { unresolved: true } : {}),
    })),
    groups: r.parents.map((p, i) => ({
      id: `grp${i}`,
      ...(r.glabels[i] === undefined ? {} : { label: r.glabels[i] }),
      ...(i > 0 && p % (i + 1) < i ? { parent: `grp${p % (i + 1)}` } : {}),
      attrs: r.gboundary[i] === undefined ? {} : { boundary: r.gboundary[i] },
    })),
    meta: r.title === undefined ? {} : { title: r.title },
  }));

describe('Graph IR types', () => {
  for (const type of [
    'flowchart',
    'state-machine',
    'class-diagram',
    'c4-context',
    'c4-container',
    'c4-component',
  ] as const) {
    it(type, () => {
      fc.assert(
        fc.property(graphArb, dir, (g, d) => {
          check(type, g, false, d);
        }),
        RUNS,
      );
    });
  }

  it('mind-map: random trees export; random graphs export or fail with INVALID_INPUT', () => {
    const tree = fc
      .array(fc.tuple(fc.nat({ max: 1000 }), opt(str)), { minLength: 1, maxLength: 12 })
      .map((ns) => ({
        version: 1,
        nodes: ns.map(([, label], i) => ({
          id: `n${i}`,
          ...(label === undefined ? {} : { label }),
        })),
        edges: ns.slice(1).map(([p], i) => ({ source: `n${p % (i + 1)}`, target: `n${i + 1}` })),
      }));
    fc.assert(
      fc.property(tree, (g) => void check('mind-map', g, false)),
      RUNS,
    );
    fc.assert(
      fc.property(graphArb, (g) => void check('mind-map', g, true)),
      RUNS,
    );
  });
});

describe('native specs', () => {
  it('sequence: line count follows the structure', () => {
    const spec = fc
      .tuple(
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 0, max: 10 }),
        fc.integer({ min: 0, max: 4 }),
      )
      .chain(([p, m, n]) =>
        fc.record({
          title: opt(str),
          labels: fc.array(opt(str), { minLength: p, maxLength: p }),
          msgs: fc.array(
            fc.tuple(
              fc.nat({ max: p - 1 }),
              fc.nat({ max: p - 1 }),
              str,
              opt(fc.constantFrom('sync', 'async', 'reply' as const)),
            ),
            { minLength: m, maxLength: m },
          ),
          notes: fc.array(
            fc.tuple(
              fc.nat({ max: p - 1 }),
              opt(fc.nat({ max: p - 1 })),
              str,
              opt(fc.nat({ max: 12 })),
            ),
            { minLength: n, maxLength: n },
          ),
        }),
      );
    fc.assert(
      fc.property(spec, (r) => {
        const out = check(
          'sequence',
          {
            ...(r.title === undefined ? {} : { title: r.title }),
            participants: r.labels.map((l, i) => ({
              id: `p${i}`,
              ...(l === undefined ? {} : { label: l }),
            })),
            messages: r.msgs.map(([f, t, text, kind]) => ({
              from: `p${f}`,
              to: `p${t}`,
              text,
              ...(kind ? { kind } : {}),
            })),
            notes: r.notes.map(([a, b, text, after]) => ({
              over: b === undefined ? `p${a}` : [`p${a}`, `p${b}`],
              text,
              ...(after === undefined ? {} : { afterMessage: after }),
            })),
          },
          false,
        )!;
        const base = 1 + r.labels.length + r.msgs.length + r.notes.length;
        const n = out.text.split('\n').length - 1;
        expect(n === base || n === base + 1).toBe(true);
      }),
      RUNS,
    );
  });

  it('timeline, gantt, roadmap, quadrant, journey, kanban', () => {
    const date = fc
      .integer({ min: 0, max: 20_000 })
      .map((d) => new Date(Date.UTC(2000, 0, 1) + d * 86_400_000).toISOString().slice(0, 10));
    fc.assert(
      fc.property(
        fc.array(fc.tuple(str, str), { minLength: 1, maxLength: 8 }),
        opt(str),
        (ev, title) => {
          check(
            'timeline',
            {
              ...(title === undefined ? {} : { title }),
              events: ev.map(([label, text]) => ({ label, text })),
            },
            false,
          );
        },
      ),
      RUNS,
    );
    const ganttArb = fc.array(
      fc.tuple(
        str,
        fc.array(fc.tuple(str, date, opt(date), opt(fc.integer({ min: 1, max: 400 }))), {
          maxLength: 4,
        }),
      ),
      { minLength: 1, maxLength: 4 },
    );
    fc.assert(
      fc.property(ganttArb, (secs) => {
        let k = 0;
        const spec = {
          sections: secs.map(([name, tasks]) => ({
            name: name || 'x',
            tasks: tasks.map(([label, start, end, days]) => ({
              id: `t${k++}`,
              label,
              start,
              ...(end ? { end } : {}),
              ...(days ? { days } : {}),
            })),
          })),
        };
        // end before start and "no task at all" are legitimate INVALID_INPUT
        check('gantt', spec, true);
        check('roadmap', spec, true);
      }),
      RUNS,
    );
    const unit = fc.double({ min: 0, max: 1, noNaN: true });
    fc.assert(
      fc.property(
        fc.array(fc.tuple(str, unit, unit), { minLength: 1, maxLength: 8 }),
        opt(str),
        opt(str),
        (pts, a, b) => {
          check(
            'quadrant-chart',
            {
              ...(a === undefined
                ? {}
                : { xAxis: { low: a || 'l', ...(b === undefined ? {} : { high: b || 'h' }) } }),
              quadrants: { topRight: b ?? 'a', bottomLeft: a ?? 'b' },
              points: pts.map(([label, x, y]) => ({ label: label || 'p', x, y })),
            },
            false,
          );
        },
      ),
      RUNS,
    );
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            str,
            fc.array(
              fc.tuple(
                str,
                fc.integer({ min: 1, max: 5 }),
                fc.array(str, { minLength: 1, maxLength: 3 }),
              ),
              { maxLength: 3 },
            ),
          ),
          { minLength: 1, maxLength: 3 },
        ),
        (secs) => {
          check(
            'user-journey',
            {
              sections: secs.map(([name, tasks]) => ({
                name: name || 'x',
                tasks: tasks.map(([n, score, actors]) => ({
                  name: n || 'x',
                  score,
                  actors: actors.map((x) => x || 'a'),
                })),
              })),
            },
            false,
          );
        },
      ),
      RUNS,
    );
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            str,
            fc.array(
              fc.tuple(
                str,
                opt(str),
                opt(str),
                opt(fc.constantFrom('Very High', 'High', 'Low', 'Very Low' as const)),
              ),
              { maxLength: 4 },
            ),
          ),
          { minLength: 1, maxLength: 4 },
        ),
        (cols) => {
          const out = check(
            'kanban',
            {
              columns: cols.map(([title, cards]) => ({
                title: title || 'c',
                cards: cards.map(([text, assigned, ticket, priority]) => ({
                  text,
                  ...(assigned === undefined ? {} : { assigned }),
                  ...(ticket === undefined ? {} : { ticket }),
                  ...(priority ? { priority } : {}),
                })),
              })),
            },
            false,
          )!;
          expect(out.text.split('\n').length - 1).toBe(
            1 + cols.length + cols.reduce((n, [, c]) => n + c.length, 0),
          );
        },
      ),
      RUNS,
    );
  });

  it('er-diagram', () => {
    const card = fc.constantFrom('one', 'zero-or-one', 'zero-or-more', 'one-or-more' as const);
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            opt(str),
            fc.array(
              fc.tuple(
                str,
                str,
                fc.array(fc.constantFrom('PK', 'FK', 'UK' as const), { maxLength: 3 }),
                opt(str),
              ),
              { maxLength: 4 },
            ),
          ),
          { minLength: 1, maxLength: 5 },
        ),
        fc.array(
          fc.tuple(fc.nat({ max: 4 }), fc.nat({ max: 4 }), card, card, fc.boolean(), opt(str)),
          { maxLength: 6 },
        ),
        (ents, rels) => {
          check(
            'er-diagram',
            {
              entities: ents.map(([label, attrs], i) => ({
                id: `e${i}`,
                ...(label === undefined ? {} : { label }),
                attributes: attrs.map(([type, name, keys, comment]) => ({
                  type: type || 't',
                  name: name || 'n',
                  keys,
                  ...(comment === undefined ? {} : { comment }),
                })),
              })),
              relationships: rels
                .filter(([a, b]) => a < ents.length && b < ents.length)
                .map(([a, b, fc_, tc, identifying, label]) => ({
                  from: `e${a}`,
                  to: `e${b}`,
                  fromCardinality: fc_,
                  toCardinality: tc,
                  identifying,
                  ...(label === undefined ? {} : { label }),
                })),
            },
            false,
          );
        },
      ),
      RUNS,
    );
  });

  it('git-graph: random step sequences export or fail with INVALID_INPUT', () => {
    const step = fc.oneof(
      fc.record({
        op: fc.constant('commit'),
        id: opt(fc.constantFrom('a', 'b', 'c', 'd', 'a;b', '"x"')),
        tag: opt(str),
        type: opt(fc.constantFrom('NORMAL', 'REVERSE', 'HIGHLIGHT')),
      }),
      fc.record({ op: fc.constant('branch'), name: fc.constantFrom('dev', 'feat', 'fix', 'main') }),
      fc.record({
        op: fc.constant('checkout'),
        name: fc.constantFrom('dev', 'feat', 'fix', 'main'),
      }),
      fc.record({
        op: fc.constant('merge'),
        branch: fc.constantFrom('dev', 'feat', 'fix', 'main'),
        id: opt(fc.constantFrom('m1', 'm2')),
        tag: opt(str),
      }),
      fc.record({ op: fc.constant('cherry-pick'), id: fc.constantFrom('a', 'b', 'c', 'd') }),
    );
    let ok = 0;
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 14 }), (steps) => {
        const clean = steps.map((s) =>
          Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)),
        );
        if (check('git-graph', { steps: [{ op: 'commit', id: 'root' }, ...clean] }, true)) ok++;
      }),
      { numRuns: 400 },
    );
    expect(ok).toBeGreaterThan(0);
  });
});
