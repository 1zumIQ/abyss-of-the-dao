# Private Published Artifact Delivery

The target `@daoyuan/registry` capability owns private artifact resource authorization, storage repositories, capability issuance and counts; its complete client/server implementation and tests stay together. Workshop binds provider credentials, configured HTTP routes, site quota and Cloudflare protection. Workshop Governance owns admission, Wiki remains OAuth/grant/access issuance authority, and shared Auth owns registered consumer policy/verifiers. These source boundaries follow the [capability-package specification](./capability-package-boundaries.md) without claiming the current implementation has moved. Public Registry preserves artifact identity/hash/length/MIME but never private pathname/Store/bucket credential or short URL. Private draft/submission/quarantine/authoring objects are outside consumer permission.

## Exact flow

GET/HEAD exact `/workshop/api/registry/packages/:packageId/releases/:version/artifact` decodes canonical path and current Cookie or registered DPoP policy. Validated principal/current available package+release/artifact object/hash/length/subject limit/freshness/replay precedes capability. Anonymous/invalid/wrong-policy/replay is denied; arbitrary Authorization-header presence is not admission.

GET only signs exact-path GET-only URL for 300 seconds, returning 200 current Envelope; no cross-origin redirect. Client decodes matching package/version/artifact identity and requests bytes independently with credentials omit, no-referrer, no Cookie/Authorization/DPoP. It cannot choose pathname/Store/operation/TTL or receive provider token. HEAD performs authority/content preflight but neither signer nor count.

Cookie and DPoP use the [shared site request quota](../decisions/2026-11-11-unify-request-rate-limiting.md#authenticated-requests-one-site-wide-quota-per-user) across Wiki and Workshop. Each authenticated GET or HEAD consumes one request. Current policy is workshop.artifact-download.v1, audience urn:daoyuan:workshop:artifact-download:v1, scope workshop:artifact:read; no WorkshopActor/high-risk write. The Workers 50/10-second network limit, WAF method filter and environment emergency stop protect provider cost, never alter grant/account quota or replace resource authorization.

Successful GET records artifact_url_issued at most once per subject/package/exactVersion/hash/Beijing day using current atomic count owner. URL copies/downloaded plaintext can be redistributed; logout/emergency stop cannot revoke already issued five-minute capability. Grant holder may request current installable artifacts for fixed grant lifetime. No DRM/per-user encryption/server individual grant revocation is promised.

## Cache, compatibility, and failure

Capability first-hop is private/no-store/provider no-store; signed URL never enters public Registry/cache/log/history/query/broadcast/UI copy telemetry. Actual published plaintext and provider URL are bounded accepted output. Expiry reauthenticates; resource 401 allows one exchange plus one request retry under typed Auth policy, uncertain issuance not automatically replayed. HEAD has equal validation/cache semantics without body/count.

Public download statistics expose aggregate counts only, with owning TTL/tag/schema and no identity/event feed. Availability/current snapshot is rechecked rather than trusting old pinned SSR/yanked artifact fact. Preview consumer read uses existing auth without granting Blob or Registry mutation capability. Production public entry-preview is separate explicitly classified projection, not anonymous artifact download.

Published .dymod/RD/Index/legacy clients and current capability HTTP have independent lineages. Reader-first deployment and immutable replay follows [schema evolution](./schema-evolution.md); private namespace relocation never changes old signed identity. Historical migration is not authority to clear Registry/R2/Neon. [Runtime](./workshop-cloudflare-runtime.md), [DPoP](./auth-dpop-v2.md), [access](./workshop-production-access-gate.md), and [Registry cache](../compose/spec/workshop-registry-api-cache.md) own current platform/path/config/headers.

Verify exact GET/HEAD classification/neighbor rejection, Cookie/DPoP/replay/clock/role boundaries, current availability, shared subject/edge denial semantics, no-sign/no-count HEAD, once-per-day counts, capability expiry/path/headers/no redirect/no credentials second hop, no private metadata leakage, provider failure/unknown outcome and real signed installation verification.
