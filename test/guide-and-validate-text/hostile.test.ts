/* eslint-disable @typescript-eslint/no-explicit-any */
// Untrusted text, determinism and a generated oracle for `text-cut` (contract:
// docs/knowledge/spec/guide-and-validate-text.md rules 3.3, 3.6; T19, C1). Cut texts of markup characters and CJK give
// the same item shape and leak no character; refused characters stay refused; two servers and reordered keys give
// the same bytes; generated panel sets built only from far-over and far-under texts (C1) match the expected paths
// and the render's truncatedLabels.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CUT_PATH,
  HOST_KINDS,
  T7_PANEL,
  T19_KEY,
  TEXT_CUT,
  W,
  chain,
  cp,
  cutItem,
  cutPaths,
  cutsOf,
  expectedChecks,
  hostOf,
  kvWith,
  okContent,
  withPanels,
  type HostKind,
} from '../helpers/guide-and-validate-text.ts';
import { reordered } from '../helpers/lifecycle.ts';
import { openTools, type Tools } from '../helpers/side-panels.ts';

let t: Tools;
beforeAll(async () => {
  t = await openTools();
}, 60_000);
afterAll(async () => t?.close());

const validated = async (kind: HostKind, spec: unknown): Promise<any> =>
  okContent(await t.validate(kind, spec));

describe('T19: markup characters and CJK (rule 3.6)', () => {
  it('the key is 40 code points', () => {
    expect([...T19_KEY()]).toHaveLength(40);
    expect(T19_KEY().length).toBe(40);
  });

  for (const kind of HOST_KINDS)
    it(`${kind}: same item shape as T7; no U+4E2D, < or & in the checks`, async () => {
      const spec = withPanels(hostOf(kind), [kvWith({ key: T19_KEY(), value: 'x' })]);
      // the renderer cuts this key (one text), so validate must report exactly one
      const r = okContent(await t.render(kind, spec, { preview: false }));
      expect(r.stats.truncatedLabels).toBe(1);
      const own = await validated(kind, hostOf(kind));
      const v = await validated(kind, spec);
      expect(v.valid).toBe(true);
      expect(v.checks).toStrictEqual(expectedChecks(own.checks, ['panels[0].items[0].key']));
      expect(Object.keys(v).every((k) => ['valid', 'kind', 'stats', 'checks'].includes(k))).toBe(
        true,
      );
      const said = JSON.stringify(v.checks);
      expect(said).not.toContain(cp(0x4e2d));
      expect(said).not.toContain('<');
      expect(said).not.toContain('&');
      // nothing of the spec text anywhere in the result
      expect(JSON.stringify(v)).not.toContain(cp(0x4e2d));
    }, 240_000);

  it('property: cut keys of CJK and markup leak no character and keep the item shape', async () => {
    const MARKUP = ['<', '>', '&', '"', "'", '/', '\\'];
    const cjk = fc.integer({ min: 0x4e00, max: 0x9fa5 }).map((c) => cp(c));
    const cases = fc.sample(
      fc.record({
        // at least 30 CJK ideographs (each about one em wide: far over 160 px), then markup
        head: fc.array(cjk, { minLength: 30, maxLength: 34 }),
        tail: fc.array(fc.constantFrom(...MARKUP), { minLength: 1, maxLength: 6 }),
        kind: fc.constantFrom(...HOST_KINDS),
      }),
      { seed: 20261211, numRuns: 12 },
    );
    for (const { head, tail, kind } of cases) {
      const key = [...head, ...tail].join('');
      const spec = withPanels(hostOf(kind), [kvWith({ key, value: 'x' })]);
      const r = okContent(await t.render(kind, spec, { preview: false }));
      expect(r.stats.truncatedLabels, `renderer cuts ${key}`).toBe(1);
      const v = await validated(kind, spec);
      expect(v.valid, key).toBe(true);
      expect(cutsOf(v.checks), key).toStrictEqual([cutItem('panels[0].items[0].key')]);
      const said = JSON.stringify(v.checks);
      for (const ch of new Set([...head, '<', '>', '&'])) expect(said, key).not.toContain(ch);
    }
  }, 240_000);

  it('a cut text with a prototype-like or path-like value still reports an index path only', async () => {
    const v = await validated(
      'process',
      withPanels(chain(10), [
        kvWith({ key: `__proto__${W(40)}`.slice(0, 40), value: `panels[9].title ${W(100)}` }),
      ]),
    );
    expect(cutPaths(v.checks)).toEqual(['panels[0].items[0].key', 'panels[0].items[0].value']);
    for (const p of cutPaths(v.checks)) expect(p).toMatch(CUT_PATH);
    expect(JSON.stringify(v.checks)).not.toContain('__proto__');
  }, 60_000);
});

