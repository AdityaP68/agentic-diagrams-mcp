// analyze_schema core: DDL files in, ER-style or schema-dependency Graph IR out. See
// docs/knowledge/spec/analyze_schema.md. Pure and worker-safe.
import { finishResult, IrBuilder, Report } from '../m7a/ir.ts';
import type { AnalysisResult, AnalyzeContext, InputFile } from '../m7a/ir.ts';
import { clean, cmp, mkId } from '../m7a/text.ts';
import { parseSql, type ColumnDef, type FkDef, type Ref, type TableDef } from './parse.ts';

const MAX_COLUMN_ATTRS = 500;
const norm = (s: string): string => s.toLowerCase();
const keyOf = (schema: string, name: string): string =>
  schema === '' ? norm(name) : `${norm(schema)}.${norm(name)}`;
const display = (schema: string, name: string): string => (schema === '' ? name : `${schema}.${name}`);

interface Link {
  child: TableDef;
  /** Defined target table, or undefined when unresolved. */
  target?: TableDef;
  /** Unresolved placeholder spelling. */
  raw?: string;
  reason?: string;
  kind: 'fk' | 'inherits' | 'partition-of';
  fk?: FkDef;
  n: number;
}

export function analyzeSchema(
  files: InputFile[],
  options: Record<string, unknown>,
  ctx: AnalyzeContext,
): AnalysisResult {
  const view = options.view === 'dependency' ? 'dependency' : 'er';
  const report = new Report();
  const b = new IrBuilder(ctx.limits, 'schema');
  const truncated = new Set<string>();

  const tables = new Map<string, TableDef>();
  const order: TableDef[] = [];
  const alters: ReturnType<typeof parseSql>['alters'] = [];
  const indexes: ReturnType<typeof parseSql>['indexes'] = [];
  let statements = 0;
  for (const f of files) {
    if (Date.now() > ctx.endMs) {
      truncated.add('timeout');
      break;
    }
    const parsed = parseSql(f.text, f.path, report);
    statements += parsed.statements;
    for (const t of parsed.tables) {
      const k = keyOf(t.schema, t.name);
      if (tables.has(k)) {
        report.unsupported('duplicate CREATE TABLE');
        continue;
      }
      tables.set(k, t);
      order.push(t);
    }
    alters.push(...parsed.alters);
    indexes.push(...parsed.indexes);
  }

  const byBare = new Map<string, TableDef[]>();
  for (const t of order) {
    const k = norm(t.name);
    const l = byBare.get(k);
    if (l) l.push(t);
    else byBare.set(k, [t]);
  }

  /** Resolve a table reference; `from` is the referencing table's schema (preferred for unqualified names). */
  const resolve = (ref: Ref, fromSchema: string): { t?: TableDef; reason?: string } => {
    const cands = byBare.get(norm(ref.name)) ?? [];
    if (cands.length === 0) return { reason: 'undefined-table' };
    if (ref.schema !== '') {
      const s = norm(ref.schema);
      const m = cands.find((t) => norm(t.schema) === s);
      if (m) return { t: m };
      const d = cands.find((t) => t.schema === '');
      return d ? { t: d } : { reason: 'undefined-table' };
    }
    const same = cands.find((t) => norm(t.schema) === norm(fromSchema));
    if (same) return { t: same };
    const d = cands.find((t) => t.schema === '');
    if (d) return { t: d };
    return cands.length === 1 ? { t: cands[0]! } : { reason: 'ambiguous-table' };
  };

  // phase 2: ALTER TABLE additions and CREATE INDEX statements
  const addUnique = (t: TableDef, cols: string[]) => t.uniques.push(cols);
  const altered = new Map<TableDef, Set<string>>();
  const alterNames = (t: TableDef): Set<string> => {
    let s = altered.get(t);
    if (!s) altered.set(t, (s = new Set(t.cols.map((c) => norm(c.name)))));
    return s;
  };
  for (const a of alters) {
    const r = resolve(a.table, '');
    if (!r.t) {
      report.unsupported(`ALTER TABLE ADD ${a.op.toUpperCase()} (table not found)`);
      continue;
    }
    const t = r.t;
    if (a.op === 'fk') t.fks.push(a.fk);
    else if (a.op === 'pk') t.pk = a.cols;
    else if (a.op === 'unique') addUnique(t, a.cols);
    else if (a.op === 'index') t.indexes.push(a.index);
    else if (!alterNames(t).has(norm(a.col.name))) {
      alterNames(t).add(norm(a.col.name));
      t.cols.push(a.col);
      if (a.fk) t.fks.push(a.fk);
    }
  }
  for (const i of indexes) {
    const r = resolve(i.table, '');
    if (!r.t) {
      report.unsupported('CREATE INDEX (table not found)');
      continue;
    }
    r.t.indexes.push(i.index);
  }

  // inline `PRIMARY KEY` columns count as the table's primary key when no table-level key was declared
  for (const t of order) if (t.pk.length === 0) t.pk = t.cols.filter((c) => c.pk).map((c) => c.name);
  // column flags from keys
  const colMaps = new Map<TableDef, Map<string, ColumnDef>>();
  const flag = (t: TableDef, cols: string[], f: (c: ColumnDef) => void) => {
    let m = colMaps.get(t);
    if (!m) {
      m = new Map();
      for (const c of t.cols) if (!m.has(norm(c.name))) m.set(norm(c.name), c);
      colMaps.set(t, m);
    }
    for (const n of cols) {
      const c = m.get(norm(n));
      if (c) f(c);
    }
  };
  for (const t of order) {
    flag(t, t.pk, (c) => {
      c.pk = true;
      c.nn = true;
    });
    for (const u of t.uniques) if (u.length === 1) flag(t, u, (c) => (c.uq = true));
    for (const i of t.indexes) if (i.unique && i.cols.length === 1) flag(t, i.cols, (c) => (c.uq = true));
    for (const fk of t.fks) flag(t, fk.cols, (c) => (c.fk = true));
  }

  // cardinality facts of a foreign key (spec member-rows 5.2): the child's column flags and key sets, case-insensitive
  const setKey = (cols: string[]): string =>
    [...new Set(cols.map(norm))].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)).join('\u0000');
  const uniqueSets = new Map<TableDef, Set<string>>();
  const uniqueSetsOf = (t: TableDef): Set<string> => {
    let u = uniqueSets.get(t);
    if (!u) {
      u = new Set<string>();
      if (t.pk.length) u.add(setKey(t.pk));
      for (const x of t.uniques) if (x.length) u.add(setKey(x));
      for (const i of t.indexes) if (i.unique && i.cols.length) u.add(setKey(i.cols));
      for (const c of t.cols) if (c.uq) u.add(setKey([c.name]));
      uniqueSets.set(t, u);
    }
    return u;
  };
  const fkCards = (t: TableDef, fk: FkDef): { sourceCard?: string; targetCard?: string } => {
    if (fk.cols.length === 0) return {};
    let m = colMaps.get(t);
    if (!m) {
      m = new Map();
      for (const c of t.cols) if (!m.has(norm(c.name))) m.set(norm(c.name), c);
      colMaps.set(t, m);
    }
    let notNull = true;
    for (const n of fk.cols) {
      const c = m.get(norm(n));
      if (!c) return {};
      if (!c.nn && !c.pk) notNull = false;
    }
    return {
      sourceCard: uniqueSetsOf(t).has(setKey(fk.cols)) ? '0..1' : '0..*',
      targetCard: notNull ? '1' : '0..1',
    };
  };

  // links (foreign keys, inheritance, partitions) in table order
  const links: Link[] = [];
  for (const t of order) {
    let n = 0;
    for (const fk of t.fks) {
      const r = resolve(fk.ref, t.schema);
      links.push({
        child: t,
        target: r.t,
        raw: display(fk.ref.schema, fk.ref.name),
        reason: r.reason,
        kind: 'fk',
        fk,
        n: n++,
      });
    }
    for (const inh of t.inherits) {
      const r = resolve(inh.ref, t.schema);
      links.push({
        child: t,
        target: r.t,
        raw: display(inh.ref.schema, inh.ref.name),
        reason: r.reason,
        kind: inh.kind,
        n: n++,
      });
    }
    if (t.like) report.unsupported('CREATE TABLE LIKE');
    if (t.ctas) report.unsupported('CREATE TABLE AS');
  }

  // nodes
  const idOf = (t: TableDef) => mkId('table', keyOf(t.schema, t.name));
  const groupOf = (t: TableDef): string | undefined =>
    t.schema === '' ? undefined : mkId('group', 'schema', norm(t.schema));
  for (const t of order) {
    const group = groupOf(t);
    if (group) b.group(group, { label: t.schema });
    const attrs: Record<string, string | number | boolean | undefined> = {
      schema: t.schema === '' ? undefined : t.schema,
      columns: t.cols.length,
      primaryKey: t.pk.length ? t.pk.join(',') : undefined,
      foreignKeys: t.fks.length,
      indexes: t.indexes.length,
      uniqueConstraints: t.uniques.length,
      file: t.file,
      line: t.line,
      ctas: t.ctas || undefined,
    };
    if (view === 'er') {
      let shown = 0;
      for (const c of t.cols) {
        if (++shown > MAX_COLUMN_ATTRS) {
          truncated.add('maxColumns');
          break;
        }
        attrs[`col.${c.name}`] = c.type === '' ? '(none)' : c.type;
        const flags = [c.pk ? 'PK' : '', c.fk ? 'FK' : '', c.uq ? 'UQ' : '', c.nn ? 'NN' : ''].filter(Boolean);
        if (flags.length) attrs[`flags.${c.name}`] = flags.join(',');
      }
      t.indexes.forEach((i, n) => {
        attrs[`index.${i.name ?? `#${n + 1}`}`] = `${i.cols.join(',')}${i.unique ? ' (unique)' : ''}`;
      });
      t.uniques.forEach((u, n) => {
        attrs[`unique.${n + 1}`] = u.join(',');
      });
    }
    b.node(idOf(t), { label: display(t.schema, t.name), kind: 'table', group, attrs });
  }

  // edges
  const placeholders = new Set<string>();
  const unresolvedTarget = (l: Link): string => {
    const id = mkId('unresolved', 'table', norm(l.raw ?? ''));
    if (!placeholders.has(id)) {
      placeholders.add(id);
      b.unresolvedNode(id, { label: l.raw, kind: 'table', reason: l.reason ?? 'undefined-table' });
    }
    return id;
  };
  const pairAgg = new Map<string, { fk: number; edge?: { attrs: Record<string, string | number | boolean | null> } }>();
  for (const l of links) {
    const source = idOf(l.child);
    const target = l.target ? idOf(l.target) : unresolvedTarget(l);
    const unresolved = !l.target;
    const reason = l.reason;
    if (view === 'dependency') {
      const key = `${source}\u0000${target}`;
      const agg = pairAgg.get(key);
      if (agg) {
        agg.fk++;
        if (agg.edge) agg.edge.attrs.references = agg.fk;
        continue;
      }
      const added = b.edge(source, target, {
        kind: 'depends-on',
        attrs: { references: 1, self: source === target ? true : undefined },
        unresolved,
        reason,
      });
      pairAgg.set(key, { fk: 1, edge: added ? b.edges[b.edges.length - 1] : undefined });
      continue;
    }
    const fk = l.fk;
    const cols = fk ? fk.cols.join(',') : '';
    let refCols = fk ? fk.refCols : [];
    if (fk && refCols.length === 0 && l.target && l.target.pk.length) refCols = l.target.pk;
    b.edge(source, target, {
      id: mkId(l.kind, keyOf(l.child.schema, l.child.name), String(l.n)),
      dedupe: false,
      kind: l.kind === 'fk' ? 'fk' : l.kind,
      label: fk ? (refCols.length ? `${cols} -> ${refCols.join(',')}` : cols) : undefined,
      attrs: fk
        ? {
            columns: cols,
            refColumns: refCols.length ? refCols.join(',') : undefined,
            constraint: fk.name,
            onDelete: fk.onDelete,
            onUpdate: fk.onUpdate,
            inline: fk.inline,
            ...(view === 'er' ? fkCards(l.child, fk) : {}),
          }
        : {},
      unresolved,
      reason,
    });
  }

  // definitions that were read but not understood: one unresolved node per table, tied to it by an edge
  for (const t of order) {
    if (t.unparsed === 0) continue;
    const id = mkId('unparsed', keyOf(t.schema, t.name));
    b.unresolvedNode(id, {
      label: 'unparsed column definitions',
      kind: 'unparsed',
      group: groupOf(t),
      reason: 'column-not-parsed',
      attrs: { definitions: t.unparsed },
    });
    b.edge(idOf(t), id, { kind: 'unparsed', unresolved: true, reason: 'column-not-parsed' });
  }

  // dependency order: levels over defined tables (parents first), cycles via iterative Tarjan
  const keys = order.map((t) => keyOf(t.schema, t.name));
  const index = new Map(keys.map((k, i) => [k, i]));
  const deps: Set<number>[] = order.map(() => new Set<number>());
  let selfRefs = 0;
  for (const l of links) {
    if (!l.target) continue;
    const c = index.get(keyOf(l.child.schema, l.child.name))!;
    const p = index.get(keyOf(l.target.schema, l.target.name))!;
    if (c === p) selfRefs++;
    else deps[c]!.add(p);
  }
  const rev: number[][] = order.map(() => []);
  const remaining = order.map(() => 0);
  deps.forEach((s, c) => {
    remaining[c] = s.size;
    for (const p of s) rev[p]!.push(c);
  });
  const emitted: number[] = [];
  let ready: number[] = [];
  remaining.forEach((r, i) => {
    if (r === 0) ready.push(i);
  });
  const byKey = (a: number, c: number) => cmp(keys[a]!, keys[c]!);
  while (ready.length) {
    ready.sort(byKey);
    const next: number[] = [];
    for (const i of ready) {
      emitted.push(i);
      for (const c of rev[i]!) if (--remaining[c]! === 0) next.push(c);
    }
    ready = next;
  }
  const done = new Set(emitted);
  const rest = order.map((_, i) => i).filter((i) => !done.has(i)).sort(byKey);
  const shown = (i: number) => clean(display(order[i]!.schema, order[i]!.name), 200);
  const dependencyOrder = [...emitted, ...rest].map(shown);

  // strongly connected components (iterative Tarjan) over the same dependency edges
  const cycles: string[][] = [];
  {
    const n = order.length;
    const idx = new Array<number>(n).fill(-1);
    const low = new Array<number>(n).fill(0);
    const on = new Array<boolean>(n).fill(false);
    const stack: number[] = [];
    let counter = 0;
    const adj = deps.map((s) => [...s].sort((a, c) => a - c));
    for (let s0 = 0; s0 < n; s0++) {
      if (idx[s0] !== -1) continue;
      const call: { v: number; i: number }[] = [{ v: s0, i: 0 }];
      idx[s0] = low[s0] = counter++;
      stack.push(s0);
      on[s0] = true;
      while (call.length) {
        const fr = call[call.length - 1]!;
        const outs = adj[fr.v]!;
        if (fr.i < outs.length) {
          const w2 = outs[fr.i++]!;
          if (idx[w2] === -1) {
            idx[w2] = low[w2] = counter++;
            stack.push(w2);
            on[w2] = true;
            call.push({ v: w2, i: 0 });
          } else if (on[w2]) low[fr.v] = Math.min(low[fr.v]!, idx[w2]!);
        } else {
          if (low[fr.v] === idx[fr.v]) {
            const comp: number[] = [];
            for (;;) {
              const x = stack.pop()!;
              on[x] = false;
              comp.push(x);
              if (x === fr.v) break;
            }
            if (comp.length > 1) cycles.push(comp.sort(byKey).map(shown));
          }
          call.pop();
          const parent = call[call.length - 1];
          if (parent) low[parent.v] = Math.min(low[parent.v]!, low[fr.v]!);
        }
      }
    }
  }
  cycles.sort((a, c) => cmp(a[0]!, c[0]!));

  const fkLinks = links.filter((l) => l.kind === 'fk');
  const schemas = [...new Set(order.filter((t) => t.schema !== '').map((t) => clean(t.schema, 200)))].sort(cmp);
  return finishResult(
    b,
    report,
    { analyzed: files.length },
    {
      view,
      tables: order.length,
      columns: order.reduce((n, t) => n + t.cols.length, 0),
      foreignKeys: {
        total: fkLinks.length,
        resolved: fkLinks.filter((l) => l.target).length,
        unresolved: fkLinks.filter((l) => !l.target).length,
      },
      indexes: order.reduce((n, t) => n + t.indexes.length, 0),
      schemas,
      statements,
      dependencyOrder,
      cycles,
      selfReferences: selfRefs,
    },
    { view, tables: order.length },
    truncated,
  );
}
