// Rule under test (docs/reviews/analyzer-truth.md, analyzer truth review): anything an analyzer read but
// could not turn into a node, column or edge becomes an `unresolved` item (node or edge with unresolved: true
// and a fixed `reason` code) plus a line in the summary or the warnings; never silent; never source text.
// Black-box over real stdio. Expectations come from the fixture text below, not from tool output.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeRepo, type Fixture } from '../helpers/m4-fixtures.ts';
import {
  callTool,
  closeAll,
  closeServer,
  expectOk,
  startServer,
  type J,
} from '../helpers/m7a-gt-a.ts';

const CANARY = 'ZZCANARY';
/** Reason codes are fixed lowercase words joined by hyphens: no source text can fit this shape by accident. */
const FIXED_CODE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
/** C0, DEL, line separators, zero-width and bidi characters (built from code points; see docs/rules.md). */
const hasHostileChar = (s: string): boolean =>
  [...s].some((ch) => {
    const c = ch.codePointAt(0)!;
    return (
      c <= 0x1f ||
      c === 0x7f ||
      c === 0x2028 ||
      c === 0x2029 ||
      (c >= 0x200b && c <= 0x200f) ||
      (c >= 0x202a && c <= 0x202e) ||
      (c >= 0x2066 && c <= 0x2069) ||
      c === 0xfeff
    );
  });

afterAll(closeAll);

/** The saved IR, wherever this tool puts it. */
function irOf(sc: J): J {
  const p: string = sc.graphFile?.path ?? sc.ir?.path;
  expect(p, 'result names the saved IR').toBeTruthy();
  return JSON.parse(readFileSync(p, 'utf8'));
}
/** `unresolved.byReason` for either result shape (analyze_schema/infra top level, types/calls under summary). */
const byReasonOf = (sc: J): Record<string, number> =>
  (sc.summary?.unresolved ?? sc.unresolved)?.byReason ?? {};
const unresolvedItems = (ir: J): J[] => [
  ...ir.nodes.filter((n: J) => n.unresolved === true),
  ...ir.edges.filter((e: J) => e.unresolved === true),
];
const warningsOf = (sc: J): string[] => (Array.isArray(sc.warnings) ? sc.warnings : []);
/** Every reason and warning string the call produced (IR items, byReason keys, warnings). */
function reasonText(sc: J, ir: J): string[] {
  return [
    ...unresolvedItems(ir).map((i) => String(i.reason)),
    ...Object.keys(byReasonOf(sc)),
    ...warningsOf(sc),
  ];
}

async function serve(fx: Fixture): Promise<Client> {
  return startServer({ outDir: fx.outDir, roots: [fx.base] });
}

