/* eslint-disable @typescript-eslint/no-explicit-any */
// The `text-cut` finding (contract: docs/knowledge/spec/guide-and-validate-text.md rule 3; T6-T18, T20). One warn per
// panel text (and matrix pairs.title) the renderer would cut, at an index-only path, after the kind's own findings,
// in the engine sort order (C5); never in render checks; oracle: as many items as render's stats.truncatedLabels on the same spec.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CUT_PATH,
  G6,
  HOST_KINDS,
  ROWS,
  T18_PANELS,
  T18_PATHS,
  T6_PANEL,
  TEXT_CUT,
  W,
  chain,
  cutItem,
  cutPaths,
  cutsOf,
  expectedChecks,
  guidePanels,
  hostOf,
  MATRIX,
  okContent,
  SEQ,
  withPanels,
  type HostKind,
} from '../helpers/guide-and-validate-text.ts';
import { openTools, type Tools } from '../helpers/side-panels.ts';

let t: Tools;
beforeAll(async () => {
  t = await openTools();
}, 60_000);
afterAll(async () => t?.close());

const validated = async (kind: HostKind, spec: unknown): Promise<any> =>
  okContent(await t.validate(kind, spec));
const rendered = async (kind: HostKind, spec: unknown): Promise<any> =>
  okContent(await t.render(kind, spec, { preview: false }));

const GGUIDE: Record<HostKind, string> = {
  process: 'process',
  sequence: 'sequence',
  'comparison-matrix': 'comparison-matrix',
};

describe('the hosts are not cut (spec, Hosts)', () => {
  for (const kind of HOST_KINDS)
    it(`${kind}: render truncatedLabels 0, validate has no text-cut`, async () => {
      const r = await rendered(kind, hostOf(kind));
      expect(r.stats.truncatedLabels).toBe(0);
      const v = await validated(kind, hostOf(kind));
      expect(v.valid).toBe(true);
      expect(cutsOf(v.checks)).toEqual([]);
    }, 240_000);

  for (const kind of HOST_KINDS)
    it(`${kind}: the guide's own panels example adds no finding (rule 3.5, side-panels T3)`, async () => {
      const own = await validated(kind, hostOf(kind));
      const v = await validated(kind, withPanels(hostOf(kind), guidePanels(GGUIDE[kind])));
      expect(v.valid).toBe(true);
      expect(v.checks).toEqual(own.checks);
    }, 60_000);
});

describe('T6-T15: paths, order, item shape (rules 3, 3.1, 3.2; T20)', () => {
  for (const row of ROWS)
    it(`${row.t} (${row.kind}): ${row.paths.length ? row.paths.join(', ') : 'no text-cut'}`, async () => {
      const own = await validated(row.kind, hostOf(row.kind));
      const v = await validated(row.kind, row.spec());
      expect(v.valid).toBe(true);
      expect(cutPaths(v.checks)).toEqual(row.paths);
      for (const i of cutsOf(v.checks)) {
        expect(i).toStrictEqual(cutItem(i.path));
        expect(Object.keys(i).sort()).toEqual(['code', 'hint', 'path', 'severity']);
        expect(i.path).toMatch(CUT_PATH);
        expect(i.hint).toBe(G6);
      }
      // own findings and cuts in the engine sort order; counts and total over all
      expect(v.checks).toStrictEqual(expectedChecks(own.checks, row.paths));
    }, 60_000);

  it('T6: the checks equal those of CHAIN(10)', async () => {
    const own = await validated('process', chain(10));
    const v = await validated('process', withPanels(chain(10), [T6_PANEL()]));
    expect(v.checks).toStrictEqual(own.checks);
  }, 60_000);

  it('every text of a panel kind in one spec: engine sort order across panels (items before title, columns before rows, key before value)', async () => {
    const panels = [
      { kind: 'table', title: W(60), columns: [W(40), 'B'], rows: [[W(80), 'y']] },
      {
        kind: 'keyvalue',
        title: W(60),
        items: [
          { key: W(40), value: W(120) },
          { key: 'Owner', value: 'x' },
          { key: W(40), value: 'x' },
        ],
      },
      { kind: 'notes', items: [W(200), 'ok', W(200)] },
    ];
    const own = await validated('process', chain(10));
    const v = await validated('process', withPanels(chain(10), panels));
    const paths = [
      'panels[0].columns[0]',
      'panels[0].rows[0][0]',
      'panels[0].title',
      'panels[1].items[0].key',
      'panels[1].items[0].value',
      'panels[1].items[2].key',
      'panels[1].title',
      'panels[2].items[0]',
      'panels[2].items[2]',
    ];
    expect(v.valid).toBe(true);
    expect(cutPaths(v.checks)).toEqual(paths);
    expect(v.checks).toStrictEqual(expectedChecks(own.checks, paths));
  }, 60_000);

  it('matrix: pairs.title comes before the panels', async () => {
    const m = MATRIX();
    m.pairs.title = W(60);
    const v = await validated(
      'comparison-matrix',
      withPanels(m, [{ kind: 'notes', title: W(60), items: ['ok'] }]),
    );
    expect(cutPaths(v.checks)).toEqual(['pairs.title', 'panels[0].title']);
  }, 60_000);
});

