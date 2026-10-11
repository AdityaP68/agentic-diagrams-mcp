# Plan: from this repository to use at scale in a company (owner request, 2026-10-12)

Written from the repository's own evidence (`docs/evidence/`, `docs/trials/`), not from hope. "Done" below means a command or a document proves it; everything else is listed as missing.

## Where it stands, by gate

| Gate                          | Status      | Evidence                                                                                                                                                                                                              | Missing                                                                                                                                                                                                                |
| ----------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Security and privacy       | Mostly met  | Zero network proven four ways (guard, macOS OS-level denial, capture, static grep); read-only sandbox with symlink and traversal checks; threat model, SBOM, licenses, vetted pinned dependencies; records stay local | The Linux OS-level network run (`npm run net:linux`); an independent security review by someone other than the author; signed or provenance-attested release artifacts                                                 |
| 2. Value (does it pay)        | Partly      | SDLC trial, 84 runs: no over-triggering, neutral cost and quality on plain questions, one clear quality win (import cycles), tools worked when asked                                                                  | Large-graph and picture-quality results (new tasks exist, not yet run); a human rating of readability; the eval pass rates (`npm run evals`); more than one model and one repetition                                   |
| 3. Reliability                | Strong      | About 3,000 tests, deadlines and limits on every path, bounded pool, deterministic output, hostile-input tests, clean-clone run                                                                                       | Coverage and mutation numbers (tools not installed); performance numbers from machines other than one Apple M1; a record of real failures (the failure record and usage report now exist; there is no data yet)        |
| 4. Distribution and operation | Not started | Plugin packs from a local path (`npm run plugin:pack`); config file and `DIAGRAM_MCP_*` environment overrides; opt-in line style                                                                                      | CI (there is none), versioned releases (version is 0.0.0, private), an internal package or plugin marketplace, managed configuration for read roots and output folder, Node 24 on developer machines, Windows evidence |
| 5. Supportability             | Partly      | Usage report, per-day record, evidence pack, rules and lessons                                                                                                                                                        | Milestone-coded names (`docs/plans/naming-cleanup.md`), an install and troubleshooting guide for people who did not build it, an owner and an issue route, a rollback path                                             |
| 6. Hosts                      | Claude only | Works as a Claude Code plugin and as a plain MCP stdio server                                                                                                                                                         | Copilot and Codex support (deliberately last), tool-definition cost on those hosts                                                                                                                                     |

## The path

1. **Now (this repository).** Explicit-use policy, fewer retries, failure record and usage report (`docs/plans/explicit-use.md`). Re-run the trial in condition C including the two large-graph tasks; rate a handful of pictures by hand. Decide with numbers whether the value case holds before spending on rollout.
2. **Pilot, 5 to 10 developers, 3 to 4 weeks.** Needs: CI running `npm run test:full` on Linux and macOS; a tagged, versioned release; an install guide; managed config (read roots = the user's repositories, output folder per user); a weekly `npm run usage:report`. Success looks like: failure rate under 5 percent and falling, retries recovered, no network or sandbox incident, extra cost per simple diagram under 2 cents, and the pilot users saying they would keep it.
3. **Team and department.** Needs: Linux and Windows evidence, signed releases with provenance, an independent security review, naming cleanup done, coverage and mutation numbers, a support owner. Decide whether usage records are aggregated centrally (they are counts only today and stay on each machine: aggregating them is a privacy decision for the company, not a technical one).
4. **Other hosts.** Copilot and Codex adapters after the Claude path is proven; measure tool-definition cost per host first.

## Decisions the owner has to make

- Who owns it after the pilot, and where the code lives (internal repository, license file, release process).
- Whether the company allows a plugin that needs Node 24 on developer machines, or wants a single packaged binary (not planned: the "no heavyweight binaries" constraint stands until someone asks).
- Whether usage records may be collected centrally, and in what form.
- The pilot group and its success numbers above.

## What this plan does not claim

No claim about readability, adoption or savings beyond the trial's measured, small, single-model samples. The numbers in step 2 are targets, not results.
