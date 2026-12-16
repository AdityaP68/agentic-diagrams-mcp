/* eslint-disable @typescript-eslint/no-explicit-any */
// The two goldens this row moves, the registry entry that records them, and the unchanged surface (spec section 5;
// plan tests T11 and T12). The goldens are changed only with
//   npm run snapshots:update -- --reason "dress: fk lines between schemas are dashed, legend names them" --files <this file>
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectGolden } from '../helpers/golden.ts';
import {
  GOLDEN_MOVES,
  baseOf,
  gitRunner,
  goldenProblems,
  haveRef,
  readGoldenChanges,
  registryProblems,
} from '../helpers/golden-moves.ts';
import { ITEMS } from '../harness-efficiency/support.ts';
import { renderPng } from '../helpers/m6.ts';
import { packageFacts } from '../helpers/package-facts.ts';
import { ledgerPanels, ledgerPanelsPicture } from '../helpers/panels-for-lifecycle-and-graph.ts';
import { panelBoxes, placementProblems } from '../helpers/side-panels.ts';
import {
  CANARY,
  clone,
  dressed,
  hasCompartments,
  openServer,
  renderVia,
  schemaIrOf,
  textOf,
} from '../helpers/schema-to-dressed-er.ts';
import { dashOf, edgeGroups, legendEntryText, legendKeys } from '../helpers/draw.ts';
import {
  BASE_TAG,
  DASH_WORDS,
  ITEM,
  MOVED_GOLDENS,
  TOOLS_SHA,
  crossIndexes,
  repo,
  solidAll,
  type Server,
} from './support.ts';

const git = gitRunner();
const haveBase = (): boolean => haveRef(BASE_TAG);
const goldenText = (name: string): string => readFileSync(join(repo, 'test/golden', name), 'utf8');

let s: Server;
beforeAll(async () => {
  s = await openServer();
}, 60_000);
afterAll(async () => s?.close());

/** The picture of `schema.ledger.dressed.svg` (test/schema-to-dressed-er/golden.test.ts): the analyzer IR plus a draw. */
function ledgerPicture(ir: any): any {
  const g = clone(ir);
  const at = (label: string) => {
    const n = g.nodes.find((x: any) => x.label === label);
    if (!n) throw new Error(`no table ${label}`);
    return n;
  };
  at('ledger.accounts').draw = { subtitle: 'chart of accounts' };
  at('ledger.entry_lines').draw = { subtitle: 'debits and credits', emphasis: 'highlight' };
  at('recon.matches').draw = { subtitle: 'one bank line to one ledger line' };
  return dressed(
    g,
    { numbers: true },
    {
      title: 'Ledger and bank reconciliation',
      takeaway:
        'Every bank statement line is matched to a ledger entry line or becomes an exception.',
      notes: [
        { text: 'The lines of an entry sum to zero.', on: at('ledger.entries').id },
        { text: 'A statement line is matched at most once.' },
      ],
    },
  );
}

/** The three lines of the fixture that cross schemas, as the picture's edge labels (column -> column). */
const CROSS_LABELS = ['account_id -> id', 'currency_code -> code', 'entry_line_id -> id'];
/** Edge labels of the edge groups drawn dashed (ELK: class token and the `10 5` dash), sorted. */
function dashedEdgeTexts(svg: string): string[] {
  return edgeGroups(svg)
    .filter((g) => g.classes.includes('draw_style_dashed') && dashOf(g.html).includes('10 5'))
    .map((g) => {
      const texts = [...g.html.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) =>
        textOf(m[1]!),
      );
      return texts.find((t) => t.includes(' -> ')) ?? '?';
    })
    .sort();
}
/** What the spec describes for a dressed ledger picture. */
function expectDashedLedger(svg: string): void {
  expect(dashedEdgeTexts(svg)).toEqual(CROSS_LABELS);
  expect(edgeGroups(svg).filter((g) => g.classes.includes('draw_style_dashed'))).toHaveLength(3);
  expect(legendKeys(svg)).toContain('style:solid');
  expect(legendKeys(svg)).toContain('style:dashed');
  expect(legendEntryText(svg, 'style:dashed')).toContain(DASH_WORDS);
  expect(legendKeys(svg).filter((k) => k === 'style:dashed')).toHaveLength(1);
}

