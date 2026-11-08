import sys,json,sqlglot,os
from sqlglot import exp
def tname(t):
    return '.'.join(p.name for p in (t.args.get('db'),t.this) if p) .lower()
def ref_files(paths,dialect):
    tables={};fks=[];errs=[];stm=0;kinds={}
    for p in paths:
        src=open(p,encoding='utf8',errors='replace').read()
        try: stmts=sqlglot.parse(src,read=dialect,error_level=sqlglot.ErrorLevel.IGNORE)
        except Exception as e: errs.append((p,str(e)[:80]));continue
        for s in stmts:
            if s is None:continue
            stm+=1;kinds[type(s).__name__]=kinds.get(type(s).__name__,0)+1
            if isinstance(s,exp.Create) and s.args.get('kind')=='TABLE':
                sch=s.this
                if not isinstance(sch,exp.Schema):
                    # CREATE TABLE ... PARTITION OF / AS
                    tables.setdefault(tname(sch),dict(cols=[],pk=[],file=os.path.basename(p)));continue
                t=sch.this;nm=tname(t)
                d=dict(cols=[],pk=[],file=os.path.basename(p))
                for e in sch.expressions:
                    if isinstance(e,exp.ColumnDef):
                        d['cols'].append(e.name.lower())
                        for c in e.args.get('constraints') or []:
                            k=c.args.get('kind')
                            if isinstance(k,exp.PrimaryKeyColumnConstraint):d['pk'].append(e.name.lower())
                            if isinstance(k,exp.Reference):
                                r=k.this
                                fks.append((nm,(e.name.lower(),),tname(r.this) if isinstance(r,exp.Schema) else tname(r),p))
                    elif isinstance(e,exp.PrimaryKey):
                        d['pk']+= [x.name.lower() for x in e.expressions]
                    elif isinstance(e,exp.ForeignKey):
                        r=e.args.get('reference');rt=r.this
                        fks.append((nm,tuple(x.name.lower() for x in e.expressions),tname(rt.this) if isinstance(rt,exp.Schema) else tname(rt),p))
                    elif isinstance(e,exp.Constraint):
                        for x in e.expressions:
                            if isinstance(x,exp.PrimaryKey):d['pk']+=[y.name.lower() for y in x.expressions]
                            if isinstance(x,exp.ForeignKey):
                                r=x.args.get('reference');rt=r.this
                                fks.append((nm,tuple(y.name.lower() for y in x.expressions),tname(rt.this) if isinstance(rt,exp.Schema) else tname(rt),p))
                tables[nm]=d
            elif isinstance(s,exp.Alter):
                for a in s.args.get('actions') or []:
                    nm=tname(s.this)
                    cons=a if isinstance(a,exp.AddConstraint) else None
                    items=[]
                    if isinstance(a,exp.AddConstraint):items=a.expressions
                    for it in items:
                        for x in ([it] if not isinstance(it,exp.Constraint) else it.expressions):
                            if isinstance(x,exp.PrimaryKey) and nm in tables:tables[nm]['pk']+=[y.name.lower() for y in x.expressions]
                            if isinstance(x,exp.ForeignKey):
                                r=x.args.get('reference');rt=r.this
                                fks.append((nm,tuple(y.name.lower() for y in x.expressions),tname(rt.this) if isinstance(rt,exp.Schema) else tname(rt),p))
                    if isinstance(a,(exp.PrimaryKey,exp.ForeignKey)): pass
    return tables,fks,errs,stm,kinds
if __name__=='__main__':
    paths=sys.argv[3:];dialect=sys.argv[2]
    t,f,e,s,k=ref_files(paths,dialect)
    json.dump(dict(tables=t,fks=[list(x[:3])+[os.path.basename(x[3])] for x in f],errs=e,kinds=k),open(sys.argv[1],'w'),indent=1)
    print(len(t),'tables',len(f),'fks',s,'stmts',len(e),'errs',k)
