/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the review of the dashed foreign keys row (findings L2, L3, L4).
import { describe, expect, it } from 'vitest';
import { dressMembers } from '../../src/graph/dress-members.ts';
import { schemaOf } from '../helpers/member-rows.ts';
import {
  clone,
  dashedIndexes,
  dressIn,
  dressed,
  fk,
  graphOf,
  manyTables,
  pair,
  tbl,
} from './support.ts';

const OPTS = { threshold: 40, rowsPerNode: 40 } as const;

describe('L2: the work per table is done once, however long its schema string is', () => {
  /** 200 tables, 600 fks; every table has the long schema `schemaOf(i)`. */
  const graphWith = (schemaOf: (i: number) => string): any => {
    const g = manyTables(200, 1, 600);
    g.nodes.forEach((n: any, i: number) => {
      n.attrs.schema = schemaOf(i);
    });
    return g;
  };
  const time = (g: any): number => {
    const d = dressed(g, {});
    dressIn(d); // warm up
    const t = Date.now();
    dressIn(d);
    return Date.now() - t;
  };

  it('2,000-character schema names differing only by case stay inside 4x plus 1 s of the same graph with 2-character names', () => {
    const long = (i: number): string => {
      const base = 'x'.repeat(1998);
      // pairs that differ only by case (same schema) and pairs that differ in the last letter (cross)
      return (i % 2 === 0 ? base.toUpperCase() : base) + (i % 3 === 0 ? 'ab' : 'aB');
    };
    const short = (i: number): string => (i % 3 === 0 ? 'ab' : 'aB');
    const big = graphWith(long);
    expect(big.nodes[0].attrs.schema).toHaveLength(2000);
    const small = graphWith(short);
    const [tSmall, tBig] = [time(small), time(big)];
    expect(tBig, `2-char ${tSmall} ms, 2,000-char ${tBig} ms`).toBeLessThan(4 * tSmall + 1000);
    // the dashed set follows the lower-cased comparison on the long strings too
    const d = dressIn(dressed(big, {}));
    const lower = big.nodes.map((n: any) => (n.attrs.schema as string).toLowerCase());
    const ids = new Map<string, number>(big.nodes.map((n: any, i: number) => [n.id, i]));
    const want = big.edges.flatMap((e: any, i: number) =>
      lower[ids.get(e.source)!] !== lower[ids.get(e.target)!] ? [i] : [],
    );
    expect(dashedIndexes(d)).toEqual(want);
  }, 120_000);
});

describe('L3: dressMembers called directly with a duplicated node id', () => {
  // GUESS(G8): a graph the schema parser would refuse (two nodes with one id) may be handled by keeping either node or
  // by refusing; only determinism and "no uncaught TypeError" are asserted.
  const dup = (): any => {
    const g = graphOf(
      [tbl('a', 'ledger', { label: 'a' }), tbl('a', 'recon', { label: 'a2' }), tbl('b', 'recon')],
      [fk('b', 'a', '0..*', '1', { label: 'ref' })],
    );
    g.draw = { dress: {} };
    return g;
  };
  const run = (): string => {
    try {
      const out: any = dressMembers(clone(dup()), 'schema', OPTS);
      return `ok ${JSON.stringify(out)}`;
    } catch (e) {
      expect(e, 'a refusal must not be a TypeError').not.toBeInstanceOf(TypeError);
      return `threw ${(e as Error)?.name} ${(e as Error)?.message}`;
    }
  };

  it('gives the same output twice and does not crash with a TypeError', () => {
    const [a, b] = [run(), run()];
    expect(b).toBe(a);
  });

  it('the input graph is not modified', () => {
    const g = dup();
    const before = JSON.stringify(g);
    try {
      dressMembers(g, 'schema', OPTS);
    } catch {
      /* a refusal is allowed (see GUESS(G8)) */
    }
    expect(JSON.stringify(g)).toBe(before);
  });
});

describe('L4: a known limit, pinned so a change is deliberate: an unqualified table has no schema, so its lines are never dashed', () => {
  it('by hand: a table without attrs.schema on one end', () => {
    const g = pair(undefined, 'ledger');
    expect(Object.hasOwn(g.nodes[0].attrs, 'schema')).toBe(false);
    expect(dashedIndexes(dressIn(dressed(g, {})))).toEqual([]);
  });

  it('from SQL: `ledger.x REFERENCES accounts` with `accounts` unqualified is resolved, has no schema attr and is solid', () => {
    const sql = `
CREATE TABLE accounts (id INT PRIMARY KEY);
CREATE SCHEMA ledger;
CREATE TABLE ledger.x (id INT PRIMARY KEY, aid INT NOT NULL REFERENCES accounts (id));
`;
    const g: any = clone(schemaOf(sql).graph);
    g.provenance = { analyzer: 'schema', version: '0.1.0' };
    const x = g.nodes.find((n: any) => n.label.endsWith('x'));
    const accounts = g.nodes.find((n: any) => n.label === 'accounts');
    expect(x?.attrs?.schema).toBe('ledger');
    expect(accounts, 'the unqualified table is a node').toBeDefined();
    expect(Object.hasOwn(accounts.attrs ?? {}, 'schema')).toBe(false);
    const edge = g.edges.find((e: any) => e.kind === 'fk');
    expect(edge?.unresolved).not.toBe(true);
    expect(dashedIndexes(dressIn(dressed(g, {})))).toEqual([]);
  });
});