describe('the two moved goldens', () => {
  it('[golden pending snapshots:update] schema.ledger.dressed.svg', async () => {
    const ir = await schemaIrOf(s, 'ledger');
    const r = await renderVia(s, ledgerPicture(ir), { engine: 'elk', theme: 'light' });
    expect(r.rows).toMatchObject({ shown: true, nodes: 11 });
    expect(hasCompartments(r.svg)).toBe(true);
    expect(r.svg).not.toContain(CANARY);
    expectDashedLedger(r.svg);
    await renderPng(r.svg);
    // the committed file shows the same dashed lines and words (red until the golden is moved)
    expectDashedLedger(goldenText('schema.ledger.dressed.svg'));
    expectGolden('schema.ledger.dressed.svg', r.svg);
  }, 240_000);

  it('[golden pending snapshots:update] schema.ledger.dressed-panels.svg', async () => {
    const ir = await schemaIrOf(s, 'ledger');
    const r = await renderVia(s, ledgerPanelsPicture(ir), { engine: 'elk', theme: 'light' });
    expect(r.rows).toMatchObject({ shown: true, nodes: 11 });
    expect(panelBoxes(r.svg).map((b) => b.kind)).toEqual(['notes', 'keyvalue']);
    // the added legend row may shift the panels; they stay placed beside the picture without overlap
    expect(placementProblems(r.svg, ledgerPanels())).toEqual([]);
    expectDashedLedger(r.svg);
    await renderPng(r.svg);
    expectDashedLedger(goldenText('schema.ledger.dressed-panels.svg'));
    expectGolden('schema.ledger.dressed-panels.svg', r.svg);
  }, 240_000);

  it('the same two pictures with the cross lines turned solid by the author are the old pictures: no dashed line, no dashed words', async () => {
    const ir = await schemaIrOf(s, 'ledger');
    expect(crossIndexes(ir)).toHaveLength(3);
    const r = await renderVia(s, ledgerPicture(solidAll(ir)), { engine: 'elk', theme: 'light' });
    expect(dashedEdgeTexts(r.svg)).toEqual([]);
    expect(r.svg).not.toContain(DASH_WORDS);
  }, 240_000);

  it('the shop golden (no schemas) and the analyzer goldens are not touched: schema.shop.rows.svg has no dash', () => {
    const shop = goldenText('schema.shop.rows.svg');
    expect(shop).not.toContain('draw_style_dashed');
    expect(shop).not.toContain(DASH_WORDS);
  });
});