describe('refused characters stay refused (rule 3.6, unchanged behaviour)', () => {
  for (const [name, ch] of [
    ['bidi override', cp(0x202e)],
    ['zero-width space', cp(0x200b)],
    ['BEL', cp(0x07)],
  ] as const)
    it(`${name} in a long key: valid false with issues, no text-cut`, async () => {
      const r = await t.validate(
        'process',
        withPanels(chain(10), [kvWith({ key: `${W(20)}${ch}${W(18)}`, value: 'x' })]),
      );
      const said = JSON.stringify(r);
      expect(said).not.toContain(TEXT_CUT);
      if (r.isError) expect(r.structuredContent.error.code).toBe('INVALID_INPUT');
      else {
        expect(r.structuredContent.valid).toBe(false);
        expect(r.structuredContent.issues.length).toBeGreaterThan(0);
      }
    }, 60_000);
});

describe('determinism', () => {
  it('same bytes twice, in a second server, and with reordered keys', async () => {
    const other = await openTools();
    try {
      for (const kind of HOST_KINDS) {
        const spec = withPanels(hostOf(kind), [
          T7_PANEL(),
          { kind: 'notes', title: W(60), items: ['ok', W(200)] },
        ]);
        const a = JSON.stringify((await t.validate(kind, spec)).structuredContent);
        const b = JSON.stringify((await t.validate(kind, spec)).structuredContent);
        const c = JSON.stringify((await other.validate(kind, reordered(spec))).structuredContent);
        expect(a).toContain(TEXT_CUT);
        expect(b).toBe(a);
        expect(c).toBe(a);
      }
    } finally {
      await other.close();
    }
  }, 120_000);
});

// ---------- generated panel sets (C1: only far-over and far-under texts, in the T-row contexts) --------------------

