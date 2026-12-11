/* eslint-disable @typescript-eslint/no-explicit-any */
// Golden of the dressed ER picture (spec: docs/knowledge/spec/schema-to-dressed-er.md test list 11): the ledger fixture
// (two schemas) through analyze_schema, then render_graph with a title, a takeaway, two notes, subtitles, one emphasis
// and `dress: { numbers: true }`. Light theme, ELK (grouped). The golden is created only through
// `npm run snapshots:update -- --reason "..."`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectGolden } from '../helpers/golden.ts';
import {
  CANARY,
  clone,
  dressed,
  endLabelsOf,
  hasCompartments,
  hasRoleFill,
  headerOf,
  legendKeys,
  openServer,
  renderVia,
  roleKeys,
  schemaIrOf,
  textOf,
  type Server,
} from '../helpers/schema-to-dressed-er.ts';

let s: Server;
beforeAll(async () => {
  s = await openServer();
}, 60_000);
afterAll(async () => s?.close());

/** The agent's edit of the saved IR: graph draw plus node subtitles and one emphasis (brief 08 without a script). */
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

describe('schema.ledger.dressed.svg', () => {
  it('the ledger through analyze_schema then render_graph with draw and dress { numbers: true }', async () => {
    const ir = await schemaIrOf(s, 'ledger');
    const r = await renderVia(s, ledgerPicture(ir), { engine: 'elk', theme: 'light' });
    expect(r.rows).toMatchObject({ shown: true, nodes: 11 });
    expect(r.rows.reason).toBeUndefined();
    expect(hasCompartments(r.svg)).toBe(true);
    expect(textOf(headerOf(r.svg, 'ledger.accounts'))).toContain('chart of accounts');
    expect(legendKeys(r.svg)).toContain('emphasis:highlight');
    expect(roleKeys(r.svg)).toEqual(['role:person', 'role:frontend']);
    expect(hasRoleFill(r.svg, 'ledger.accounts', 'person')).toBe(true);
    expect(hasRoleFill(r.svg, 'recon.matches', 'frontend')).toBe(true);
    const fks = ir.edges.filter((e: any) => e.kind === 'fk');
    expect(endLabelsOf(r.svg)).toHaveLength(2 * fks.length);
    expect(r.svg).not.toContain(CANARY);
    expectGolden('schema.ledger.dressed.svg', r.svg);
  }, 240_000);
});
