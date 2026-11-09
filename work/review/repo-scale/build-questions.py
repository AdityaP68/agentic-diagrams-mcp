"""Writes tasks.json, questions-only.json (what blind judges see) and key.json (never shown to judges or makers).
Every key comes from the scripts and raw outputs in truth/. Re-run: python3 build-questions.py"""
import json, os
H = os.path.expanduser('~/trial-repos')
TASK = 'Draw the structure of this repository for a developer new to it: what the main parts are and how they depend on each other.'
repos = {
 'nest': dict(path=f'{H}/review/nest', commit='afc6bd533ab430a4149594702fdb417175825840', files=2755,
   scope='The ten packages under packages/ (common, core, microservices, platform-express, platform-fastify, platform-node, platform-socket.io, platform-ws, testing, websockets). Excluded: *.spec.ts, test/ folders, .d.ts, integration/, sample/, tools/. Edges are import statements between packages (static and dynamic import(), type-only imports included), read with dependency-cruiser 16.10.4 (--ts-pre-compilation-deps, no tsconfig) and aggregated by truth/nest-aggregate.mjs; @nestjs/<pkg> specifiers map to packages/<pkg> (the repo tsconfig maps them the same way).',
   raw=['truth/nest-depcruise.json','truth/nest-package-graph.json','truth/nest-aggregate.mjs']),
 'fastapi': dict(path=f'{H}/review/fastapi', commit='ba47d6d71b3e806900c8471f2f661781b8c43ec4', files=3239,
   scope='Parts = the modules and folders directly inside the fastapi/fastapi package (28 incl. __main__; 6 are folders). Excluded: tests, docs, docs_src, scripts, fastapi/.agents. Edges = internal imports, classed runtime (module level), typecheck (under TYPE_CHECKING) or lazy (inside a function). grimp 3.19 gives the same edge set (truth/fastapi-package-graph.json); truth/py-ast-graph.py adds the classes.',
   raw=['truth/fastapi-package-graph.json','truth/fastapi-ast-graph.json','truth/fastapi-module-cycles.txt','truth/py-package-graph.py','truth/py-ast-graph.py','truth/py-module-cycles.py']),
 'flask': dict(path=f'{H}/flask', commit='d086db856be187255b8ec61ef409357393020f32', files=236,
   scope='Parts = the modules and folders directly inside src/flask (19 incl. __main__; folders: json, sansio). Excluded: tests, docs, examples. Same method as fastapi. grimp skips sansio (no __init__.py), so the stdlib-ast graph is the primary source and grimp is the cross-check on the other edges (grimp edges are a subset of the ast edges).',
   raw=['truth/flask-package-graph.json','truth/flask-ast-graph.json','truth/flask-module-cycles.txt']),
 'spring-petclinic-microservices': dict(path=f'{H}/review/spring-petclinic-microservices', commit='e8b747ab522721076cacb5cf688eb8a54ba8c5c9', files=200,
   scope='The eight spring-petclinic-* service modules (admin-server, api-gateway, config-server, customers-service, discovery-server, genai-service, vets-service, visits-service). Main sources only. Java read with the javalang tokenizer (its parser rejects records); service-to-service edges = http:// and lb:// service names in Java string literals and application.yml, docker-compose depends_on, pom starters. There are zero Java imports between modules, so every dependency is a runtime one.',
   raw=['truth/java-services-graph.json','truth/java-services-graph.py']),
 'pagila': dict(path=f'{H}/review/pagila', commit='6ea53f812254c91a602f61c0ef62beca3fa676b1', files=19,
   scope='pagila-schema.sql only (public schema, 71 CREATE TABLE of which 55 are monthly payment partitions, 8 views incl. 1 materialized). Parsed with sqlglot 30.30.0 (postgres); CREATE TABLE film and the materialized view fall back to Command in sqlglot and are read from their text. Foreign keys from ALTER TABLE ... ADD CONSTRAINT, partitions folded into payment.',
   raw=['truth/pagila-schema-graph.json','truth/pagila-schema-graph.py']),
}
Q = {}
K = {}
def add(repo, qs):
    Q[repo] = [dict(n=i+1, q=q['q']) for i, q in enumerate(qs)]
    K[repo] = [dict(n=i+1, q=q['q'], key=q['key'], how_computed=q['how'], **{k: v for k, v in q.items() if k not in ('q','key','how')}) for i, q in enumerate(qs)]

