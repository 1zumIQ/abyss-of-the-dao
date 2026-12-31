# ADR: Use SWR for Workshop private client reads

> Status: Implemented on 2026-07-24 by `feat(workshop): migrate private data to SWR`
>
> Date: 2026-07-24
>
> Specification: [Workshop client data plane](../architecture/workshop-client-data-plane.md)
>
> Auth authority: [Capability-driven Auth](./2026-07-23-capability-driven-auth-flow.md)
>
> Ownership amendment, 2026-10-25: the [capability-package specification](../architecture/capability-package-boundaries.md) assigns shared browser integration to target `@daoyuan/workshop-client` and feature reads/commands to their complete capability owners. The SWR migration evidence remains valid; this target amendment does not claim those package extractions are implemented.

## Context

Dynamic Server Components read Dashboard/review/publication projections, while local mutations and transient publication polling refresh entire RSC trees. Existing typed clients, handlers, codecs, and services can provide precise reads, but lack a shared client cache/invalidation boundary. A local read layer must not own Cookie/DPoP, profile/RBAC, CAS, or domain state machines.

## Decision drivers

Migrate registered private pages together while preserving App Router, URLs, handlers, and shells. Reuse mature request caching/deduplication/revalidation without inventing a query framework. Keep authorization below SWR and fail closed on account/embed/role changes. Public Registry, Local Preview, and complex editor state retain ownership.

## Considered options

### 1. Keep dynamic RSC and full refresh

Rejected as the target: local polling/mutation reruns unrelated reads and Flight projections and cannot share precise keys/invalidation.

### 2. Implement fetch and polling in every page

Rejected: this duplicates loading/error/deduplication/stale-result/visibility/race handling.

### 3. Manage private read models with SWR

Accepted. SWR owns browser-safe projections, in-flight requests, and revalidation. Hooks use typed clients; request adapters own transport/auth. Every handler still checks current Auth/profile/RBAC; command clients retain mutation consistency.

### 4. Move all domain state into client queries

Rejected. Registry trust/generation, previews, binary transfer, autosave/conflicts, and server shells require different owners.

## Decision

1. Stable SWR v2 remains the read-cache mechanism. The target Workshop Client package owns feature-independent provider/transport/error and scope integration; feature packages own read keys, clients, hooks and invalidation and may consume its narrow entries. Workshop Client does not import feature implementations; App layouts supply feature children/actions/accessories and configuration. The neutral SWR mechanism does not select Auth, sessions, credentials or policy; the explicit scope bridge supplies lifecycle changes.
2. One migration covers authoring Dashboard, review queue, submission detail/sections, publication status, and all Administration reads.
3. Registered pages use static/light RSC shells for zone gates, metadata, routes, and layout; shells neither read private projections nor provide private `fallbackData`.
4. Hooks directly use typed API clients without per-resource port layers. Keys identify resources only. Auth changes must not require key/hook/cache/invalidation changes.
5. Authoring/review/publication reads use primary Cookie then embed Cookie fallback; handlers recheck actors/permissions. Cookie failure does not trigger DPoP.
6. `workshop.artifact-download.v1` separately permits primary Cookie, embed Cookie, then explicit DPoP consumer fallback. Capabilities/Blob bytes stay outside SWR. Do not add arbitrary-key DPoP fetchers or global fetch interception.
7. A thin `DataScopeBridge` maps the confirmed session key to a generic opaque `scopeKey`, which the data provider places around every resource key. A changed session rotates the scope without remounting the page; a same-account refresh keeps scope and cache. Until the browser's first session answer, the key the private layout verified from the request's cookie stands in. Feature keys never name the scope or the session, and the bridge is not a service/event bus.
8. Mutations retain command clients, CAS, mutation IDs, auditing, and unknown outcomes. Ordinary success precisely calls `mutate(key)`; `DraftMutationCoordinator` keeps editor mutation ownership. No generic optimistic/populateCache protocol.
9. Public Registry, Local Preview, and artifact bytes do not migrate. Draft Editor retains dynamic RSC bootstrap; its coordinator alone owns revision-bearing editable state.
10. Side-effect-free editor GET projections (validation status/findings, diff, resolution preview, read-only queries) may use revision/run-pinned SWR keys; revalidation never overwrites editable sections.
11. Globally enable focus/reconnect revalidation. Bounded intervals apply only to machine-driven Dashboard/publication/validation transients. Review/Admin do not poll; hidden/offline pages do not refresh. Deterministic 4xx/decode failures do not retry; network/503 failures retry at most twice.

Administration migration requires typed Card Manifest GET and unified server access-policy behavior between page loaders and API services. Handlers/Auth remain authoritative for auth and hidden resources; this ADR does not alter access policy. Accepted design is not by itself deployment evidence.

## Consequences

### Positive

Precise projections replace whole-page refresh; shared caches and enumerated invalidation reduce duplicated polling while embeds keep documents and memory state.

### Costs

SWR adds client bundle cost and key/scope/error/invalidation maintenance. Hard navigation waits for hydration/GET and needs complete skeleton/access UI. Editor bootstrap remains dynamic. A session change clears private cache. Account/role changes need browser regressions, and coordinated migration expands verification scope.

### Guardrails

Cache hits never bypass server auth/profile/RBAC. SWR modules neither import Auth facades nor select credentials or interpret `ConsumerPolicyId`. Do not persist private projections or put session keys, credentials/policy, DPoP material, or signed URLs in keys/logs/telemetry. Do not expand scope bridge ownership, attach DPoP to unregistered routes, overwrite dirty editor state, bypass CAS/generation/mutation IDs/unknown outcomes, alter Registry pins/local-memory boundaries, or omit focused/browser verification and deployment authorization.

## Decision log

| ID | Topic | Status | Decision |
| --- | --- | --- | --- |
| D-001 | DPoP scope | Accepted | Ordinary reads use primary/embed Cookie; only artifact consumer falls back to DPoP. |
| D-002 | Initial private reads | Accepted | Static/light RSC shell; client SWR performs registered reads. |
| D-003 | Auth coupling | Accepted | Typed clients above request-owned Auth; SWR remains independent. |
| D-004 | Administration | Accepted | Include all five pages after policy parity and Card Manifest GET. |
| D-005 | Editor core | Accepted | RSC bootstrap plus coordinator-owned revision/dirty state. |
| D-006 | Editor derived reads | Accepted | Eligible read-only, revision/run-pinned projections; no editable writeback. |
| D-007 | Scope isolation | Accepted | Rotate an opaque key scope through the thin scope bridge. |
| D-008 | Refresh/retry | Accepted | Poll machine transients only; no continuous Review/Admin traffic. |
| D-009 | Mutation synchronization | Accepted | Precise ordinary mutation invalidation; editor coordinator remains owner. |
