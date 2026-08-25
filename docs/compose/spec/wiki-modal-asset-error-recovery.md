---
feature: wiki-modal-asset-error-recovery
status: in-progress
updated: 2026-08-25
branch: preview-cf
---

# Wiki Modal Asset Error Recovery

## Report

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
- [ ] T3: Verify and independently review the focused delivery — acceptance: focused Wiki tests, typecheck, lint, and diff checks pass, and a fresh reviewer finds no critical issue in spec compliance, correctness, or codebase consistency (covers: S2, S3; depends: T1, T2)