add('nest', [
 dict(q='Which package is imported by the most other packages in packages/?',
      key='common (imported by all 9 other packages; core is next, imported by 6)',
      how='truth/nest-package-graph.json: count distinct importing packages per target; common 9, core 6, websockets 4.'),
 dict(q='Answer yes or no for each: (a) does the platform-express package import from the core package directly? (b) does the common package import from the core package directly?',
      key='(a) yes; (b) no',
      how='platform-express->core: 3 static imports in 2 files (adapters/express-adapter.ts); common has no edge to any other package (its only @nestjs/common matches are self references). grep checked.'),
 dict(q='Do any two packages import each other (each depends on the other)? Name the pair, or say none.',
      key='none among ordinary (static) imports. Only lazy, optional loading (dynamic import()) closes loops: core -> microservices, core -> websockets, core -> platform-express, microservices -> websockets, websockets -> platform-socket.io, testing -> microservices / platform-express.',
      accept_alt='A picture that marks core<->microservices or core<->websockets as lazy/optional two-way links also counts. A plain two-way arrow with no lazy mark, or any other pair, does not.',
      how='truth/nest-package-graph.json: static_cycles = [] ; all_cycles (incl. dynamic) = one group [core, microservices, platform-express, platform-socket.io, websockets]. Dynamic edges confirmed by grep (core/nest-factory.ts lines 139-141, 349-351).'),
 dict(q='List the main packages this repository is made of (the folders under packages/).',
      key='common, core, microservices, platform-express, platform-fastify, platform-node, platform-socket.io, platform-ws, testing, websockets (10)',
      full_credit_rule='In full = at least 8 of the 10 named and no invented package.',
      how='ls packages/ (10 directories with a package.json), nest-package-graph.json packages list.'),
 dict(q='How many of the other packages import from the core package directly?',
      key='6 (microservices, platform-express, platform-fastify, platform-node, testing, websockets)',
      how='Static imports of @nestjs/core per package, grep -l and nest-package-graph.json: 22, 2, 2, 2, 6, 11 files; common, platform-socket.io, platform-ws import none.'),
])
add('fastapi', [
 dict(q='Which part of the main fastapi package is imported by the most other parts?',
      key='exceptions (imported by 11 other parts, 12 counting the package __init__); next are _compat (7) and datastructures (7)',
      how='truth/fastapi-ast-graph.json distinct_importers_all: exceptions 12 (incl. __init__), _compat 8, datastructures 7. Matches grimp. exceptions.py itself imports no other fastapi part (grep).'),
 dict(q='Answer yes or no for each: (a) does the applications part import the routing part? (b) does the routing part import the applications part?',
      key='(a) yes; (b) no',
      how='applications.py: "from fastapi import routing" (line 8); routing.py has no import of applications (grep). Edge applications->routing exists in the graph, routing->applications does not.'),
 dict(q='Do any two parts import each other (each depends on the other)? Name a pair, or say none.',
      key='Yes. Both ways at import time: openapi <-> params, openapi <-> _compat. One way is only a type-hint or in-function import: routing <-> utils (utils imports routing under TYPE_CHECKING), _compat <-> params (lazy).',
      accept_alt='Any one of: openapi/params, openapi/_compat (strict). routing/utils and _compat/params also count. "None" is wrong.',
      how='truth/fastapi-ast-graph.json edges with both directions: runtime pairs [_compat, openapi], [openapi, params]; all-import pairs add [_compat, params], [routing, utils]. Checked: openapi/utils.py imports fastapi.params, params.py imports fastapi.openapi.models; utils.py imports .routing under TYPE_CHECKING.'),
 dict(q='Which parts of the main fastapi package are folders (sub-packages with several files) rather than single files?',
      key='_compat, dependencies, middleware, openapi, security, telemetry (6)',
      full_credit_rule='In full = at least 5 of the 6 named and no invented folder.',
      how='truth/fastapi-ast-graph.json parts with more than one module; find fastapi -type d (the .agents folder is tooling, not code).'),
 dict(q='Roughly how many parts (single modules plus folders) sit directly inside the main fastapi package? Pick a band: under 15, 15 to 24, 25 to 35, over 35.',
      key='25 to 35 (27 parts, 28 if the __main__ module is counted)',
      how='truth/fastapi-ast-graph.json parts: 28 entries incl. __main__, excluding the package __init__.'),
])
add('flask', [
 dict(q='Which part of the flask package is imported by the most other parts?',
      key='globals (imported by 11 other parts, 12 counting the package __init__); next wrappers (9 incl. type-only) and helpers (8)',
      how='truth/flask-ast-graph.json distinct_importers_all: globals 12 incl. __init__, wrappers 9, helpers 8. grep -l of "from .globals import" lists 12 files incl. __init__.py and json/__init__.py.'),
 dict(q='Answer yes or no for each: (a) does the app part import the sansio part? (b) does the json part import the app part?',
      key='(a) yes; (b) no',
      how='app.py line 44 "from .sansio.app import App". json/*.py: __init__ imports ..globals, provider.py imports ..sansio.app only under TYPE_CHECKING; no import of flask.app (grep).'),
 dict(q='Do any two parts import each other at import time (each depends on the other)? Name a pair, or say none.',
      key='none at import time. Two-way pairs exist only through imports used for type hints (under TYPE_CHECKING): app<->ctx, app<->cli, app<->globals, app<->sessions, app<->testing, ctx<->globals, debughelpers<->wrappers, globals<->wrappers, helpers<->wrappers, json<->wrappers, and others.',
      accept_alt='"None" is correct. A named pair from the type-hint list also counts if the picture shows both arrows. Weak discriminator by design: flask is the control for "no real cycle".',
      how='truth/flask-ast-graph.json cycles_runtime_only = [] ; mutual pairs over all imports listed in the ast graph (14 pairs). ctx.py lines 19-23: .app, .sessions, .wrappers imported under TYPE_CHECKING; globals.py line 8 TYPE_CHECKING block imports .app, .ctx, .sessions.'),
 dict(q='Which parts of the flask package are folders (sub-packages with several files) rather than single files?',
      key='json and sansio (2)',
      full_credit_rule='In full = both named and no invented folder.',
      how='ls src/flask: json/ (3 modules), sansio/ (3 modules, no __init__.py, namespace folder).'),
 dict(q='Roughly how many parts (single modules plus folders) sit directly inside the flask package? Pick a band: under 10, 10 to 14, 15 to 24, over 24.',
      key='15 to 24 (18 parts, 19 if the __main__ module is counted)',
      how='truth/flask-ast-graph.json parts: 19 entries incl. __main__, excluding the package __init__.'),
])
add('spring-petclinic-microservices', [
 dict(q='Which service do the most other services depend on?',
      key='config-server (all 7 other services depend on it; discovery-server is next with 6)',
      how='docker-compose depends_on: config-server required by 7 services, discovery-server by 6; every module pom except config-server has spring-cloud-starter-config (truth/java-services-graph.json pom_roles, compose_depends_on).'),
 dict(q='Answer yes or no for each: (a) does api-gateway send requests to vets-service? (b) does customers-service send requests to visits-service?',
      key='(a) yes; (b) no',
      how='api-gateway application.yml routes lb://vets-service (line 22); no http:// or lb:// reference to visits-service in customers-service sources (truth/java-services-graph.json service_references_in_code_and_config).'),
 dict(q='Do any services call each other in a loop (A calls B and B calls back to A, directly or through others)? Name the services, or say none.',
      key='none (calls run one way: api-gateway -> customers, visits, vets, genai; genai-service -> vets-service; everything else is config/discovery lookup)',
      how='truth/java-services-graph.json: business calls api-gateway->{customers,visits,vets,genai}-service, genai-service->vets-service; no cross-module Java imports; graph is acyclic.'),
 dict(q='Name the services (the separately runnable parts) that make up this repository.',
      key='admin-server, api-gateway, config-server, customers-service, discovery-server, genai-service, vets-service, visits-service (8)',
      full_credit_rule='In full = at least 7 of the 8 named and no invented service. Names with or without the spring-petclinic- prefix both count.',
      how='ls: eight spring-petclinic-* folders; root pom.xml lists the same eight <module> entries.'),
 dict(q='How many other services does api-gateway send business requests to (not counting the config and discovery servers)?',
      key='4 (customers-service, visits-service, vets-service, genai-service)',
      how='api-gateway application.yml routes (4 lb:// uris) and Java clients CustomersServiceClient, VisitsServiceClient (truth/java-services-graph.json).'),
])
add('pagila', [
 dict(q='Which table is referenced by foreign keys from the most other tables?',
      key='film (referenced by film_actor, film_category, film_embedding, inventory: 4); address and store follow with 3 each',
      how='truth/pagila-schema-graph.json distinct_referencing_tables: film 4, address 3, store 3 (partitions folded into payment).'),
 dict(q='Answer yes or no for each: (a) does the rental table have a foreign key to inventory? (b) does the film table have a foreign key directly to actor?',
      key='(a) yes; (b) no (films link to actors only through film_actor)',
      how='pagila-schema.sql line 2989: rental_inventory_id_fkey REFERENCES public.inventory; film has foreign keys only to language (language_id, original_language_id) (lines 2805, 2813).'),
 dict(q='Do any tables reference each other in a loop through foreign keys? Name the tables, or say none.',
      key='none declared. (store.manager_staff_id points logically at staff and staff.store_id has a foreign key to store, but store.manager_staff_id has no foreign key constraint in this schema.)',
      accept_alt='A picture that draws a store<->staff loop from the manager_staff_id column also counts; any other loop does not.',
      how='truth/pagila-schema-graph.json fk_edges_partitions_folded is acyclic (DFS). grep manager_staff shows only the column, an index and a view join, no FOREIGN KEY.'),
 dict(q='Which tables are the link (join) tables that connect films to actors and films to categories?',
      key='film_actor and film_category',
      how='Tables whose only foreign keys point at film and actor / film and category: film_actor, film_category (pagila-schema.sql lines 2765-2789).'),
 dict(q='How many tables does the schema have, counting the monthly payment tables as one table (payment)?',
      key='16 (71 CREATE TABLE statements, of which 55 are monthly partitions of payment)',
      accept_alt='71 also counts only if the picture draws every partition as its own table and says so.',
      how='truth/pagila-schema-graph.json: create_table_total 71, partition_tables 55 (grep ATTACH PARTITION = 55), logical_table_count 16.'),
])
json.dump({'task': TASK, 'repos': {r: dict(path=v['path'], commit=v['commit'], task=f'{TASK} Repository: {v["path"]}') for r, v in repos.items()}}, open('tasks.json', 'w'), indent=1)
json.dump([dict(repo=r, scenario=f'{r}-structure', audience='developer', questions=Q[r]) for r in repos], open('questions-only.json', 'w'), indent=1)
json.dump({r: dict(path=v['path'], commit=v['commit'], repo_files=v['files'], scope=v['scope'], raw_outputs=v['raw'], questions=K[r]) for r, v in repos.items()}, open('key.json', 'w'), indent=1)
print({r: len(Q[r]) for r in Q})
