"""Ground truth for spring-petclinic-microservices: modules, Java imports across modules (javalang),
HTTP/lb:// service references (Java string literals + YAML), docker-compose depends_on, pom starters (config/eureka client).
Usage: py -I java-services-graph.py <repo_root> <out.json>"""
import sys, os, re, json
import javalang, yaml
root, out = sys.argv[1:3]
mods = sorted(d for d in os.listdir(root) if d.startswith('spring-petclinic-') and os.path.isdir(os.path.join(root, d)))
short = {m: m[len('spring-petclinic-'):] for m in mods}
by_short = {v: k for k, v in short.items()}
info = {m: {'main_java_files': 0, 'types': 0, 'packages': set()} for m in mods}
imports = {}; strings = {}
for m in mods:
    for d, ds, fs in os.walk(os.path.join(root, m, 'src', 'main')):
        ds.sort()
        for f in sorted(fs):
            if not f.endswith('.java'): continue
            p = os.path.join(d, f); info[m]['main_java_files'] += 1
            src = open(p, encoding='utf8').read()
            toks = list(javalang.tokenizer.tokenize(src))
            # package and imports read from the token stream (javalang's parser rejects records, so the tokenizer is the common route)
            i = 0
            while i < len(toks) and not (isinstance(toks[i], javalang.tokenizer.Keyword) and toks[i].value in ('class', 'interface', 'enum', 'public', 'final', 'abstract')) and not (isinstance(toks[i], javalang.tokenizer.Annotation) or (toks[i].value == '@')):
                if toks[i].value in ('package', 'import'):
                    kind = toks[i].value; j = i + 1; parts = []
                    while toks[j].value != ';': parts.append(toks[j].value); j += 1
                    name = ''.join(parts)
                    if kind == 'package': info[m]['packages'].add(name)
                    elif not name.startswith('static'): imports.setdefault(m, []).append(name)
                    else: imports.setdefault(m, []).append(name[len('static'):])
                    i = j
                i += 1
            info[m]['types'] += sum(1 for k, t in enumerate(toks) if (isinstance(t, javalang.tokenizer.Keyword) and t.value in ('class', 'interface', 'enum') and toks[k-1].value != '.') or (t.value == 'record' and k + 2 < len(toks) and toks[k+2].value == '('))
            for tok in javalang.tokenizer.tokenize(src):
                if isinstance(tok, javalang.tokenizer.String):
                    strings.setdefault(m, []).append((os.path.relpath(p, root), tok.value))
pkgs = sorted(((pk, m) for m in mods for pk in info[m]['packages']), key=lambda x: -len(x[0]))
def module_of(imp):
    for pk, m in pkgs:
        if imp == pk or imp.startswith(pk + '.'): return m
    return None
cross_imports = {}
for m, imps in imports.items():
    for i in imps:
        t = module_of(i)
        if t and t != m: cross_imports.setdefault(f'{short[m]}->{short[t]}', []).append(i)
svc = re.compile(r'(?:https?|lb)://([a-z]+-(?:service|server|gateway))\b')
refs = {}
for m, ss in strings.items():
    for path, s in ss:
        for name in svc.findall(s):
            if name in by_short and name != short[m]: refs.setdefault(f'{short[m]}->{name}', set()).add('java:' + path)
for m in mods:
    for d, ds, fs in os.walk(os.path.join(root, m, 'src', 'main', 'resources')):
        for f in sorted(fs):
            if f.endswith(('.yml', '.yaml')):
                p = os.path.join(d, f); list(yaml.safe_load_all(open(p)))  # validates it parses
                for name in svc.findall(open(p).read()):
                    if name in by_short and name != short[m]: refs.setdefault(f'{short[m]}->{name}', set()).add('yaml:' + os.path.relpath(p, root))
refs = {k: sorted(v) for k, v in sorted(refs.items())}
compose = yaml.safe_load(open(os.path.join(root, 'docker-compose.yml')))['services']
depends = {}
for s, v in compose.items():
    for dep in (v.get('depends_on') or {}):
        depends[f'{s}->{dep}'] = True
poms = {}
for m in mods:
    t = open(os.path.join(root, m, 'pom.xml')).read()
    poms[short[m]] = {'config_client': 'spring-cloud-starter-config' in t, 'eureka_client': 'netflix-eureka-client' in t,
                      'eureka_server': 'netflix-eureka-server' in t, 'config_server': 'spring-cloud-config-server' in t,
                      'gateway': 'gateway-server' in t, 'admin_server': 'spring-boot-admin-starter-server' in t}
res = {'modules': {short[m]: {k: (sorted(v) if isinstance(v, set) else v) for k, v in info[m].items()} for m in mods},
       'cross_module_java_imports': cross_imports, 'service_references_in_code_and_config': refs,
       'compose_depends_on': sorted(depends), 'pom_roles': poms,
       'compose_services': sorted(compose)}
json.dump(res, open(out, 'w'), indent=1)
print(json.dumps({'mods': {k: (v['main_java_files'], v['types']) for k, v in res['modules'].items()}, 'cross_imports': cross_imports, 'refs': refs, 'poms': poms}, indent=0))
