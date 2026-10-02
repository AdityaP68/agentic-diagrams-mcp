---
name: dep-vetting
description: Compliance checklist before adding any dependency. Required for every new package.
---

Never run `npm install` in the repo without the owner's OK. Checklist (use the dep-vetter subagent):

1. Open-source license on the approved list (MIT, Apache-2.0, BSD, ISC); record it.
2. Exact version pin (`save-exact`), lockfile committed, installs with `--ignore-scripts`.
3. Install scripts: list `hasInstallScript` packages in the transitive tree; justify or reject.
4. Grep the production tree for network APIs (`fetch(`, `http`, `https`, `net.`, `dns`, `XMLHttpRequest`, `WebSocket`, telemetry, update checks) and record hits with file:line.
5. Size, maintainers, release activity, download sanity.
6. Empirical check: exercise the package under `scripts/no-network.cjs` (and `sandbox-exec (deny network*)` on macOS).
7. Record the result in `docs/adr/` or `docs/knowledge/dependencies.md` with GO/NO-GO.
