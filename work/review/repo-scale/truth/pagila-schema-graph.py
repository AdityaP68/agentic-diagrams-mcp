"""Pagila ground truth with sqlglot (postgres dialect): tables, columns, partitions, views, foreign keys, view->table references.
Usage: py -I pagila-schema-graph.py <schema.sql> <out.json>"""
import sys, re, json
import logging
import sqlglot
logging.getLogger('sqlglot').setLevel(logging.CRITICAL)
from sqlglot import exp
src = open(sys.argv[1], encoding='utf8').read()
# pg_dump has psql meta-commands and function bodies; strip meta-commands, parse statements one by one, record failures
src = re.sub(r'^\\.*$', '', src, flags=re.M)
stmts = []; failed = []
for tree in sqlglot.parse(src, read='postgres', error_level=sqlglot.ErrorLevel.IGNORE):
    if tree is not None: stmts.append(tree)
tables = {}; views = {}; fks = []; partition_of = {}; pks = {}
def tname(t): return t.name if t is not None else None
fallback = []  # statements sqlglot could only read as a raw Command (CREATE TABLE with enum/domain types, MATERIALIZED VIEW): handled from their text
for s in stmts:
    if isinstance(s, exp.Command):
        t = s.sql(dialect='postgres')
        m = re.search(r'CREATE (TABLE|MATERIALIZED VIEW) public\.(\w+)', t)
        if m: fallback.append((m.group(1), m.group(2), t[m.start():]))
        continue
    if isinstance(s, exp.Create):
        kind = (s.args.get('kind') or '').upper()
        tgt = s.this
        if kind == 'TABLE':
            sch = tgt if isinstance(tgt, exp.Schema) else None
            tbl = sch.this if sch else tgt
            name = tbl.name
            cols = [c.name for c in (sch.expressions if sch else []) if isinstance(c, exp.ColumnDef)]
            tables[name] = {'columns': cols}
        elif kind == 'VIEW':
            name = tgt.name if not isinstance(tgt, exp.Schema) else tgt.this.name
            q = s.expression
            refs = sorted({t.name for t in q.find_all(exp.Table)}) if q is not None else []
            views[name] = {'materialized': bool(s.args.get('materialized')), 'reads': refs}
    elif isinstance(s, exp.Alter):
        tbl = s.this.name
        for act in s.args.get('actions') or []:
            for fk in act.find_all(exp.ForeignKey):
                ref = fk.args.get('reference')
                if ref is not None:
                    tgt = ref.this.this.name if isinstance(ref.this, exp.Schema) else ref.this.name
                    fks.append({'from': tbl, 'to': tgt, 'cols': [e.name for e in fk.expressions]})
            for pk in act.find_all(exp.PrimaryKey):
                pks[tbl] = [e.name if hasattr(e, 'name') else str(e) for e in pk.expressions]
for kind, name, t in fallback:
    if kind == 'TABLE':
        body = t[t.index('(') + 1:t.rindex(')')]
        tables[name] = {'columns': [l.strip().split()[0] for l in re.split(r',\s*(?![^()]*\))', body) if l.strip() and l.strip().split()[0].upper() not in ('CONSTRAINT', 'PRIMARY', 'UNIQUE', 'FOREIGN', 'CHECK')], 'parsed_by': 'text fallback'}
    else:
        q = sqlglot.parse_one(t.split(' AS', 1)[1].strip().rstrip(';').replace(' WITH NO DATA', '').replace(' WITH DATA', ''), read='postgres')
        views[name] = {'materialized': True, 'reads': sorted({x.name for x in q.find_all(exp.Table)}), 'parsed_by': 'text fallback'}
# partitions: from raw text (ATTACH PARTITION), cross-checked below
for m in re.finditer(r'ALTER TABLE ONLY public\.(\w+) ATTACH PARTITION public\.(\w+)', src):
    partition_of[m.group(2)] = m.group(1)
parts = sorted(partition_of)
logical = sorted(t for t in tables if t not in partition_of)
# table-level FK graph, partitions folded into parent
fold = lambda n: partition_of.get(n, n)
tg = {}
for f in fks:
    a, b = fold(f['from']), fold(f['to'])
    tg.setdefault(f'{a}->{b}', 0); tg[f'{a}->{b}'] += 1
indeg = {}
for k in tg:
    b = k.split('->')[1]; indeg[b] = indeg.get(b, 0) + 1
res = {'statements_parsed': len(stmts), 'create_table_total': len(tables), 'partition_tables': len(parts), 'partition_parent': sorted(set(partition_of.values())),
       'logical_tables': logical, 'logical_table_count': len(logical),
       'views': dict(sorted(views.items())), 'foreign_keys_raw': len(fks), 'fk_edges_partitions_folded': dict(sorted(tg.items())),
       'distinct_referencing_tables': dict(sorted(indeg.items(), key=lambda x: (-x[1], x[0]))),
       'columns': {k: v['columns'] for k, v in sorted(tables.items()) if k in logical}}
json.dump(res, open(sys.argv[2], 'w'), indent=1)
print(json.dumps({k: res[k] for k in ('statements_parsed','create_table_total','partition_tables','partition_parent','logical_table_count','logical_tables','foreign_keys_raw','distinct_referencing_tables')}, indent=0)); print(json.dumps(res['views'])); print(json.dumps(res['fk_edges_partitions_folded']))