// ---- schema: a column that cannot be parsed ------------------------------------------------------
describe('analyze_schema: a column that could not be parsed is unresolved, not dropped', () => {
  let fx: Fixture;
  let c: Client;
  beforeAll(async () => {
    fx = makeRepo({
      // "123 456" is not a column (a name cannot be a number) and not a constraint: genuinely malformed
      'plain/schema.sql': 'CREATE TABLE t (id int, 123 456);\n',
      'hostile/schema.sql': `CREATE TABLE "${CANARY}_tbl" (id int, 123 456 DEFAULT '${CANARY}_d' CHECK (x <> '${CANARY}_k'));\n-- ${CANARY}_c\n`,
      'clean/schema.sql': 'CREATE TABLE t (id int, body text);\n',
    });
    c = await serve(fx);
  }, 60_000);
  afterAll(() => closeServer(c));

  it('keeps the table and its other column, and adds an unresolved item with reason column-not-parsed', async () => {
    const sc = expectOk(await callTool(c, 'analyze_schema', { path: join(fx.root, 'plain') }));
    const ir = irOf(sc);
    const table = ir.nodes.find((n: J) => n.id === 'table:t');
    expect(table, 'table node').toBeDefined();
    expect(table.attrs['col.id']).toBeDefined();
    const items = unresolvedItems(ir).filter((i) => i.reason === 'column-not-parsed');
    expect(items.length, 'unresolved item for the lost column').toBeGreaterThanOrEqual(1);
    // the item belongs to the table: it is the table itself or is attached to it
    const tied = items.some(
      (i) =>
        i.id === 'table:t' ||
        i.source === 'table:t' ||
        i.target === 'table:t' ||
        JSON.stringify(i).includes('table:t'),
    );
    expect(tied, JSON.stringify(items)).toBe(true);
  });

  it('counts it in unresolved.byReason (never silent)', async () => {
    const sc = expectOk(await callTool(c, 'analyze_schema', { path: join(fx.root, 'plain') }));
    expect(byReasonOf(sc)['column-not-parsed']).toBeGreaterThanOrEqual(1);
    expect(sc.unresolved.nodes + sc.unresolved.edges).toBeGreaterThanOrEqual(1);
    // the existing parse error line stays
    expect(sc.parseErrors.count).toBeGreaterThanOrEqual(1);
  });

  it('guard: a fully parsed table has no column-not-parsed item', async () => {
    const sc = expectOk(await callTool(c, 'analyze_schema', { path: join(fx.root, 'clean') }));
    expect(byReasonOf(sc)['column-not-parsed']).toBeUndefined();
    expect(unresolvedItems(irOf(sc))).toEqual([]);
  });

  it('hostile: defaults, checks, comments and the table name never reach reasons or warnings', async () => {
    const sc = expectOk(await callTool(c, 'analyze_schema', { path: join(fx.root, 'hostile') }));
    const ir = irOf(sc);
    expect(byReasonOf(sc)['column-not-parsed']).toBeGreaterThanOrEqual(1);
    for (const s of reasonText(sc, ir)) {
      expect(s).not.toContain(CANARY);
      expect(hasHostileChar(s)).toBe(false);
    }
    for (const i of unresolvedItems(ir)) expect(String(i.reason)).toMatch(FIXED_CODE);
    // the parse-error lines carry codes and lines only
    expect(JSON.stringify(sc.parseErrors)).not.toContain(CANARY + '_d');
    expect(JSON.stringify(sc.parseErrors)).not.toContain(CANARY + '_k');
    expect(JSON.stringify(sc.parseErrors)).not.toContain(CANARY + '_c');
  });
});

// ---- infra Helm: templated names -----------------------------------------------------------------
describe('analyze_infra (Helm): templated names are unresolved with reason templated-name', () => {
  let fx: Fixture;
  let c: Client;
  beforeAll(async () => {
    fx = makeRepo({
      'chart/Chart.yaml': 'apiVersion: v2\nname: c\nversion: 0.1.0\n',
      'chart/templates/dep.yaml':
        'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: {{ .Values.x }}\nspec:\n  replicas: 1\n',
      'chart/templates/svc.yaml':
        'apiVersion: v1\nkind: Service\nmetadata:\n  name: {{ .Values.y }}\nspec:\n  ports: []\n',
      'chart/templates/ok.yaml':
        'apiVersion: v1\nkind: Service\nmetadata:\n  name: plain-svc\nspec:\n  ports: []\n',
      'hostile/Chart.yaml': `apiVersion: v2\nname: "${CANARY}_chart"\nversion: 0.1.0\n`,
      'hostile/templates/dep.yaml': `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: {{ .Values.${CANARY}_x | default "${CANARY}_d" }}-{{ .Release.Name }}\nspec:\n  replicas: 1\n`,
    });
    c = await serve(fx);
  }, 60_000);
  afterAll(() => closeServer(c));

  it('one unresolved node per templated name; the plain name stays resolved', async () => {
    const sc = expectOk(await callTool(c, 'analyze_infra', { path: join(fx.root, 'chart') }));
    const ir = irOf(sc);
    const templated = ir.nodes.filter(
      (n: J) => n.unresolved === true && n.reason === 'templated-name',
    );
    expect(templated.length).toBe(2);
    expect(templated.map((n: J) => n.attrs.k8sKind).sort()).toEqual(['Deployment', 'Service']);
    const plain = ir.nodes.find((n: J) => n.label === 'plain-svc');
    expect(plain, 'plain-svc node').toBeDefined();
    expect(plain.unresolved).not.toBe(true);
    expect(plain.reason).toBeUndefined();
    expect(byReasonOf(sc)['templated-name']).toBe(2);
    expect(sc.unresolved.nodes).toBeGreaterThanOrEqual(2);
  });

  it('hostile: a templated name carrying a canary and a pipeline never reaches reasons or warnings', async () => {
    const sc = expectOk(await callTool(c, 'analyze_infra', { path: join(fx.root, 'hostile') }));
    const ir = irOf(sc);
    expect(byReasonOf(sc)['templated-name']).toBe(1);
    for (const s of reasonText(sc, ir)) {
      expect(s).not.toContain(CANARY);
      expect(hasHostileChar(s)).toBe(false);
    }
    for (const i of unresolvedItems(ir)) expect(String(i.reason)).toMatch(FIXED_CODE);
    expect(JSON.stringify(ir)).not.toContain(CANARY + '_d');
  });
});

