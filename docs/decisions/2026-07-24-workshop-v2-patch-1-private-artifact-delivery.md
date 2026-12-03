# ADR: Deliver private .dymod artifacts through short-lived signed URLs

> Status: Accepted
>
> Date: 2026-07-24
>
> Specification: [Private artifact delivery](../architecture/workshop-v2-patch-1-private-artifact-delivery.md)
>
> Parent decision: [Tavern V2 integration](./2026-07-23-workshop-tavern-integration-v2.md)
>
> Platform amendment, 2026-08-14: Vercel Blob/private-access and project-edge details below describe the historical Vercel implementation. Cloudflare completed delivery using environment-isolated R2 buckets and exact-object presigned capabilities; see [migration](./2026-07-30-workshop-vinext-cloudflare.md) and [runtime specification](../architecture/workshop-cloudflare-runtime.md), sections 5.4/16.
>
> Product amendment, 2026-09-17: Decision 19's unchanged default sort is historical. The directory now exposes client-side `sort=latest|random|downloads`, defaulting to random. Three query APIs, no separate ranking page, and no hidden popularity score remain the contract; see [content platform](../architecture/workshop-content-platform.md), section 7.
>
> Cloudflare amendment, 2026-12-01. For decision 18, a pre-write Beijing-day mismatch allows one count attempt with Redis's day under the original deadline. For decision 20, each request owns its Redis read on a cache miss. Requests may share fresh, settled snapshots in isolate memory and the Runtime Cache.

## Context

V1 published Registry, ReleaseDocument, images, and `.dymod` to public storage. Adding login before redirect cannot protect known immutable public URLs. V2 requires logged-in artifact downloads while keeping catalog/README/images/local solving anonymous. This is access separation, without DRM against users redistributing downloaded content.

## Decision drivers

Enforce access at storage; preserve anonymous presentation, hashes/signatures/final controller validation; keep fetching in iframe and credentials out of Tavern; reuse existing consumer Auth; physically isolate environments; use maintained provider signing capabilities rather than custom protocols. Download counts measure capability issuance, not installation/use.

## Considered options

### 1. Return existing public URLs after login

Rejected: known URLs/cache/hotlinks remain anonymously readable.

### 2. Proxy complete artifact streams through Workshop

Rejected as default: duplicates provider delivery/Range/retry/CDN and adds runtime bandwidth/duration without a per-chunk session requirement.

### 3. Issue short-lived exact private URLs after login

Accepted: server verifies Auth/installability and delegates exact-path GET with absolute expiry. Canonical GET returns a versioned 200 envelope; browser performs a separate credential-free Blob request; controller receives verified bytes only.

### 4. Add DRM, device binding, or per-user encryption

Rejected: user-controlled Tavern ultimately needs plaintext; these exceed the agreed threat model without preventing redistribution.

## Decision

