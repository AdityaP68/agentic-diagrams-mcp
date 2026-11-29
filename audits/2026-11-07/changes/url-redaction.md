# Task 2: URL secrets stay out of graph artifacts (audit F2)

## Problem and invariant

Synthetic `?token=...` values reached ids, labels and attributes of OpenAPI and Terraform graphs (audit probes, `audits/2026-11-07/security/REPORT.md`). Invariant: no query pair outside a short allowlist, no fragment (other than a plain JSON pointer), no path parameter and no opaque signed-URL path segment appears in any id, label, attribute or tool result.

## Before (captured before the edit)

`redactUrl` (`src/m7a/text.ts`) was `s.replace(/(:\/\/)[^/\s@]*@/g, '$1')`: userinfo only. New end-to-end tests (`test/security/url-redaction.e2e.test.ts`, real server over stdio, real analyzers, published IR) run against that code failed with `expected '{"content":...' not to contain 'SECRET123'` for OpenAPI refs and for Terraform module sources. A third test showed a leak the audit did not list: Compose `build:` (string, or `context:`) was copied raw into the `build` attribute (`src/infra/compose.ts`), so a git-URL build context with `?token=` leaked too.

## Design decision

Owner chose an allowlist (option B) over dropping the whole query. One function decides: userinfo removed; fragment kept only if it is a plain JSON pointer (`#/components/schemas/Pet`, needed for OpenAPI refs); `;params` removed; path segments of 24+ `[A-Za-z0-9_-]` characters containing both a digit and a letter replaced by `…` (only in `scheme://` URLs); query pairs kept only for keys `ref version v rev tag branch depth subdir format` (decoded, lowercased) with a value of at most 64 plain characters `[A-Za-z0-9._/-]`; any dropped pair leaves one `…` marker, which is stable when redacted again. Rejected: dropping every query (loses harmless structure such as `?ref=v1.2`; owner preferred to keep it).
Tradeoff accepted: a secret placed under an allowed key with a short plain value is kept. The allowlist stays small and changes only with a test.

## After

Same inputs: no secret string in any result or IR. Unit tests (`test/security/url-redaction.test.ts`) cover unknown keys, encoded and mixed-case keys, repeated keys, long and encoded values under allowed keys, fragments, params, opaque segments, ordinary paths, idempotence. Compose fixed by routing the build context through `redactUrl` and `clean`.

## Verification and limits

`test/security/url-redaction*.test.ts` 15 tests, `test/m7a` 264 tests (all pass), typecheck, eslint, prettier clean. Not covered: names that are not URLs (a git branch name may contain `#`, `=`, `@` and a secret: `src/gitlog/repo.ts` REF_NAME) and secrets in free text. No golden changed. The full `npm run check` runs once at the end of the round.

## Design practice learned

Redact at the single function every id and label passes through, and prove it with a test that goes through the real server to the published file, not with a helper test alone; then grep every field that can hold a URL, because the audit's list of two analyzers was incomplete (found Compose).

## Independent review and what changed

- **M1 (fixed):** a dropped fragment now leaves `#…`, local `$ref` pointers (`#/…`) in OpenAPI are kept whole (no secret in a local pointer), and a redacted remote ref whose result contains `…` gets a short hash in its id, so different refs never merge into one empty node.
- **M2 (fixed):** path and fragment segments are masked part by part (split on `.`): random base62/base64url runs of 24+ with mixed case and a digit, 32+ hex, and JWT parts (`eyJ…`). Plain names such as `release-notes-for-version-2.3.4.zip` stay (test).
- **L1 (fixed):** userinfo removal now runs to the last `@` before the first `/`, `\`, `?` or `#`, covers `//user:pass@host` and `:\\`, and is idempotent.
- **L2 (fixed):** `;params` and `&k=v` runs inside a path are removed also for inputs without `://` (`git@host:org/repo.git;token=…`).
- Tradeoff recorded: a secret that is short, lowercase and contains no digit mix, in a path segment, is not recognised; only the structure rules above can catch it.

## Merge review (Opus, whole branch)

- L1 (fixed): OpenAPI refs starting with `#` skipped `redactUrl`, so `#/components/schemas/X?token=SECRET` reached the label and id. All refs now go through `redactUrl` (plain pointers are unchanged); regression test in `url-redaction.e2e.test.ts`.