// ---- infra CI: an empty-but-recognised workflows root ----------------------------------------------
describe('analyze_infra (CI): a CI folder or file that produced 0 jobs warns', () => {
  const WF =
    'name: ci\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n  test:\n    runs-on: ubuntu-latest\n    needs: build\n    steps:\n      - run: echo hi\n';
  let fx: Fixture;
  let c: Client;
  beforeAll(async () => {
    fx = makeRepo({
      'repo/.github/workflows/ci.yml': WF,
      'asroot/.github/workflows/ci.yml': WF,
      'nojobs/.github/workflows/empty.yml': 'name: empty\non: push\n',
    });
    c = await serve(fx);
  }, 60_000);
  afterAll(() => closeServer(c));

  const mentionsWorkflows = (sc: J) => warningsOf(sc).filter((w) => /workflows/i.test(w));

  it('path = the .github/workflows folder itself: 0 jobs and a warning with fixed text', async () => {
    const root = join(fx.root, 'asroot', '.github', 'workflows');
    const sc = expectOk(await callTool(c, 'analyze_infra', { path: root }));
    expect(sc.ciJobs).toBe(0);
    const w = mentionsWorkflows(sc);
    expect(w.length, JSON.stringify(sc.warnings)).toBeGreaterThanOrEqual(1);
    // fixed text: no absolute path and no file content
    for (const s of warningsOf(sc)) {
      expect(s).not.toContain(fx.base);
      expect(s).not.toContain('echo hi');
      expect(hasHostileChar(s)).toBe(false);
    }
  });

  it('guard: root = repo root with .github/workflows/ci.yml gives 2 jobs and no such warning', async () => {
    const sc = expectOk(await callTool(c, 'analyze_infra', { path: join(fx.root, 'repo') }));
    expect(sc.ciJobs).toBe(2);
    expect(mentionsWorkflows(sc)).toEqual([]);
  });

  it('a recognised workflow file without jobs warns instead of passing silently', async () => {
    const sc = expectOk(await callTool(c, 'analyze_infra', { path: join(fx.root, 'nojobs') }));
    expect(sc.ciJobs).toBe(0);
    expect(warningsOf(sc).length, JSON.stringify(sc)).toBeGreaterThanOrEqual(1);
  });
});

