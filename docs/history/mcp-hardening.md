# MCP hardening (branch mcp-hardening), 2026-11-07

Source: audit `audits/2026-11-07/REVIEW.md` and `WORKFLOW.md`. Each task: failing test first, fix, targeted tests, learning document in `audits/2026-11-07/changes/`, independent Opus review, findings fixed with tests.

| Task                      | Tag                                       | What                                                        |
| ------------------------- | ----------------------------------------- | ----------------------------------------------------------- |
| 2 URL redaction           | `url-redaction`                           | query allowlist, userinfo, fragments, params, opaque tokens |
| 1 output confinement      | `output-confinement`                      | output dir fixed at start, ancestor swap fails closed       |
| 1b secret anchor          | `secret-anchor`                           | secret rules judged from the config directory too           |
| 3, 4 parse waiters, evals | `parse-waiters`, `parse-waiters-reviewed` | waiters leave the queue; eval failures exit 1               |
| 5 clean packaging         | `clean-packaging`                         | clean build, dist equals the manifest of src                |
| 6 release checks          | `release-checks`                          | `npm run release:check`, unmeasured gates named             |
| 7 catalog metadata        | `catalog-metadata`                        | no Vega engine, real caps, versions agree                   |
| 8 export pruning          | `export-pruning`                          | guard test; nothing needed removing                         |
| review of 5 to 8          | `release-tasks-reviewed`                  | fixes from the second review                                |

Owner items: install coverage and mutation tools (dep-vetting), mutation scope for analyzers, CI, Linux network run, stale branches `harness-lanes` and `cleanup-followups`, parked docs-pilot items.
