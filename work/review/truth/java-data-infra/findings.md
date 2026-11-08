# W4 analyzer truth: Java types, SQL schema, infrastructure, git, OpenAPI, BPMN

Run 2026-11-09 through the real server (`review-driver.mjs`, `render: none`/`false`). Server `dist/` at branch head. Cases `cases.mjs`, `cases2.mjs`, `cases3.mjs`; raw IR and results in `out/`; reference scripts `ref_*.py`, comparers `cmp_*.py`.
Installed (only into `~/review-tools/py`): `javalang==0.13.0` (+ six). javalang cannot parse records (22 of 84 microservices files failed), so those use a regex reference (`cmp_java.py:fallback`); `cmp_assoc_file.py` is a second, file-level regex reference for field types.
Hand-check: every edge was compared by set (stronger than 30 picks); in addition 15+15 type edges were verified against source lines (`handcheck_types.txt`: 30/30 found with file:line).

## Headline

All six analyzers agree with their references almost exactly. Disagreements are four real defects (schema: one dropped column, one temporal-FK artefact; Helm: unreported placeholder names; infra folder: silent empty result) plus gaps in what is modelled (k8s traffic, Helm selectors, ServiceAccount, SQL views).

| case | nodes | edges | unresolved (by reason) | ms | agreement with reference |
|---|---|---|---|---|---|
| types petclinic | 58 | 46 | 8 nodes+9 edges `external-package` | 164 | types 49/49 (nesting named `Outer.Inner`); inheritance 16/16 + 1 nested; associations 29/29 |
| types microservices | 74 | 41 | 3 nodes: `external-package` 5, `not-found` 1 | 163 | types 69/69 (+1 JS `ApiError`); inheritance 6/6; associations 31 ours, 31 in ref (ref adds 19 same-name cross-service candidates that ours correctly does not link) |
| schema pagila | 75 | 40 | 0 (1 parse error not in unresolved) | 61 | tables 72/72 + 3 ours-only (film: sqlglot failed; 2 from temporal-setup file outside ref); cols 470/470; PK 0 mismatches; FK 37/37 + 3 |
| schema petclinic h2/pg/mysql | 7/7/7 | 5/5/5 | 0 | 44/38/42 | 100% tables, 24 cols, PK, 5 FK each |
| schema shop.sql | 18 | 25 | 0 | 41 | 100% (18 tables, 71 cols, 25 FK) |
| infra compose | 11 | 13 | 0 | 106 | 11/11 services, 13/13 depends_on |
| infra k8s (boutique) | 24 | 12 | 0 (11 ServiceAccount + 1 Kustomization "unsupported") | 72 | 12 Deployments, 12 Services, 12/12 selector edges; ref also lists 16 service-to-service env addresses: ours 0 |
| infra helm KSM | 7 | 3 | 1 `template-no-resources` | 79 | 5 of 7 labels are `{{…}}`; 12 resource kinds counted unsupported |
| infra helm boutique | 29 | 14 | 0 | 96 | 13/13 Deployments, 13/13 Services; 27 of 29 labels `{{…}}`; `unresolved: 0` |
| infra tf demo | 21 | 25 | 2 nodes + 2 edges `remote-module` | 63 | nodes 19/19, edges 23/23 |
| infra tf vpc (all modules) | 1908 | 2459 | 15 nodes+28 edges: `remote-module` 8, `unanalyzed-module` 35 | 168 | root module: nodes 479/480 (+`(module)` pseudo node), edges 927/930 (3 ref-only are reference artefacts: a comment, a description, hcl2 comment key) |
| infra ci axios root | 29 | 17 | 0 | 117 | jobs 21/21, needs 17/17 (workflow+job keyed) |
| infra ci folder | 0 | 0 | 0 | 90 | reference 21 jobs: ours 0 |
| git self (all refs, 200) | 190 | 195 | 0 | 1635 | commits 113/113, parent edges 118/118, 6 merges, 65 tags + 11 branches + HEAD all point to the right (peeled) commit |
| git flask (shallow) | 2 | 1 | 0 | 52 | 1 commit (clone is depth 1, no tags): flagged `truncated: [shallow]`; cannot test merges here |
| openapi shop | 52 | 50 | 1 node + 1 edge `remote-ref` | 136 | ops 24/24, schemas 27/27, schema refs 18/18, op-to-schema 28/28 |
| openapi notes | 7 | 5 | 0 | 44 | 5/5, 2/2, 1/1, 4/4 |
| bpmn approval | 22 | 25 | 0 | 62 | 21/21 flow nodes, 22/22 sequence, 1/1 message, 4 lanes, names equal; +2 `attached` edges (boundary to host) |
| bpmn leave | 6 | 5 | 0 | 47 | 6/6, 5/5 |

## Disagreement classes

### Ours wrong (real bugs)

