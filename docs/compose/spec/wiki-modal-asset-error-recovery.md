---
feature: wiki-modal-asset-error-recovery
status: delivered
updated: 2026-08-25
branch: preview-cf
commits: 8f03b868a8fe997919321ac9fba039382ce9f636..31790e84b659b5ed13b58daaf9b8eb177e544019
---

# Wiki Modal Asset Error Recovery

## Report

**What was built** — A confirmed static modal asset failure with
`kind: "http"` and `status: 404` now sends the explicit retry action through
the current App Router route. The refreshed RSC payload can supply current
content-addressed character and links references, while every other failure
continues to retry both existing resources directly.

Character and links failures now emit independent structured browser
diagnostics containing only a stable code, resource type, Catalog version,
error kind, status, and validated public hashed pathname. The record excludes
raw errors, messages, bodies, protocol values, search, session, and user data.

**Verification** — `pnpm --filter @daoyuan/wiki exec vitest run
src/modules/catalog/modal/character/ModalCharacterRouteView.test.tsx
src/modules/catalog/client-data/client/http.test.ts` passed 2 files and 10
tests. `pnpm --filter @daoyuan/wiki typecheck`, `pnpm --filter @daoyuan/wiki
lint`, and `git diff --check` passed. The pre-commit affected gate passed all
24 tasks, including module-boundary validation and the Wiki suite with 237
passed files and 1,587 passed tests. A fresh independent review of the recorded
commit range found no critical or non-critical actionable issue across spec
compliance, correctness, privacy, codebase consistency, or test coverage.

**Journey log**

- The existing typed request error already preserved HTTP kind and status, so
  recovery does not parse messages or add a second error model.
- The regression test first reproduced both missing behaviors: a 404 retried
  dead asset keys and no structured diagnostic was emitted.
- Next App Router `refresh()` is the narrow current-route/RSC recovery
  primitive and keeps navigation ownership out of the generic modal session.
- Focused lint caught an internal deep import; exporting the small hook through
  the existing client-data entry restored the repository boundary.
- Production deployment and a live cross-version 404 exercise remain outside
  this delivery; no remote state was changed.

## [S1] Problem

The character detail modal collapses every static Catalog asset failure into the
same retry surface. When a content-addressed character or links asset returns a
confirmed HTTP 404, retrying the same immutable URL cannot recover a page that
holds a stale route payload. The boundary also discards the safe request
metadata needed to distinguish a missing asset from network, HTTP, decode, or
identity failures.

## [S2] Design

Keep recovery local to the character modal asset boundary. A failure is treated
as a stale asset reference only when its typed `WikiCatalogDataError` has
`kind: "http"` and `status: 404`. A user retry in that state refreshes the
current App Router route so the client requests and merges a fresh RSC payload;
it does not mutate either dead asset key. Every other failure keeps the existing
explicit resource retry, which reloads the character and links resources
together. Recovery remains user initiated and does not add automatic reloads,
timers, historical readers, or a second navigation state machine.

Report each failed character and links resource independently from the client
data boundary. The structured browser diagnostic contains only a stable code,
resource type, Catalog version, error kind, HTTP status, and public
content-addressed pathname. It excludes response bodies, raw protocol values,
search state, session data, user data, and full error messages. Reporting is
deduplicated for the same error object while its mounted consumer remains
active and does not determine recovery behavior.

Regression coverage proves the observable retry split and the complete safe
diagnostic record. Exact 404 failures refresh the current route without
mutating stale keys; non-404 failures retain the existing two-resource retry;
character and links failures retain their own resource identity.

## [S3] Out of Scope

This change does not retain prior asset generations, add cross-release closure
verification, change immutable cache policy, migrate schemas, add compatibility
readers, alter the asset generator, change Cloudflare configuration, introduce
an external telemetry service, deploy, purge, or mutate remote state.

## Tasks

- [x] T1: Lock the recovery split with user-observable regression coverage — acceptance: a confirmed asset 404 refreshes the current route without retrying stale asset keys, while other failures still retry both resources (covers: S2)
- [x] T2: Preserve structured safe asset failure diagnostics — acceptance: character and links failures emit their resource type, version, status, kind, and public hashed pathname without response, session, search, or user content (covers: S2)
- [x] T3: Verify and independently review the focused delivery — acceptance: focused Wiki tests, typecheck, lint, and diff checks pass, and a fresh reviewer finds no critical issue in spec compliance, correctness, or codebase consistency (covers: S2, S3; depends: T1, T2)
