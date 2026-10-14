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
> 2026-08-10 amendment: Both Preview and Production are gated; Vercel uses Vercel Flags, Cloudflare uses native Flagship, both targeting verified raw Discord IDs. Current authority is the specification and [Flagship design](../compose/spec/workshop-cloudflare-flagship-access.md).
>
> 2026-07-27 exception: Quality remediation disabled automatic `main` Production for Wiki/Workshop/Scripts, suspending the release sequence and D-013 until [quality gates](../architecture/workshop-quality-hardening.md) and fresh explicit authorization. Existing deployments were unaffected.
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

These are the original Vercel/Production decisions; amendments above own current scope and provider behavior.

1. Define server-only boolean `workshop-production-access` with `flags` and `@flags-sdk/vercel`, not obsolete `@vercel/flags`.
2. Only `readVerifiedAuthSession` supplies `{ user: { id: verifiedDiscordSubject } }`; bodies/query/headers/profiles cannot override it.
3. Original fallthrough was false with true direct targets; live target changes need no deployment.
4. Original scope was Production only; Development/Preview bypassed missing Flags. The 2026-08-10 amendment changes this scope.
5. Admission grants no roles/ownership/CAS privileges; existing profile/RBAC remains authoritative.
6. Keep root layout/Auth provider/Shell/Header/settings. Preparing and denied bodies use localized copy; settings keeps login/logout/account switching.
7. Gate user pages/APIs/Registry discovery, not framework assets/Cron/Workflow internals/public objects. Private `.dymod` retains independent Cookie/DPoP/capability authorization.
8. Evaluate every protected server request with no client polling/WebSocket/kickout/application admission cache. Loaded browser content is not remotely erased. Accept SDK last-known/build-time configuration during control-plane interruption; next-request evaluation does not guarantee immediate revocation.
9. Centralize in one small server-only policy, Proxy, and denied component. Verify session before Flags, rewrite rejected pages internally preserving URL/layout, and forward no forgeable verified-user header. No per-page duplication/entitlement framework/schema changes.
10. Stable public opening may retire the concentrated policy/components/matchers/tests/flag without domain-data migration.
11. Missing `FLAGS`, initialization failure, or unavailable/throwing evaluation fails closed: preparing pages and `503 private, no-store` APIs. No defaultValue or implicit credential fallback. Explicit nonempty FLAGS is required. SDK's still-evaluable historical/build configuration remains usable.
12. Original Production beta rejected Cookie-less DPoP because its pseudonymous subject cannot target raw IDs. Do not add raw claims/mappings or Wiki access to Workshop Flags. Original Preview/Development kept DPoP fallback; current scope follows the specification.
13. Rejected documents remain `200 private, no-store`; APIs return 401 without a session, 403 for denied sessions, 503 for provider failure.
14. Original gate ran only for `VERCEL_ENV === "production"`; Preview/Development/unset bypassed before session/provider reads, unsupported nonempty values failed closed, and zone flags still required exact true.
15. Proxy covers user routes and exact discovery JSON, but handlers repeat Auth/profile/RBAC. Browser `/workshop/api/assets/uploads` accepts only `blob.generate-client-token` and then existing mutation checks.
16. Evaluate with explicit entity and a minimal Cookie-free Request, rejecting Toolbar `vercel-flag-overrides`. No discovery endpoint/browser FLAGS_SECRET/per-value reporting; logs use fixed failure categories only.
17. A small removable refresh bridge observes existing Auth terminal changes so denied documents refresh after settings login/logout/account switches. It creates no second Auth flow or client raw-subject contract.
18. Separate exact machine `/workshop/api/internal/blob/upload-completed` for `blob.upload-completed`; explicitly set callbackUrl separately from browser handleUploadUrl. Exempt only this exact path, never all internal routes. Maintenance keeps its Cron/Bearer classification.
19. Each route uses strict Zod event validation while forwarding the validated original object/property order to Blob. Callback reads no Cookie/Flags. Adapter verifies raw-JSON `x-vercel-signature` using the private token before idempotent `recordUploadCallback`; header presence alone is insufficient.
20. Previously authorized uploads may complete signed callbacks after target removal. They issue no new user capability; normalize/attach/subsequent user requests re-evaluate admission.
21. Users manage targeting directly in the provider Dashboard. Raw IDs enter neither repository/env/commands/fixtures/conversation. Pre-release read-only checks verify flag/default/initial target without exposing IDs.

The original one-push release sequence verified the existing HTTPS upstream/shared env links, configured flag/targets/FLAGS and Wiki origin/enablement, restored the authorized Workshop main trigger, and created one deployment per project. Wiki stayed at rolling-release 0% while Workshop reached READY and passed upstream/fail-closed/callback checks; then the same rollout advanced to 100% without rebuilding. Forced canaries must be safe from inception. Anonymous/allowed/denied real sessions were acceptance cases; failure kept/cancelled rollout, and rollback restored Wiki independently. No extra orchestration/release command was introduced. This historical sequence is not present authorization to push/deploy.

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
| D-001 | Denied UI | Preserve shell/settings; localized preparing/denied content. |
| D-002 | Cohort updates | Provider Flags without deployment. |
| D-003 | Identity | Explicit raw-ID targeting privacy exception. |
| D-004 | Roles | No RBAC changes. |
| D-005 | Public objects | Outside minimal product gate. |
| D-006 | Loaded pages | No kickout; re-evaluate requests under provider freshness. |
| D-007 | Scope | Small centralized removable implementation. |
| D-008 | Provider failure | Fail closed, preparing/503 no-store. |
| D-009 | Cookie-less DPoP | Historical beta denial without identity expansion. |
| D-010 | Rejection protocol | Document 200; API 401/403; no-store. |
| D-011 | Non-Production | Original bypass, later scope amended. |
| D-012 | Release order | One push, Wiki 0% until Workshop READY, same rollout. |
| D-013 | Automatic deployments | Original same-push GitHub triggers; quality exception suspended them. |
| D-014 | Placement | Central Proxy plus independent handler Auth. |
| D-015 | Provider fallback | Accept standard last-known/build configuration. |
| D-016 | Upload callback | Separate exact provider-signed machine route. |
| D-017 | Shared Auth env | Already encrypted and linked to both projects. |
| D-018 | Upstream domain | Already bound and provider-verified. |
| D-019 | Target maintenance | User Dashboard; no raw IDs in repository/commands/chat. |