interface Gen {
  panels: any[];
  paths: string[];
}
/** One panel from the T-row shapes, each text long or short; returns the panel and its cut paths. */
const panelArb = fc.oneof(
  fc
    .record({
      title: fc.boolean(),
      items: fc.array(fc.tuple(fc.boolean(), fc.boolean(), fc.boolean()), {
        minLength: 1,
        maxLength: 4,
      }),
    })
    .map(({ title, items }) => ({
      build: (i: number): Gen => {
        const paths: string[] = [];
        if (title) paths.push(`panels[${i}].title`);
        const its = items.map(([k, v, chip], j) => {
          if (k) paths.push(`panels[${i}].items[${j}].key`);
          if (v) paths.push(`panels[${i}].items[${j}].value`);
          return {
            key: k ? (chip ? W(12) : W(40)) : 'Owner',
            value: v ? W(120) : 'Disputes team',
            ...(chip ? { color: 'red' } : {}),
          };
        });
        return {
          panels: [{ kind: 'keyvalue', title: title ? W(60) : 'Deadlines', items: its }],
          paths,
        };
      },
    })),
  fc
    .record({ title: fc.boolean(), items: fc.array(fc.boolean(), { minLength: 1, maxLength: 4 }) })
    .map(({ title, items }) => ({
      build: (i: number): Gen => ({
        panels: [
          {
            kind: 'notes',
            ...(title ? { title: W(60) } : {}),
            items: items.map((long) => (long ? W(200) : 'ok')),
          },
        ],
        paths: [
          ...(title ? [`panels[${i}].title`] : []),
          ...items.flatMap((long, j) => (long ? [`panels[${i}].items[${j}]`] : [])),
        ],
      }),
    })),
  fc.record({ head: fc.boolean(), cell: fc.boolean() }).map(({ head, cell }) => ({
    build: (i: number): Gen => ({
      panels: [
        {
          kind: 'table',
          columns: ['A', head ? W(40) : 'B'],
          rows: [
            ['x', 'y'],
            [cell ? W(80) : 'w', 'z'],
          ],
        },
      ],
      paths: [
        ...(head ? [`panels[${i}].columns[1]`] : []),
        ...(cell ? [`panels[${i}].rows[1][0]`] : []),
      ],
    }),
  })),
  fc.array(fc.boolean(), { minLength: 1, maxLength: 4 }).map((items) => ({
    build: (i: number): Gen => ({
      panels: [
        { kind: 'checklist', items: items.map((long) => ({ text: long ? W(120) : 'Receipt' })) },
      ],
      paths: items.flatMap((long, j) => (long ? [`panels[${i}].items[${j}].text`] : [])),
    }),
  })),
  fc.array(fc.boolean(), { minLength: 1, maxLength: 4 }).map((items) => ({
    build: (i: number): Gen => ({
      panels: [
        {
          kind: 'legend',
          items: items.map((long) => ({ label: long ? W(60) : 'approve', color: 'blue' })),
        },
      ],
      paths: items.flatMap((long, j) => (long ? [`panels[${i}].items[${j}].label`] : [])),
    }),
  })),
);
const casesArb = fc.record({
  kind: fc.constantFrom(...HOST_KINDS),
  panels: fc.array(panelArb, { minLength: 1, maxLength: 4 }),
});

describe('property: generated panel sets', () => {
  const cases = fc.sample(casesArb, { seed: 20261211, numRuns: 24 }).map(({ kind, panels }) => {
    const built = panels.map((p, i) => p.build(i));
    return {
      kind,
      panels: built.flatMap((b) => b.panels),
      paths: built.flatMap((b) => b.paths),
    };
  });

  it('validate: the expected paths in the engine sort order with the own findings; valid stays true', async () => {
    for (const c of cases) {
      const own = await validated(c.kind, hostOf(c.kind));
      const v = await validated(c.kind, withPanels(hostOf(c.kind), c.panels));
      const at = `${c.kind} ${JSON.stringify(c.panels).slice(0, 300)}`;
      expect(v.valid, at).toBe(true);
      expect(v.checks, at).toStrictEqual(expectedChecks(own.checks, c.paths));
    }
  }, 240_000);

  it("render: the generated cuts are the renderer's (truncatedLabels = expected count) and the text-cut count", async () => {
    const drawn: number[] = [];
    for (const c of cases) {
      const spec = withPanels(hostOf(c.kind), c.panels);
      const r = okContent(await t.render(c.kind, spec, { preview: false }));
      // the generator's own expectation holds for the renderer today (C1: far over, far under)
      expect(r.stats.truncatedLabels, `${c.kind} ${c.paths.join(' ')}`).toBe(c.paths.length);
      expect(JSON.stringify(r.checks ?? {})).not.toContain(TEXT_CUT);
      drawn.push(r.stats.truncatedLabels);
    }
    for (const [i, c] of cases.entries()) {
      const v = await validated(c.kind, withPanels(hostOf(c.kind), c.panels));
      expect(cutsOf(v.checks).length, `${c.kind} ${c.paths.join(' ')}`).toBe(drawn[i]);
    }
  }, 480_000);
});