1. Descriptors, Index, ReleaseDocument, README, and images remain public/anonymous.
2. Official `.dymod` lives only in the environment's private store, without an anonymously readable official public copy.
3. Canonical install GET checks an allowed session and current exact-release installability, then returns a dedicated 200 capability envelope. Never return Location/cross-origin 3xx; Blob GET is separate and credential-free.
4. Signed URLs/signing tokens/store credentials never enter public wire, HTML/RSC, persistent browser caches, Tavern protocol, logs, or telemetry. A private pathname is not itself authorization.
5. Do not rely on UUID/path secrecy or hidden record IDs.
6. Index v1 artifact paths retain their original public meaning forever. Index v2 removes them and keeps identity; never reinterpret a v1 field as private.
7. Controller independently validates Registry/ReleaseDocument/artifact identity, hashes, Ed25519 signatures, ZIP closure, schema, and caps. Download success is not Tavern-write authorization.
8. A signed URL is reusable/copyable Bearer capability until expiry. Logout does not revoke it; no per-URL revocation or one-use store.
9. This stops permanent anonymous links/hotlinks/scraping, not authenticated redistribution.
10. Limiter and durable counting are issuance prerequisites. If atomic dedupe/aggregate authority is unavailable, return `503 SERVICE_UNAVAILABLE` and discard the candidate URL. Public read-cache failures still fall back to authority.
11. Use consumer Auth: primary Cookie, valid embed Cookie fallback, then allowed sender-constrained DPoP when Cookies cannot return.
12. Register distinct `workshop.artifact-download.v1` policy/audience/scope/exact dynamic routes. Reuse coordinator/attempt/token/proof/replay/outcomes, never applause permissions; both tokens reject the other policy.
13. Shared policy/verifier primitives live at `@daoyuan/auth/server/dpop-consumer`. The [capability-package target](../architecture/capability-package-boundaries.md) assigns complete OAuth/grant/exchange/mint implementation and repositories to Auth, with Wiki remaining the exclusive deployed issuer. Registry owns current-release authority, resource verification/limiting/counting and storage-signing operations; Workshop supplies route and configured provider bindings. This ownership amendment does not change authority or establish completed extraction. No App-source imports, copied claim constants or second coordinator.
14. Verified consumer subjects require no Workshop profile creation/RBAC, as with applause.
15. URLs last exactly 300 seconds from issuance, without sliding renewal. New expired GET/Range/retry must reauthorize canonically; already accepted responses need no midstream termination. DPoP authorizes only the signing endpoint, never provider access/client-selected paths/store credentials. Shared grants last 30 days; policy access tokens 300 seconds, resource proofs at most 60 seconds, skew 5 seconds, replay claim 71 seconds. A grant missing the new policy requires one explicit re-login, never local allowlist expansion/OAuth loops.
16. Signing trusts only server-current Registry installability, never stale generation, client resolution/plan/prior response. Existing yank/withdraw/restore rules remain the only availability authority.
17. Stable policy-scoped subjects share Cookie/DPoP `120/60s`, returning `429 + Retry-After`; download/applause have isolated policy/keyspaces.
18. Count `artifact_url_issued` only after authentication/limiting/current Registry checks and successful signing immediately before response. Atomically allow at most one contribution per subject and `packageId + exactVersion + artifactSha256` per Beijing calendar day. Re-signing/concurrency/transport changes do not duplicate counts. No Blob GET/Range/transfer/controller outcome/install/use counts, async repair, analytics substitute, or client completion callbacks.
19. Aggregate by stable package ID across versions/artifacts. Provide public paginated `GET|HEAD` with `ps/pn`, single-package `GET|HEAD`, and bounded current-page batch query APIs. Cards/details show compact counts. The later product amendment owns directory sort; no extra ranking page.
20. Durable aggregates are authority; versioned Runtime Cache snapshots use singleflight and CDN caches final pages/single responses. Combined propagation is 15 seconds from `asOf` (11 shared-cache seconds plus 4 headroom). Cache failures go to authority without changing API availability.
21. Historical cumulative order is `downloadCount DESC, packageId binary ASC`. APIs expose total `downloadCount`, no period/window/sort or day/week/month/year dimensions.
22. Yank/withdraw/restore never reset totals. Rankings include current available packages with at least one available release. Withdrawn single-package reads return 404; available all-yanked packages retain readable totals but leave rankings; restore reveals previous totals.
23. HEAD is authenticated preflight: same exact policy, method-bound proof, canonical resource, shared limiter, and current Registry checks. Return empty 200 with public identity headers only. Never invoke signer/counting, emit issuance, return Location/URL/validUntil/private metadata, or project GET redirects into HEAD.
24. Workshop Registry owns dedicated capability envelope v1 with package/version/artifact/signing-key identity, absolute HTTPS `download.url`, and `validUntil`. Do not reinterpret canonical `artifact.downloadUrl`. Browser decodes unknown, checks plan identity, then uses `credentials: "omit"`, `referrerPolicy: "no-referrer"`, and no Cookie/Authorization/DPoP. URL stays in operation memory.
25. Application subject `GET + HEAD 120/60s` and historical project exact-method `IP+JA4 50/10s` edge rules are separate controls. Preview/Production each have a default-disabled exact-route emergency stop. Ordinary sync preserves remote active state; changing one environment does not affect the other. Stops block new issuance, not existing unexpired URLs.

This supersedes only parent D-006's public immutable artifact/fetch boundary; independent local verification and distrust of iframe-decoded objects remain.

## Migration

Per environment, copy/verify every installable artifact into private storage, dry-run and explicitly authorize/apply/read back exact edge rules, deploy issuance, then publish Index v2. Remove matching public artifacts only after new-flow acceptance through a separate cleanup plan. Previously public URLs/caches/saved bytes cannot be recalled. Environments never share objects/credentials/capabilities. This ADR authorizes no copies/deletes/publication/deployment.

## Consequences

### Positive

Storage enforces login while public facts and local solving stay simple. Providers carry artifact bytes; content authenticity remains independently verified.

### Costs

Public/private object ownership, versioned Index readers/migrations, login/signing/expiry/retry states, dedicated capability codecs, shared consumer primitives, edge tooling, durable counts/cache projections, and authorized legacy cleanup require maintenance.

### Guardrails

Never treat public login redirects as access control, sign wildcards/non-GET/rolling/over-300-second URLs, persist capabilities, let clients select store/environment/path/TTL, duplicate availability, count from limiter state, deliver before counting succeeds, issue through HEAD, redirect credential-bearing requests cross-origin, swap canonical URL semantics, cross-use policy tokens, infer Auth from WAF/JA4, clear grants on edge 429, couple environment stops, expose credentials to controller, or fall back to public URLs on provider/Registry/Auth failure.

## Implementation status

The design decisions were accepted. Private `.dymod` delivery was implemented on Cloudflare by the 2026-08-14 amendment using a capability-envelope first hop and credential-free exact-object R2 second hop; historical Vercel remains a buildable reference. Current deployment evidence belongs to the runtime specification.
