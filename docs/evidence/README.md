# Evidence pack (InfoSec)

Start with `exit-criteria.md` (status of every exit criterion, with the command that proves or measures it), then `threat-model.md` and `network-denial.md`.

| File               | What it is                                                                           | How it is produced                   |
| ------------------ | ------------------------------------------------------------------------------------ | ------------------------------------ |
| exit-criteria.md   | status of brief 9.7, MET / NOT MEASURED / NOT RUN with commands                      | hand-written                         |
| threat-model.md    | one page: file access, subprocesses, output directory, network, supply chain, plugin | hand-written                         |
| known-limits.md    | what is not supported and the honest limits of what is                               | hand-written                         |
| network-denial.md  | the layers of the network proof and the module-load trace                            | generated (`npm run evidence`)       |
| static-grep.md     | network and process APIs mentioned in production packages and our sources            | generated                            |
| sbom.cdx.json      | CycloneDX SBOM of the production tree (no timestamp, no random id)                   | generated (`npm sbom`, offline)      |
| dependencies.md    | pinned production packages with versions, licenses, integrity, install-script flag   | generated from the lockfile          |
| licenses.md        | license report grouped by license                                                    | generated                            |
| error-classes.md   | what each error code means, who owns it, and how server faults are measured          | hand-written                         |
| reviews.md         | independent review log per milestone                                                 | hand-written                         |
| dogfood.md         | the tool analyzing itself: findings                                                  | hand-written, backed by test/dogfood |
| perf-baseline.json | performance baseline per machine (`npm run perf`)                                    | `npm run perf -- --update-baseline`  |

Checks: `npm run evidence:check` (generated files are current), `npm run net:capture`, `npm run perf`, `npm run clean-clone`, and the test files test/m10, test/fuzz, test/dogfood, test/harness.