1. **Schema drops a column and reports it only as a parse count.** `pagila-schema.sql:438` `film` table: column `fulltext tsvector NOT NULL` (line 452) is missing from the node (14 columns, 15 in source); the summary has `parseErrors.count: 1` (code `SQL_BAD_COLUMN_DEFINITION`), no warning in the result. Likely `fulltext` read as a keyword (MySQL FULLTEXT). `film` is the central Pagila table. Minimal fixture: `CREATE TABLE t (id int, fulltext tsvector NOT NULL);` expect 2 columns. Affects trust: an ER diagram silently lacks a column.
2. **Temporal foreign key (PG 18) columns.** `pagila-temporal-setup.sql:39` `FOREIGN KEY (film_id, PERIOD valid_at) REFERENCES film_price_history (film_id, PERIOD valid_at)` becomes columns `film_id,PERIOD` and refColumns `film_id,PERIOD` (keyword read as column, `valid_at` lost). Edge endpoints are right. Fixture: that one statement.
3. **Helm names not resolved, not reported.** KSM 5/7 and boutique 27/29 nodes are labelled `{{…}}` and node ids contain `__TPL_<hash>__`; `unresolved` is 0 for boutique and 1 for KSM (that one is an unrelated empty template). Defect already in Stage 2; confirmed on a second chart. Also `deployment.yaml` has `kind: StatefulSet` vs `Deployment` under `if autosharding`: ours silently picks Deployment. Fixture: one Deployment with `name: {{ .Values.x }}` expect unresolved reason `templated-name`.
4. **Helm Service to Deployment edge missing when selector is a helper include.** KSM `service.yaml:56-57` `{{- include "kube-state-metrics.selectorLabels" . }}`: Deployment and Service both exist but no `selects` edge (boutique gets 13/13 because selectors are inline). Not reported as unresolved either.
5. **CI folder gives an empty result without a warning** (confirmed): `.github/workflows` as root: 0 jobs, 8 files `unclassified`, success; reference 21 jobs.
6. **Java: JDK types in `extends` are inconsistent** (fixture `fx/java`): `interface Shape extends Comparable<Shape>, java.io.Serializable` yields two `unresolved: not-found` nodes, while `enum implements Runnable` gets `ext:jdk` `external-package`. `Comparable` (java.lang, no import) and a fully-qualified `java.io.Serializable` should be external, not "not found". In the microservices run the JS `class ApiError extends Error` is also `not-found` (JS builtin).

### Gaps in what is modelled (not wrong, but a reader will miss them)

- **k8s traffic:** 12 of 12 selector edges but 0 of 16 service-to-service dependencies expressed as env addresses (`checkoutservice` `PRODUCT_CATALOG_SERVICE_ADDR=productcatalogservice:3550` etc.); the Online Boutique picture is 12 disconnected pairs. `ServiceAccount` (11) only counted as unsupported; fixture shows `serviceAccountName` gives no edge. (Heuristic reference: host part of an env value equals a Service name.)
- Compose: `environment` hostnames (`DB_HOST: db`) give no edge (defensible); `build`-only services have no image attr.
- SQL: views (7 in pagila) and partition attachments (55 `ALTER TABLE ATTACH`) are counted unsupported, so the 48 payment partitions appear as unattached tables with no edge to `payment`. Unqualified names inside a file with `public.` tables get different ids (`table:film_price_history` vs `table:public.film`): the FK still resolves.
- OpenAPI/BPMN: nothing missing against the reference.

### Reference wrong / both defensible

- sqlglot parsed `CREATE TABLE public.film` as an opaque Command (it contains `GENERATED ... VIRTUAL`, tsvector): film is "ours-only" because the reference failed.
- javalang cannot parse records (reference had to be regex); same-name types across services make the regex reference over-link (19 ref-only associations), ours picks the same-package or imported type.
- Terraform: python-hcl2 keeps quotes in keys and a `__comments__` key; text in comments/descriptions (`var.azs`, `local.vpc_id`) produced 3 false reference edges.
- Ours counts `Outer.Inner` label for nested Java types (reference: simple name); `abstract` kind for abstract classes (reference: class); `declaredKind: record` with kind `class` (both defensible). BPMN `attached` edges and Java inner-class associations are extra, defensible.

## Other observations

- `unresolved.byReason` in the summary adds node and edge counts together (fixture: 1 missing service shows `undefined-service: 2`); reads as double.
- Fixture behaviour is good for infra: undefined services, PVC, Secret, selectors that match nothing, missing `needs` jobs and reusable workflows not analyzed are all reported with a reason (`fx/`).
- Git ran 1.6 s for 113 commits; terraform-aws-vpc (1908 nodes, 2459 edges) 168 ms.
- Not tested: real `terraform graph`/`helm template` (not installed), Java inheritance through generics bounds/anonymous classes beyond the fixture, git on a repo with many merges/annotated tags (self has 6 merges, tags lightweight or peeled correctly), `analyze_git` on flask beyond one commit.

## Confidence

High for compose, Terraform, CI, git, OpenAPI, BPMN, schema column/PK/FK (set-for-set agreement on every IR). Medium for Java (regex reference for records; no enum or annotation in the two corpus repos, only the 6-file fixture). Medium for Helm (text reference only).