// ---- TypeScript grammar error: every TS analyzer reports it ----------------------------------------
describe('grammar errors in TypeScript are reported by imports, types and calls alike', () => {
  const SRC =
    'export interface A { abstract?: boolean; name: string }\nexport function f() { return 1; }\n';
  let fx: Fixture;
  let c: Client;
  beforeAll(async () => {
    fx = makeRepo({ 'bad/a.ts': SRC, 'good/a.ts': 'export interface A { name: string }\n' });
    c = await serve(fx);
  }, 60_000);
  afterAll(() => closeServer(c));

  it('analyze_imports (unchanged): summary.parseErrors names the file by relative path', async () => {
    const sc = expectOk(await callTool(c, 'analyze_imports', { path: join(fx.root, 'bad') }));
    expect(sc.summary.parseErrors.count).toBeGreaterThanOrEqual(1);
    expect(sc.summary.parseErrors.files).toContain('a.ts');
    expect(sc.summary.parseErrors.byStatus['syntax-error']).toBeGreaterThanOrEqual(1);
  });

  it.each(['analyze_types', 'analyze_calls'])(
    '%s: summary.parseErrors has the same shape as analyze_imports, and a warning',
    async (tool) => {
      const sc = expectOk(await callTool(c, tool, { path: join(fx.root, 'bad') }));
      const pe = sc.summary.parseErrors;
      expect(pe, 'summary.parseErrors (same field as analyze_imports)').toBeDefined();
      expect(pe.count).toBeGreaterThanOrEqual(1);
      expect(pe.files).toContain('a.ts');
      expect(pe.byStatus?.['syntax-error']).toBeGreaterThanOrEqual(1);
      expect(warningsOf(sc).length, JSON.stringify(sc.warnings)).toBeGreaterThanOrEqual(1);
      for (const s of warningsOf(sc)) {
        expect(s).not.toContain(fx.base);
        expect(s).not.toContain('abstract?');
      }
      // today's counter stays
      expect(sc.files.syntaxErrors).toBeGreaterThanOrEqual(1);
    },
  );

  it.each(['analyze_types', 'analyze_calls'])(
    '%s guard: clean source has no parseErrors entries and no warnings about parsing',
    async (tool) => {
      const sc = expectOk(await callTool(c, tool, { path: join(fx.root, 'good') }));
      expect(sc.files.syntaxErrors).toBe(0);
      expect(sc.summary.parseErrors?.count ?? 0).toBe(0);
      expect(warningsOf(sc)).toEqual([]);
    },
  );
});

