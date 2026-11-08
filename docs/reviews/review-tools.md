# Review tools and corpus (Phase 2 of the product review)

Research-only setup for W4 (analyzer truth), W7 (scale) and W13h (comprehension). **Nothing here is a product dependency**: everything lives outside the repository, the server and its tests never use it, and the zero-network rule for the product is unchanged. Owner approval: `docs/plans/product-review.md` section 9, answers of 2026-11-09.

## Where things are

| what                             | where                                                                    |
| -------------------------------- | ------------------------------------------------------------------------ |
| Node reference tools             | `~/review-tools/node/` (own `package.json` and lockfile)                 |
| Python reference tools           | `~/review-tools/py/` (uv virtual env, Python 3.12)                       |
| Corpus, Phase 1 clones           | `~/trial-repos/<name>/`                                                  |
| Corpus, Phase 2 clones           | `~/trial-repos/review/<name>/` (shallow, depth 1)                        |
| Review driver (stdio MCP client) | `work/review/tools/review-driver.mjs` in this repo                       |
| Raw outputs per workstream       | `work/review/truth/`, `work/review/scale/`, `work/review/comprehension/` |

## Installed tools (2026-11-09)

| tool               | version                          | installed with                                          | used for                                          |
| ------------------ | -------------------------------- | ------------------------------------------------------- | ------------------------------------------------- |
| madge              | 8.0.0                            | `npm install --ignore-scripts` in `~/review-tools/node` | JS and TS import graph reference                  |
| dependency-cruiser | 16.10.4                          | same                                                    | JS and TS import graph reference                  |
| typescript         | 5.9.3                            | same                                                    | TS compiler API oracle (references, types)        |
| pydeps             | 3.0.9                            | `uv pip install` into `~/review-tools/py`               | Python import graph reference                     |
| grimp              | 3.19                             | same                                                    | Python import graph reference (exact, per module) |
| import-linter      | 2.16                             | same                                                    | Python layer rule reference                       |
| pyan3              | 2.9.0                            | same                                                    | Python call graph reference                       |
| code2flow          | 2.5.1                            | same                                                    | Python and JS call graph reference                |
| pylint (pyreverse) | 4.1.3                            | same                                                    | Python class diagram reference                    |
| sqlglot            | 30.30.0                          | same                                                    | SQL DDL parsing: tables, columns, keys            |
| pyyaml             | 6.0.3                            | same                                                    | compose, Kubernetes, CI YAML reference            |
| python-hcl2        | 8.1.4                            | same                                                    | Terraform HCL reference (resource references)     |
| javalang           | 0.13.0                           | same                                                    | Java source parser (types, extends, fields)       |
| jdeps, javap       | JDK 26 (Zulu, already installed) | none                                                    | Java dependency reference (needs class files)     |
| git                | system                           | none                                                    | `git log --graph` reference for `analyze_git`     |

**Not installed:** the `terraform` and `helm` binaries (direct binary downloads were declined in the session). Terraform is compared against references parsed from the HCL with python-hcl2, Helm against the chart templates read as text (object kinds and file names), not against `terraform graph` or `helm template`. kompose, inframap, tbls and SchemaSpy are not installed (no package-manager route without a binary download or a live database).

Reproduce:

```bash
mkdir -p ~/review-tools/node && cd ~/review-tools/node && npm init -y && npm install --ignore-scripts madge@8 dependency-cruiser@16 typescript@5
```

```bash
cd ~/review-tools && uv venv --python 3.12 py && uv pip install --python py/bin/python pydeps grimp pyan3 code2flow pylint import-linter sqlglot pyyaml python-hcl2
```

Remove after the review: `rm -rf ~/review-tools ~/trial-repos/review`.

## Corpus (pinned commits)

| repository                                      | commit     | files | language or kind                            | used by                  |
| ----------------------------------------------- | ---------- | ----- | ------------------------------------------- | ------------------------ |
| axios/axios                                     | `1a94bdbd` | 493   | JS                                          | W4 imports, calls        |
| pallets/flask                                   | `d086db85` | 236   | Python                                      | W4 imports, calls, types |
| GoogleCloudPlatform/microservices-demo          | `38e7348e` | 364   | Kubernetes, Helm, Terraform, many languages | W4 infra                 |
| spring-projects/spring-petclinic                | `500158f7` | 132   | Java, SQL, compose                          | W4 types, schema, infra  |
| this repository (copy in `~/trial-repos/self`)  | `1bc0c2a1` | 643   | TS                                          | W4 imports, calls, types |
| expressjs/express                               | `43fca52d` | 216   | JS                                          | W4 imports, calls        |
| fastapi/fastapi                                 | `ba47d6d7` | 3,239 | Python (plus docs)                          | W4 imports, W7           |
| django/djangoproject.com                        | `ae515e60` | 677   | Python, Django models                       | W4 imports, types        |
| nestjs/nest                                     | `afc6bd53` | 2,755 | TS                                          | W4 imports, W7           |
| terraform-aws-modules/terraform-aws-vpc         | `b3abd6df` | 111   | Terraform                                   | W4 infra                 |
| prometheus-community/helm-charts                | `052f5f8c` | 1,224 | Helm                                        | W4 infra                 |
| devrimgunduz/pagila                             | `6ea53f81` | 19    | Postgres schema                             | W4 schema                |
| spring-petclinic/spring-petclinic-microservices | `e8b747ab` | 200   | Java services, compose                      | W4 infra, types          |

W7 adds generated repositories of 10, 1,000, 10,000 and about 50,000 files (written by a script under `work/review/scale/`, not committed).

## How our tools are run

Every call goes through the real server over stdio with `work/review/tools/review-driver.mjs` (usage in its first lines), the same way an agent would call it: `preview: false`, flat output layout, read roots = this repository plus `~/trial-repos`. The server is the built `dist/` at the branch head (`npm run build` first if `src/` changed; it has not during the review).
