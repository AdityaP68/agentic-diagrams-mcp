/* eslint-disable @typescript-eslint/no-explicit-any */
// The three additive analyzer facts (spec: docs/knowledge/spec/member-rows.md section 5, test list 7, 8, 9):
// analyze_types `targetCard` on association edges, analyze_schema `sourceCard` and `targetCard` on fk edges,
// analyze_infra compose `portsTruncated` with whole port items. Analyzers are called in process on small fixtures;
// every expected value is derived by hand from the files written here.
import { afterEach, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { makeRepo, runTypes, type Fixture } from '../helpers/m7b.ts';
import {
  composePorts,
  infraOf,
  nodeById,
  numberedPorts,
  schemaOf,
} from '../helpers/member-rows.ts';

// ---------- analyze_types: targetCard ----------------------------------------------------------------------------

let fx: Fixture | undefined;
afterEach(() => {
  fx?.cleanup();
  fx = undefined;
});
const typesOf = async (files: Record<string, string>) => {
  fx = makeRepo(files, 'rows-');
  return (await runTypes(fx)).graph;
};
/** The association edge from the class whose id contains `holder` to the class `Repo`. */
const assoc = (g: any, holder: string): any =>
  g.edges.find(
    (e: any) =>
      e.kind === 'association' &&
      String(e.source).includes(holder) &&
      String(e.target).includes('Repo'),
  );

describe('analyze_types: targetCard on association edges (test 7)', () => {
  it('TypeScript: arrays, generic collections and maps are 0..*, unions with null or undefined are 0..1, a plain type has none', async () => {
    const g = await typesOf({
      'a.ts': [
        'export class Repo {}',
        'export class HoldArray { items: Repo[]; }',
        'export class HoldList { items: List<Repo>; }',
        'export class HoldReadonly { items: ReadonlyArray<Repo>; }',
        'export class HoldMap { items: Map<string, Repo>; }',
        'export class HoldSet { items: Set<Repo>; }',
        'export class HoldNull { one: Repo | null; }',
        'export class HoldUndef { one: Repo | undefined; }',
        'export class HoldPlain { one: Repo; }',
        '',
      ].join('\n'),
    });
    for (const h of ['HoldArray', 'HoldList', 'HoldReadonly', 'HoldMap', 'HoldSet'])
      expect(assoc(g, h)?.attrs?.targetCard, h).toBe('0..*');
    for (const h of ['HoldNull', 'HoldUndef'])
      expect(assoc(g, h)?.attrs?.targetCard, h).toBe('0..1');
    const plain = assoc(g, 'HoldPlain');
    expect(plain, 'the plain association exists').toBeTruthy();
    expect(Object.hasOwn(plain.attrs ?? {}, 'targetCard')).toBe(false);
  });
  it('Python: list[Repo] is 0..*, Optional[Repo] is 0..1, a plain annotation has none', async () => {
    const g = await typesOf({
      'p.py': [
        'from typing import Optional, List',
        'class Repo:',
        '    pass',
        'class HoldList:',
        '    items: list[Repo]',
        'class HoldTyping:',
        '    items: List[Repo]',
        'class HoldOpt:',
        '    one: Optional[Repo]',
        'class HoldPlain:',
        '    one: Repo',
        '',
      ].join('\n'),
    });
    expect(assoc(g, 'HoldList')?.attrs?.targetCard).toBe('0..*');
    expect(assoc(g, 'HoldTyping')?.attrs?.targetCard).toBe('0..*');
    expect(assoc(g, 'HoldOpt')?.attrs?.targetCard).toBe('0..1');
    expect(Object.hasOwn(assoc(g, 'HoldPlain')?.attrs ?? {}, 'targetCard')).toBe(false);
  });
  it('Java: collection and Optional fields', async () => {
    const g = await typesOf({
      'J.java': [
        'import java.util.List; import java.util.Optional;',
        'class Repo {}',
        'class HoldList { List<Repo> items; }',
        'class HoldOpt { Optional<Repo> one; }',
        'class HoldPlain { Repo one; }',
        '',
      ].join('\n'),
    });
    expect(assoc(g, 'HoldList')?.attrs?.targetCard).toBe('0..*');
    expect(assoc(g, 'HoldOpt')?.attrs?.targetCard).toBe('0..1');
    expect(Object.hasOwn(assoc(g, 'HoldPlain')?.attrs ?? {}, 'targetCard')).toBe(false);
  });
  it('two fields of different classes folded into one edge give no attr; two of the same class keep it', async () => {
    const g = await typesOf({
      'a.ts': [
        'export class Repo {}',
        'export class Mixed { many: Repo[]; maybe: Repo | null; }',
        'export class Same { a: Repo[]; b: Set<Repo>; }',
        'export class OneAndPlain { many: Repo[]; one: Repo; }',
        '',
      ].join('\n'),
    });
    expect(Object.hasOwn(assoc(g, 'Mixed')?.attrs ?? {}, 'targetCard')).toBe(false);
    expect(assoc(g, 'Same')?.attrs?.targetCard).toBe('0..*');
    expect(Object.hasOwn(assoc(g, 'OneAndPlain')?.attrs ?? {}, 'targetCard')).toBe(false);
  });
  it('never on extends, implements or uses edges, never a sourceCard, and the IR stays valid', async () => {
    const g = await typesOf({
      'a.ts': [
        'export interface Port {}',
        'export class Base {}',
        'export class Repo extends Base implements Port { helper(x: Base[]): Base | null { return null; } }',
        'export class Holder { items: Repo[]; }',
        '',
      ].join('\n'),
    });
    expect(GraphSchema.safeParse(g).success).toBe(true);
    for (const e of g.edges) {
      if (e.kind !== 'association')
        expect(Object.hasOwn(e.attrs ?? {}, 'targetCard'), `${e.kind}`).toBe(false);
      expect(Object.hasOwn(e.attrs ?? {}, 'sourceCard'), `${e.kind}`).toBe(false);
    }
    expect(g.edges.some((e) => e.kind === 'extends')).toBe(true);
  });
  it('the card is one of the three fixed values whenever present', async () => {
    const g = await typesOf({
      'a.ts':
        'export class Repo {}\nexport class H1 { a: Repo[]; }\nexport class H2 { b: Repo | null; }\n',
    });
    for (const e of g.edges)
      if (Object.hasOwn(e.attrs ?? {}, 'targetCard'))
        expect(['1', '0..1', '0..*']).toContain((e.attrs as any).targetCard);
  });
});

// ---------- analyze_schema: sourceCard and targetCard ----------------------------------------------------------------

const fk = (g: any, child: string, parent: string, i = 0): any =>
  g.edges.filter(
    (e: any) =>
      e.kind === 'fk' &&
      new RegExp(`[:.]${child}$`).test(e.source) &&
      new RegExp(`[:.]${parent}$`).test(e.target),
  )[i];
const cards = (e: any) => [e?.attrs?.sourceCard, e?.attrs?.targetCard];

describe('analyze_schema: sourceCard and targetCard on fk edges (test 8)', () => {
  const PARENT = 'CREATE TABLE parent (id INT PRIMARY KEY, code TEXT);\n';
  it('NOT NULL gives targetCard "1", nullable "0..1"; a plain child column gives sourceCard "0..*"', () => {
    const g = schemaOf(
      `${PARENT}CREATE TABLE a (id INT PRIMARY KEY, pid INT NOT NULL REFERENCES parent (id));\nCREATE TABLE b (id INT PRIMARY KEY, pid INT REFERENCES parent (id));\n`,
    ).graph;
    expect(cards(fk(g, 'a', 'parent'))).toEqual(['0..*', '1']);
    expect(cards(fk(g, 'b', 'parent'))).toEqual(['0..*', '0..1']);
  });
  it('a primary key column counts as NOT NULL, and an FK equal to the primary key is sourceCard "0..1"', () => {
    const g = schemaOf(
      `${PARENT}CREATE TABLE c (pid INT PRIMARY KEY REFERENCES parent (id));\n`,
    ).graph;
    expect(cards(fk(g, 'c', 'parent'))).toEqual(['0..1', '1']);
  });
  it('an FK that is only part of a composite primary key stays "0..*"', () => {
    const g = schemaOf(
      `${PARENT}CREATE TABLE d (pid INT NOT NULL REFERENCES parent (id), n INT NOT NULL, PRIMARY KEY (pid, n));\n`,
    ).graph;
    expect(cards(fk(g, 'd', 'parent'))).toEqual(['0..*', '1']);
  });
  it('an FK equal to a unique constraint, an inline UNIQUE, or a unique index is sourceCard "0..1" (case-insensitive sets)', () => {
    const g = schemaOf(
      [
        PARENT,
        'CREATE TABLE u1 (id INT PRIMARY KEY, pid INT UNIQUE REFERENCES parent (id));',
        'CREATE TABLE u2 (id INT PRIMARY KEY, pid INT, CONSTRAINT uq UNIQUE (pid), FOREIGN KEY (pid) REFERENCES parent (id));',
        'CREATE TABLE u3 (id INT PRIMARY KEY, pid INT REFERENCES parent (id));',
        'CREATE UNIQUE INDEX u3_pid ON u3 (PID);',
        'CREATE TABLE u4 (id INT PRIMARY KEY, pid INT REFERENCES parent (id));',
        'CREATE INDEX u4_pid ON u4 (pid);',
        '',
      ].join('\n'),
    ).graph;
    expect(fk(g, 'u1', 'parent').attrs.sourceCard).toBe('0..1');
    expect(fk(g, 'u2', 'parent').attrs.sourceCard).toBe('0..1');
    expect(fk(g, 'u3', 'parent').attrs.sourceCard).toBe('0..1');
    expect(fk(g, 'u4', 'parent').attrs.sourceCard, 'a plain index is not unique').toBe('0..*');
  });
  it('a composite FK: every column must be NOT NULL for "1"; a unique pair gives "0..1"', () => {
    const g = schemaOf(
      [
        'CREATE TABLE p2 (a INT, b INT, PRIMARY KEY (a, b));',
        'CREATE TABLE k1 (x INT NOT NULL, y INT NOT NULL, FOREIGN KEY (x, y) REFERENCES p2 (a, b));',
        'CREATE TABLE k2 (x INT NOT NULL, y INT, FOREIGN KEY (x, y) REFERENCES p2 (a, b));',
        'CREATE TABLE k3 (x INT NOT NULL, y INT NOT NULL, UNIQUE (y, x), FOREIGN KEY (x, y) REFERENCES p2 (a, b));',
        '',
      ].join('\n'),
    ).graph;
    expect(cards(fk(g, 'k1', 'p2'))).toEqual(['0..*', '1']);
    expect(cards(fk(g, 'k2', 'p2'))).toEqual(['0..*', '0..1']);
    expect(cards(fk(g, 'k3', 'p2'))).toEqual(['0..1', '1']);
  });
  it('FK columns are resolved case-insensitively in the child, also for ALTER TABLE', () => {
    const g = schemaOf(
      `${PARENT}CREATE TABLE ci (Id INT PRIMARY KEY, Pid INT NOT NULL, FOREIGN KEY (PID) REFERENCES parent (id));\nCREATE TABLE al (id INT PRIMARY KEY, pid INT NOT NULL);\nALTER TABLE al ADD CONSTRAINT f FOREIGN KEY (PId) REFERENCES parent (id);\n`,
    ).graph;
    expect(cards(fk(g, 'ci', 'parent'))).toEqual(['0..*', '1']);
    expect(cards(fk(g, 'al', 'parent'))).toEqual(['0..*', '1']);
  });
  it('an FK naming a column the child does not have gets neither attr', () => {
    const g = schemaOf(
      `${PARENT}CREATE TABLE m (id INT PRIMARY KEY, FOREIGN KEY (nope) REFERENCES parent (id));\n`,
    ).graph;
    const e = fk(g, 'm', 'parent');
    expect(e, 'the edge is still drawn').toBeTruthy();
    expect(Object.hasOwn(e.attrs ?? {}, 'sourceCard')).toBe(false);
    expect(Object.hasOwn(e.attrs ?? {}, 'targetCard')).toBe(false);
  });
  it('an unresolved target keeps both attrs (they are facts of the child)', () => {
    const g = schemaOf(
      'CREATE TABLE lost (id INT PRIMARY KEY, gid INT NOT NULL REFERENCES ghost (id));\n',
    ).graph;
    const e: any = g.edges.find((x: any) => x.kind === 'fk');
    expect(e.unresolved).toBe(true);
    expect(cards(e)).toEqual(['0..*', '1']);
  });
  it('inherits and partition-of edges and the dependency view carry no cards', () => {
    const inh = schemaOf(
      `${PARENT}CREATE TABLE kid (extra INT) INHERITS (parent);\nCREATE TABLE f (id INT PRIMARY KEY, pid INT NOT NULL REFERENCES parent (id));\n`,
    ).graph;
    for (const e of inh.edges.filter((x: any) => x.kind !== 'fk')) {
      expect(Object.hasOwn(e.attrs ?? {}, 'sourceCard'), String(e.kind)).toBe(false);
      expect(Object.hasOwn(e.attrs ?? {}, 'targetCard'), String(e.kind)).toBe(false);
    }
    expect(inh.edges.some((x: any) => x.kind === 'inherits')).toBe(true);
    const dep = schemaOf(
      `${PARENT}CREATE TABLE f (id INT PRIMARY KEY, pid INT NOT NULL REFERENCES parent (id));\n`,
      { view: 'dependency' },
    ).graph;
    expect(dep.edges.length).toBeGreaterThan(0);
    for (const e of dep.edges) {
      expect(Object.hasOwn(e.attrs ?? {}, 'sourceCard')).toBe(false);
      expect(Object.hasOwn(e.attrs ?? {}, 'targetCard')).toBe(false);
    }
  });
  it('the values are exactly "1", "0..1", "0..*" and the IR stays valid', () => {
    const g = schemaOf(
      `${PARENT}CREATE TABLE a (id INT PRIMARY KEY, pid INT REFERENCES parent (id));\n`,
    ).graph;
    expect(GraphSchema.safeParse(g).success).toBe(true);
    for (const e of g.edges.filter((x: any) => x.kind === 'fk')) {
      expect(['0..1', '0..*']).toContain((e.attrs as any).sourceCard);
      expect(['1', '0..1']).toContain((e.attrs as any).targetCard);
    }
  });
});

// ---------- analyze_infra compose: the port cut is reported ------------------------------------------------------------------

const WEB = 'compose:docker-compose.yml:service:web';
const portsOf = (r: ReturnType<typeof infraOf>, id = WEB): string[] => {
  const n = nodeById(r.graph, id);
  return n && typeof n.attrs?.ports === 'string' ? (n.attrs.ports as string).split(',') : [];
};

describe('analyze_infra compose: the port cut is reported (test 9)', () => {
  it('25 ports: 20 whole items in file order, portsTruncated 5, and `truncated` has ports', () => {
    const all = numberedPorts(25);
    const r = infraOf(composePorts(all));
    expect(portsOf(r)).toEqual(all.slice(0, 20));
    expect(nodeById(r.graph, WEB).attrs.portsTruncated).toBe(5);
    expect(r.truncated).toContain('ports');
  });
  it('a long list stops before 500 characters on a whole item', () => {
    const long = Array.from(
      { length: 30 },
      (_, i) => `127.0.0.1:${12300 + i}-${12399 - i}:${12300 + i}-${12399 - i}/tcp`,
    );
    const r = infraOf(composePorts(long));
    const kept = portsOf(r);
    const joined = kept.join(',');
    expect(joined.length).toBeLessThanOrEqual(500);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept).toEqual(long.slice(0, kept.length)); // every item whole and in order
    // the next item would not have fitted: adding it passes 500 characters or the 20 item cap
    const next = long[kept.length]!;
    expect(kept.length === 20 || `${joined},${next}`.length > 500).toBe(true);
    expect(nodeById(r.graph, WEB).attrs.portsTruncated).toBe(long.length - kept.length);
    expect(r.truncated).toContain('ports');
  });
  it('exactly 20 short ports: nothing left out, no attr, no truncated entry (bytes of such graphs are unchanged)', () => {
    const r = infraOf(composePorts(numberedPorts(20)));
    expect(portsOf(r)).toHaveLength(20);
    expect(Object.hasOwn(nodeById(r.graph, WEB).attrs, 'portsTruncated')).toBe(false);
    expect(r.truncated).not.toContain('ports');
  });
  it('a short list keeps its ports as written and has no portsTruncated', () => {
    const r = infraOf(composePorts(['8080:80', '443']));
    expect(portsOf(r)).toEqual(['8080:80', '443']);
    expect(Object.hasOwn(nodeById(r.graph, WEB).attrs, 'portsTruncated')).toBe(false);
  });
  it('the IR stays valid with the new attr', () => {
    expect(GraphSchema.safeParse(infraOf(composePorts(numberedPorts(25))).graph).success).toBe(
      true,
    );
  });
});