// ---- types: builtin and library bases are external, not "not found" ----------------------------------
describe('analyze_types: builtin and library bases are external-package, unknown names stay not-found', () => {
  let fx: Fixture;
  let c: Client;
  let sc: J;
  let ir: J;
  beforeAll(async () => {
    fx = makeRepo({
      'java/S.java':
        'class S implements Comparable<S>, Serializable {}\nclass E extends Exception {}\nclass R implements Runnable { public void run() {} }\nclass Z extends Zork {}\n',
      'py/p.py': 'class D(dict): pass\nclass E2(Exception): pass\nclass Q(Zork): pass\n',
      'ts/x.ts':
        "class A { a = 1 }\nclass X extends Error {}\ntype P = Pick<A,'a'>\ntype O = Omit<A,'a'>\nclass W extends Zork {}\n",
    });
    c = await serve(fx);
    sc = expectOk(await callTool(c, 'analyze_types', { path: fx.root }));
    ir = irOf(sc);
  }, 60_000);
  afterAll(() => closeServer(c));

  const dirOf: Record<string, string> = { 'S.java': 'java/', 'p.py': 'py/', 'x.ts': 'ts/' };
  const labelOf = (id: string) => ir.nodes.find((n: J) => n.id === id)?.label as string;
  /** Edges (unresolved) leaving the type declared in `file` with name `from`, as "baseLabel -> reason". */
  const baseReason = (file: string, from: string, base: string): string[] =>
    ir.edges
      .filter(
        (e: J) => e.source === `type:${dirOf[file]}${file}#${from}` && labelOf(e.target) === base,
      )
      .map((e: J) => String(e.reason));

  it.each([
    ['S.java', 'S', 'Comparable'],
    ['S.java', 'S', 'Serializable'],
    ['S.java', 'E', 'Exception'],
    ['S.java', 'R', 'Runnable'],
    ['p.py', 'D', 'dict'],
    ['p.py', 'E2', 'Exception'],
    ['x.ts', 'X', 'Error'],
  ])('%s: %s -> %s has reason external-package', (file, from, base) => {
    expect(baseReason(file, from, base)).toEqual(['external-package']);
  });

  it('the target nodes of those edges agree with the edge reason', () => {
    for (const base of ['Comparable', 'Serializable', 'Exception', 'dict', 'Error', 'Runnable']) {
      const nodes = ir.nodes.filter((n: J) => n.label === base);
      expect(nodes.length, base).toBeGreaterThanOrEqual(1);
      for (const n of nodes) expect(n.reason, `${n.id}`).toBe('external-package');
    }
  });

  it('a library utility type used in a type alias is never "not-found" (Pick, Omit)', () => {
    for (const n of ir.nodes.filter((n: J) => n.label === 'Pick' || n.label === 'Omit'))
      expect(n.reason).not.toBe('not-found');
  });

  it('guard: a genuinely unknown base (Zork) stays not-found', () => {
    expect(baseReason('S.java', 'Z', 'Zork')).toEqual(['not-found']);
    expect(baseReason('p.py', 'Q', 'Zork')).toEqual(['not-found']);
    expect(baseReason('x.ts', 'W', 'Zork')).toEqual(['not-found']);
  });

  it('only the unknown name is not-found (no builtin is reported as missing)', () => {
    const notFound = ir.nodes.filter((n: J) => n.reason === 'not-found').map((n: J) => n.label);
    expect([...new Set(notFound)]).toEqual(['Zork']);
    expect(byReasonOf(sc)['external-package']).toBeGreaterThanOrEqual(6);
  });
});

// ---- summaries: one missing service counts once ----------------------------------------------------
describe('analyze_infra: unresolved.byReason counts one missing item once', () => {
  let fx: Fixture;
  let c: Client;
  beforeAll(async () => {
    fx = makeRepo({
      'one/docker-compose.yml': 'services:\n  web:\n    image: nginx\n    depends_on: [ghost]\n',
      'two/docker-compose.yml':
        'services:\n  web:\n    image: nginx\n    depends_on: [ghost, phantom]\n  api:\n    image: nginx\n    depends_on: [ghost]\n',
    });
    c = await serve(fx);
  }, 60_000);
  afterAll(() => closeServer(c));

  /** Items that count: every unresolved node, plus unresolved edges whose target is not an unresolved node with the same reason. */
  function expectedCount(ir: J): number {
    const byId = new Map<string, J>(ir.nodes.map((n: J) => [n.id, n]));
    let n = ir.nodes.filter((x: J) => x.unresolved === true).length;
    for (const e of ir.edges.filter((x: J) => x.unresolved === true)) {
      const t = byId.get(e.target);
      if (!(t?.unresolved === true && t.reason === e.reason)) n++;
    }
    return n;
  }

  it('web depends_on an undefined service: undefined-service is 1, not 2', async () => {
    const sc = expectOk(await callTool(c, 'analyze_infra', { path: join(fx.root, 'one') }));
    expect(byReasonOf(sc)['undefined-service']).toBe(1);
    expect(Object.values(byReasonOf(sc)).reduce((a, b) => a + b, 0)).toBe(1);
  });

  it('the byReason total equals the de-duplicated item count of the saved IR', async () => {
    const sc = expectOk(await callTool(c, 'analyze_infra', { path: join(fx.root, 'two') }));
    const ir = irOf(sc);
    const total = Object.values(byReasonOf(sc)).reduce((a, b) => a + b, 0);
    expect(total).toBe(expectedCount(ir));
    // ghost (referenced twice) and phantom: two missing services, so two items
    expect(byReasonOf(sc)['undefined-service']).toBe(2);
  });
});
