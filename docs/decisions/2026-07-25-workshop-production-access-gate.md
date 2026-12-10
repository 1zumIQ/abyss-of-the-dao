# ADR: Gate Workshop beta access with Vercel Flags

> Status: Accepted historical; provider/environment scope amended 2026-08-10.
>
> Date: 2026-07-25
>
> Specification: [Access gate](../architecture/workshop-production-access-gate.md)
>
> Deployment authority: [Monorepo](./2026-07-16-monorepo-turborepo-multi-zone.md)
>
> Auth authority: [Discord Auth](../architecture/discord-auth-spec.md)
>
> 2026-09-11 amendment: Cloudflare Production permits all valid Discord sessions. Read-only verification found default `on=true` with no account targeting. Historical allowlists/default denial below do not describe current online access; see [current state/evidence](../architecture/workshop-production-access-gate.md#0-current-control-plane-evidence).
>
> 2026-08-10 amendment: Both Preview and Production are gated; Vercel uses Vercel Flags, Cloudflare uses native Flagship, both targeting verified raw Discord IDs. Current authority is the specification and [access gate architecture](../architecture/workshop-production-access-gate.md).
>
> [Monitoring layering](./2026-07-28-workshop-monitoring-layering.md) later exempted exact anonymous `GET|HEAD /workshop/api/registry/packages` as L1 availability reading; other Registry methods/paths retained their gates.

## Context

Originally, zone enablement, automatic Production deployment, and product access were separate gates. On 2026-07-25 Wiki had a READY Production but no Workshop rewrite/origin, Workshop had Preview with main builds cancelled, Flags was not configured, and the verified upstream domain already existed. Team-shared encrypted session secret/Auth origin already linked Wiki and Workshop; project-level env listings could not disprove this, and rotation was unnecessary. Wiki rolling release could be forced via canary parameters even at 0%, so rollout was not authorization.

A build flag cannot instantly manage a beta cohort. Profile bootstrap happens on first durable write, and RBAC describes high-risk powers rather than product admission. The original requirement was same-domain Production beta with the existing shell/settings/login, preparing UI for anonymous users, and denial for logged-in users outside the cohort. Current open-access/provider scope follows the amendments.

## Decision drivers

Keep the gate small/removable, dynamically configurable, independent of databases/profile/RBAC, based only on verified server sessions, preserving UI/Auth lifecycle with explicit fail-closed provider behavior. Do not expand this into content DRM/private-storage work.

## Considered options

### 1. Keep Production deployments prohibited

Rejected for the original beta goal: selected users needed real Production routing/Cookie/Registry/authoring/admin acceptance.

### 2. Store an HMAC allowlist in environment variables

Rejected: changes require deployment and operators cannot derive identifiers without Production secret access.

### 3. Reuse profiles or RBAC for admission

Rejected: creates bootstrap cycles and incorrectly couples beta eligibility with high-risk roles.

### 4. Target verified Discord IDs through Vercel Flags

Accepted historically. Server session subjects form `user.id`; direct targets allow selected users. Raw Discord IDs in provider targeting are an explicit narrow privacy exception; they never enter client DTO/HTML/RSC/URL/browser storage/app logs/analytics/errors/Workshop database.

## Decision

Amendments above own current scope and provider behavior.

1. Only `readVerifiedAuthSession` supplies `{ user: { id: verifiedDiscordSubject } }`; bodies/query/headers/profiles cannot override it.
2. Admission grants no roles/ownership/CAS privileges; existing profile/RBAC remains authoritative.
3. Keep root layout/Auth provider/Shell/Header/settings. Preparing and denied bodies use localized copy; settings keeps login/logout/account switching.
4. Evaluate every protected server request with no client polling/WebSocket/kickout/application admission cache. Loaded browser content is not remotely erased. Accept SDK last-known/build-time configuration during control-plane interruption; next-request evaluation does not guarantee immediate revocation.
5. Centralize in one small server-only policy, Proxy, and denied component. Verify session before Flags, rewrite rejected pages internally preserving URL/layout, and forward no forgeable verified-user header. No per-page duplication/entitlement framework/schema changes.
6. Missing provider configuration, initialization failure, or unavailable/throwing evaluation fails closed: preparing pages and `503 private, no-store` APIs. No implicit credential fallback.
7. Rejected documents remain `200 private, no-store`; APIs return 401 without a session, 403 for denied sessions, 503 for provider failure.
8. Proxy covers user routes and exact discovery JSON, but handlers repeat Auth/profile/RBAC.
9. A small removable refresh bridge observes existing Auth terminal changes so denied documents refresh after settings login/logout/account switches. It creates no second Auth flow or client raw-subject contract.
10. Users manage targeting directly in the provider Dashboard. Raw IDs enter neither repository/env/commands/fixtures/conversation. Pre-release read-only checks verify flag/default/initial target without exposing IDs.

## Consequences

### Positive

Same-domain beta, live cohort changes, independent business authorization, preserved Auth/UI ownership, and concentrated retirement were possible without database additions.

### Costs

Provider/request cost and raw targeting persistence were accepted. Loaded pages persist after removal; the historical beta blocked Cookie-less DPoP.

### Guardrails

Flags never confer roles/ownership or replace handler authorization. Never rely on UI hiding, forward Proxy principals as substitute credentials, expose raw IDs, accept Toolbar/client overrides, change Blob/Registry/CDN ownership, add application caches beyond provider semantics, or mistake Accepted design for deployment evidence. Historical environment behavior must be read with later amendments.

## Decision log

| ID | Topic | Historical accepted decision |
| --- | --- | --- |
| D-019 | Target maintenance | User Dashboard; no raw IDs in repository/commands/chat. |