describe('T12 (spec section 5): the registry entry and the git diff against the base tag', () => {
  const own = (): any => GOLDEN_MOVES.find((m) => m.item === ITEM);

  it('GUESS(G7) the entry is the one after lifecycle-weight-and-colour: base the previous tag, two files moved, none added', () => {
    const i = GOLDEN_MOVES.findIndex((m) => m.item === ITEM);
    expect(i, `no registry entry for ${ITEM} in test/helpers/golden-moves.ts`).toBeGreaterThan(0);
    expect(GOLDEN_MOVES[i - 1]!.item).toBe('lifecycle-weight-and-colour');
    expect(own().base).toBe(BASE_TAG);
    expect(baseOf(ITEM)).toBe(BASE_TAG);
    expect([...own().moved]).toEqual(MOVED_GOLDENS);
    expect(own().added).toEqual([]);
  });

  it('the registry stays consistent and the 26 earlier entries are untouched', () => {
    expect(registryProblems(GOLDEN_MOVES)).toEqual([]);
    expect(GOLDEN_MOVES.slice(0, 26).map((m) => m.item)).toEqual([
      ...ITEMS,
      'lifecycle-weight-and-colour',
    ]);
    expect(GOLDEN_MOVES.at(-1)!.item).toBe(ITEM);
  });

  it('exactly the two ledger goldens differ from the base tag, both modified, nothing added or deleted', (ctx) => {
    if (!haveBase()) return ctx.skip();
    const changes = readGoldenChanges(BASE_TAG);
    expect(goldenProblems(ITEM, changes, { exact: true })).toEqual([]);
    expect(changes.map((c) => `${c.status} ${c.path}`)).toEqual(MOVED_GOLDENS.map((p) => `M ${p}`));
  });

  it('the two style tables did not move', (ctx) => {
    if (!haveBase()) return ctx.skip();
    expect(
      git([
        'diff',
        '--name-only',
        BASE_TAG,
        '--',
        'test/golden/style-spec-hashes.json',
        'test/golden/style-parity.json',
      ]).trim(),
    ).toBe('');
  });
});

describe('T11 (spec section 5): the tool surface and the always-loaded docs are unchanged', () => {
  it('18 tools, 9,003 tokens, definitions byte-identical to the lifecycle-weight-and-colour pin', async () => {
    const tools = (await s.client.listTools()).tools;
    const tokens = tools.reduce(
      (sum, x) =>
        sum +
        Math.round(
          JSON.stringify({
            name: x.name,
            description: x.description,
            inputSchema: x.inputSchema,
            annotations: x.annotations,
          }).length / 4,
        ),
      0,
    );
    expect(tools).toHaveLength(18);
    expect(tokens).toBe(9003);
    const text = JSON.stringify(tools);
    expect(createHash('sha256').update(text).digest('hex')).toBe(TOOLS_SHA);
    expect(text).not.toContain('style:dashed');
    expect(text).not.toContain(DASH_WORDS);
  }, 60_000);

  it('the exported JSON Schema and the syntax guides are byte-identical to the base tag', (ctx) => {
    if (!haveBase()) return ctx.skip();
    expect(git(['diff', '--name-only', BASE_TAG, '--', 'schema']).trim()).toBe('');
    expect(git(['diff', '--name-only', BASE_TAG, '--', 'docs/knowledge/syntax']).trim()).toBe('');
  });

  it('always-loaded docs keep their byte sizes; dependency tables and the lockfile are unchanged', (ctx) => {
    if (!haveBase()) return ctx.skip();
    for (const rel of [
      'CLAUDE.md',
      'docs/rules.md',
      'docs/knowledge/ir-schema.md',
      'docs/knowledge/pitfalls.md',
    ]) {
      const was = Number(git(['cat-file', '-s', `${BASE_TAG}:${rel}`]).trim());
      expect(statSync(join(repo, rel)).size, rel).toBe(was);
    }
    expect(packageFacts(readFileSync(join(repo, 'package.json'), 'utf8'))).toEqual(
      packageFacts(git(['show', `${BASE_TAG}:package.json`])),
    );
    expect(git(['diff', '--name-only', BASE_TAG, '--', 'package-lock.json']).trim()).toBe('');
  });

  it('RowsInfo keys are unchanged: the dressed ledger reports the same keys with the dashes as with the cross lines solid', async () => {
    const ir = await schemaIrOf(s, 'ledger');
    const [a, b] = [
      await renderVia(s, dressed(ir, {})),
      await renderVia(s, dressed(solidAll(ir), {})),
    ];
    expect(Object.keys(a.rows).sort()).toEqual(Object.keys(b.rows).sort());
    expect(Object.keys(a.sc).sort()).toEqual(Object.keys(b.sc).sort());
    expect(Object.keys(a.sc.stats).sort()).toEqual(Object.keys(b.sc.stats).sort());
  }, 120_000);
});
