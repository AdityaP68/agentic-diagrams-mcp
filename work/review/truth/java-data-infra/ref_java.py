# Reference for analyze_types on Java: javalang where it parses, regex fallback for records/enums.
import sys,os,re,json,javalang
root=sys.argv[1]
types={}  # key (relpath,name)->dict
fail=[]
for dp,dn,fn in os.walk(root):
    dn[:]=[d for d in dn if d not in('.git','node_modules','target')]
    for f in fn:
        if not f.endswith('.java'):continue
        p=os.path.join(dp,f);rel=os.path.relpath(p,root)
        src=open(p,encoding='utf8',errors='replace').read()
        try:
            t=javalang.parse.parse(src)
        except Exception as e:
            fail.append(rel);continue
        def walk(decls,outer=None):
            for d in decls:
                if isinstance(d,(javalang.tree.ClassDeclaration,javalang.tree.InterfaceDeclaration,javalang.tree.EnumDeclaration)):
                    k={'ClassDeclaration':'class','InterfaceDeclaration':'interface','EnumDeclaration':'enum'}[type(d).__name__]
                    name=d.name
                    ext=[];imp=[]
                    if isinstance(d,javalang.tree.ClassDeclaration):
                        if d.extends: ext=[d.extends.name]
                        imp=[i.name for i in (d.implements or [])]
                    elif isinstance(d,javalang.tree.InterfaceDeclaration):
                        ext=[i.name for i in (d.extends or [])]
                    else:
                        imp=[i.name for i in (d.implements or [])]
                    ftypes=[]
                    def tn(tp):
                        out=[]
                        if tp is None:return out
                        out.append(tp.name)
                        for a in (getattr(tp,"arguments",None) or []):
                            if hasattr(a,'type') and a.type is not None: out+=tn(a.type)
                        return out
                    for m in d.body if isinstance(d.body,list) else []:
                        if isinstance(m,javalang.tree.FieldDeclaration):
                            ftypes.append(tn(m.type))
                    types[(rel,name)]=dict(kind=k,ext=ext,imp=imp,fields=ftypes,outer=outer)
                    walk([m for m in (d.body if isinstance(d.body,list) else []) if isinstance(m,(javalang.tree.ClassDeclaration,javalang.tree.InterfaceDeclaration,javalang.tree.EnumDeclaration))],name)
        walk(t.types)
json.dump({'types':[dict(file=k[0],name=k[1],**v) for k,v in sorted(types.items())],'parse_fail':sorted(fail)},open(sys.argv[2],'w'),indent=1)
print(len(types),'types; parse failures',len(fail))