describe('T16: the oracle, render truncatedLabels = validate text-cut count (rules 3.3, 3.4)', () => {
  for (const row of ROWS)
    it(`${row.t} (${row.kind})`, async () => {
      const v = await validated(row.kind, row.spec());
      const r = await rendered(row.kind, row.spec());
      expect(r.stats.truncatedLabels).toBe(cutsOf(v.checks).length);
      expect(cutsOf(v.checks).length).toBe(row.paths.length);
      expect(JSON.stringify(r.checks ?? {})).not.toContain(TEXT_CUT);
    }, 240_000);

  for (const kind of HOST_KINDS)
    it(`${kind}: render checks do not change with cut panel texts`, async () => {
      const plain = await rendered(kind, hostOf(kind));
      const cut = await rendered(
        kind,
        withPanels(hostOf(kind), [
          { kind: 'keyvalue', title: W(60), items: [{ key: W(40), value: W(120) }] },
        ]),
      );
      expect(cut.checks).toEqual(plain.checks);
      expect(cut.stats.truncatedLabels - plain.stats.truncatedLabels).toBe(3);
    }, 240_000);
});

describe('rule 3.5: no finding for page title and takeaway, nor for other kinds', () => {
  it('T17: MATRIX + takeaway W(200), title W(120): valid, no text-cut', async () => {
    const m = { ...MATRIX(), takeaway: W(200), title: W(120) };
    const v = await validated('comparison-matrix', m);
    expect(v.valid).toBe(true);
    expect(cutsOf(v.checks)).toEqual([]);
    expect(v.checks).toStrictEqual((await validated('comparison-matrix', MATRIX())).checks);
  }, 60_000);

  it('CHAIN(10) + title W(120) and takeaway W(160): no text-cut', async () => {
    const v = await validated('process', { ...chain(10), title: W(120), takeaway: W(160) });
    expect(v.valid).toBe(true);
    expect(cutsOf(v.checks)).toEqual([]);
  }, 60_000);

  it('SEQ + title and takeaway far too wide: no text-cut', async () => {
    const v = await validated('sequence', { ...SEQ(), title: W(100), takeaway: W(150) });
    expect(JSON.stringify(v)).not.toContain(TEXT_CUT);
  }, 60_000);

  it('other kinds never report text-cut (catalog examples with every string made far too wide)', async () => {
    // every `title` and `label` at any depth made one unbroken word (valid or refused: never a text-cut)
    const widen = (x: any): any =>
      Array.isArray(x)
        ? x.map(widen)
        : x && typeof x === 'object'
          ? Object.fromEntries(
              Object.entries(x).map(([k, v]) => [
                k,
                (k === 'title' || k === 'label') && typeof v === 'string' ? W(40) : widen(v),
              ]),
            )
          : x;
    for (const type of ['lifecycle', 'canvas', 'swot', 'timeline', 'gantt']) {
      const g = okContent(
        await t.server.client.callTool({ name: 'diagram_catalog', arguments: { type } }),
      );
      const kind = g.validateKind;
      for (const source of [g.example, widen(g.example)]) {
        const r = await t.server.client.callTool({
          name: 'validate_diagram',
          arguments: { kind, source },
        });
        expect(JSON.stringify(r), `${type}`).not.toContain(TEXT_CUT);
        expect((r as any).structuredContent?.valid, `${type} stays valid`).toBe(true);
      }
    }
  }, 120_000);
});

describe('T18: the 100-item cap over all findings together (rule 3.2; T20)', () => {
  it('5 keyvalue panels x 16 items, key and value cut: total own + 160, warn includes 160, 100 items', async () => {
    const own = await validated('process', chain(10));
    const v = await validated('process', withPanels(chain(10), T18_PANELS()));
    expect(v.valid).toBe(true);
    expect(T18_PATHS).toHaveLength(160);
    expect(v.checks.total).toBe(own.checks.total + 160);
    expect(v.checks.counts.warn).toBe(own.checks.counts.warn + 160);
    expect(v.checks.counts.error).toBe(own.checks.counts.error);
    expect(v.checks.counts.info).toBe(own.checks.counts.info);
    expect(v.checks.items).toHaveLength(100);
    expect(v.checks).toStrictEqual(expectedChecks(own.checks, T18_PATHS));
  }, 60_000);

  it('the render of T18 counts 160 cut texts', async () => {
    const r = await rendered('process', withPanels(chain(10), T18_PANELS()));
    expect(r.stats.truncatedLabels).toBe(160);
    expect(JSON.stringify(r.checks ?? {})).not.toContain(TEXT_CUT);
  }, 240_000);
});
