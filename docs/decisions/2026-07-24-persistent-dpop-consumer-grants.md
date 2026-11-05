# ADR: Persistent DPoP consumer grants

> Status: Accepted; records the initial design. Date: 2026-07-24.
>
> Target: [DPoP design](../architecture/auth-dpop-v2.md). Current authority: [Discord authentication](../architecture/discord-auth-spec.md) and [schema evolution](../architecture/schema-evolution.md).
>
> The v1 schemas, audience, and HKDF salt below are initial lineage, not current wire inventory. The 2026-08-26 legal-version binding atomically rebaselined attempts/grants/access tokens/browser state to current v2 before release. Workshop is now released; future changes follow [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md).

## Context

DPoP originally provided limited consumer authorization for TauriTavern/WebView contexts unable to return cookies reliably. A P-256 key and five-minute access token lived only in the iframe; restarting required Discord OAuth again. Persistent recovery should retain short resource credentials, explicit low/medium-risk policy admission, and Cookie/RBAC/route authority for high-risk Workshop operations.

Published `.dymod` stored privately can be a separately admitted low/medium-risk download consumer; this does not authorize unpublished authoring/private content. Upgrades may require login but must recover without users clearing site/application storage. No generic device or authentication framework is needed.

## Considered options

### 1. Keep all credentials in memory

Rejected for persistent recovery: restarting the host would always require OAuth.

### 2. Extend access tokens to 30 days

Rejected: this expands resource authorization exposure and confuses recovery credentials with per-request credentials.

### 3. Add a native signing broker or system keystore

Deferred: the current host ABI only permits constrained external-browser navigation. A native broker would expand host/Scripts/Wiki and release compatibility for no necessary current consumer benefit.

### 4. Persist a non-exportable key in Wiki-origin IndexedDB

Accepted: restore across WebView processes without a new ABI. Corruption recovery touches only DaoYuan's DPoP store.

### 5. Store opaque grants on the server

Rejected: per-device renewal/revocation/cleanup would add state contrary to the selected boundary.

### 6. Use a signed stateless grant JWT

Accepted: a fixed 30-day, key-bound, frozen-policy grant without per-grant server records. Logout removes local possession; individual server-side revocation is intentionally unavailable.

### 7. Retain every grant format until all grants expire

Rejected: stable typed `reauth-required` allows an obsolete signing/schema generation to expire immediately and one explicit new login to restore service. No complete 30-day historical key/claim window is required.

### 8. Prebuild separate credentials per policy

Rejected: one key/grant supports the current admitted risk class through a frozen allowlist. Reconsider separation only for materially different risk or consent.

### 9. Add another environment secret or historical key ring

Rejected: derive a purpose-specific 32-byte HS256 key from `DAOYUAN_AUTH_SESSION_SECRET` with HKDF-SHA-256. The initial salt was `daoyuan-dpop-grant-key:v1`, with info `environment:<environment>`. Secret rotation can require reauthentication; no new secret variable, `kid`, asymmetric deployment, or key ring.

### 10. Build a token server or renewal endpoint per consumer

Rejected: one narrow `POST /api/auth/dpop/token` exchanges a grant and exact policy ID under proof of key possession.

### 11. Delete the active record on logout or create multiple records

Rejected: one `state` store and fixed `active` record retains an anonymous generation. A transaction compare prevents delayed OAuth from overriding logout/newer login without locks, leader election, history, or multiple states.

### 12. Add parallel grant-attempt routes or migrate unshipped development shapes

Rejected at initial implementation: existing attempt/result routes and `mode=dpop` remained; the first formal success shape was `{ attempt, grant }`. The later legal-version amendment is separately recorded by current specifications.

## Decision

### 1. Two credential lifetimes

OAuth issues a nonrolling 30-day grant. Resource access tokens last five minutes and remain memory-only; each resource proof validates method, canonical URL, token hash, freshness, and replay. Restore key/grant on startup without prefetch, timers, or early-refresh windows. On demand reuse an unexpired token, otherwise exchange; merge duplicate same-context/same-policy exchanges.

Exchange never rotates/replaces the grant. New full login creates key/grant/generation. One active bundle serves current admitted policies frozen as `consumerPolicyIds`; new policies do not silently expand old grants. A missing new policy can prompt explicit login while preserving the old bundle until successful atomic replacement. `consumer-not-authorized` for an already included policy stops rather than looping login.

The initial protected header was `typ: "daoyuan-dpop-grant+jwt"`, `alg: "HS256"`; claims contained fixed issuer/audience, pseudonymous subject, `iat`, exact 30-day `exp`, allowlist, and `cnf.jkt`. Current exact versions/derivation parameters come from the current auth specification. No device/Discord profile/client permission/local generation/grant ID/unused `jti` becomes grant authority.

### 2. IndexedDB ownership

Exact Wiki-origin IndexedDB is the durable client authority. Non-exportable private keys never enter JWK/string/Web Storage/cookie/message/parent/log/telemetry. Access tokens, exchange promises, and pending intent stay in memory.

Database `daoyuan-auth-dpop`, physical version one, contains only a no-keyPath/no-index `state` store and out-of-line `active` record. The initial record held version, random generation, and nullable `{ privateKey, publicJwk, grant }`; public P-256 JWK matches the key and contains no `d`. Do not duplicate decoded claims or create token/consumer/history/migration records.

Login captures generation, then rereads/compares within one read-write transaction before installing a new bundle/generation. Login, logout, and reauthentication invalidation advance generation; logout/invalidity write anonymous state rather than delete. Update memory/broadcast only after commit.

Decode persistent values from unknown with versioned codecs and supported historical migration. Future/corrupt/mismatched/unusable key data fails closed and atomically becomes a new anonymous current record. Delete/recreate only this dedicated database when its supported physical structure cannot open or rewrite; one failed recovery returns `storage-unavailable`, never clears other origin storage.

Reuse payload-free `daoyuan:auth` `session-changed` invalidation. Reread generation on receipt, before each protected operation, and focus/visibility recovery; clear stale memory token/key/exchange/intent. Correctness does not rely on BroadcastChannel delivery. Add no generation/credential payload, polling, Web Storage fallback, cross-page locks, or leader.

Keep Cookie-principal precedence. Confirmed valid Cookie session extends the existing DPoP clearing action to durable anonymous replacement. Unknown/failed/anonymous cookie results do not erase a grant; add no account-conflict model.

### 3. Stateless logout and consumer boundary

There is no single-grant immediate revocation. Logout clears memory, commits anonymous generation, and best-effort invalidates peers. The JWT may stay cryptographically valid until expiry, but normal clients lose its bound key. Same-origin malicious code can still invoke a non-exportable key; DPoP does not solve XSS.

Only explicitly admitted low/medium-risk consumers qualify. Initial active policy was `wiki.applause.v1`; the separately accepted `workshop.artifact-download.v1` was not implemented at this record's date. Its target is current-installable published `.dymod`, exact-path GET-only 300-second private Blob capability issued by Workshop. DPoP never becomes `WorkshopActor`, provider credentials, arbitrary pathname choice, authoring/review/publication/role/admin authority, or unpublished content.

GET proof may issue a `200` download-capability envelope, invoke signer/counting, and produce `artifact_url_issued`. HEAD authenticates canonical resource/limiter/current Registry but returns empty `200` with no signer/count/event/Location. Decode/verify capability identity before a separate Blob request with `credentials: "omit"`, `no-referrer`, and no Cookie/Auth/DPoP headers. Do not redirect the authenticated canonical request across origins or persist capability in auth state.

The stable policy-subject application limiter combines Cookie/DPoP and GET/HEAD at `120/60s`. Exact-method edge rules, `IP+JA4 50/10s`, and separately disabled Preview/Production emergency stops are operational/cost controls, not grant claims. Edge denial/429 never erases the grant; emergency stop cannot revoke previously issued unexpired URLs.

### 4. Upgrades recover through explicit login

Every shipped persistent lineage has an explicit recovery contract. A server can reject obsolete grant schema/signing generation; accurately decoded `reauth-required` invalidates the owned bundle and a new OAuth transaction installs current key/grant/generation. One login with the current client must not reactivate stale bundle/key/token/parameters/pointer.

No user site-data clearing, deletion of unrelated storage, or automatic browser launch on startup/background/Widget initialization is permitted. Clear to anonymous and await a user login click. A protected-operation-triggered login may resume its original in-memory intent after success; cancellation/failure/page destruction drops intent.

### 5. Deliver grants through the existing one-time relay

Reuse five-minute poll-secret-bound single-consumption attempts. OAuth callback signs using attempt thumbprint, pseudonymous subject, and current frozen registry policy; grant appears only in the short completion result, never callback URL/HTML/cookie/message/log.

Poll returns matching attempt/grant, not access token or duplicate expiry/allowlist. Verify structure/thumbprint and install under captured generation before broadcasting/on-demand exchange. Changed generation or lost relay response discards the candidate; no second claiming/compensation queue. Single consume/expiry removes relay data, preserving absence of long-lived server grant records.

### 6. Narrow grant exchange and bounded recovery

The versioned body carries grant and exact `consumerPolicyId`; `credentials: "omit"`, no Cookie/URL/Authorization grant. Renewal proof binds POST/canonical public URL/time and at least 96-bit random `jti`, with no resource `ath`. Validate grant/proof/key/allowlist/current policy and return only its five-minute token. All responses are no-store and secret-free. No nonce is currently introduced.

Initial minimal error envelope contains only `{ error }`: `invalid-request`/`invalid-dpop-proof` 400, `reauth-required` 401, `consumer-not-authorized` 403, `rate-limited` 429, `service-unavailable` 503. Only both exact status and decoded reauthentication error replace durable credentials. Unknown envelope/non-JSON/network/resource-401/other errors retain the grant. Retry waiting uses standard `Retry-After`, not another error metadata contract.

Retry invalid exchange proof once with a fresh proof/`jti`; then stop. A resource 401 clears only that policy's memory token, exchanges once, and replays the request once with new proof. Only exchange `reauth-required` clears the bundle. Another resource 401 returns stable authorization failure and stops with the bundle retained. No exchange/request loop or automatic OAuth.

### 7. The first complete server support is the rollback floor

Within the selected environment, deploy and verify Wiki grant issue/exchange/resource verification/stable failure before releasing Scripts that rely on it, then validate the real WebView flow. Once those Scripts ship, that environment's Wiki rollback floor is the first complete compatible deployment. Preview and Production releases are independent. A rollback may require new login but must issue a grant it accepts and expose stable recovery.

No v1 fallback, negotiation, dual writers, or mandatory 30-day key ring is added. A prohibited pre-support server combination is service-unavailable and preserves credentials rather than guessing login or clearing storage.

### 8. Durable commit is part of login and logout success

Login succeeds only after bundle commit; no memory-only fallback. Logout clears current memory immediately but succeeds only after anonymous commit. Open/transaction/CryptoKey-clone failures return `storage-unavailable`, write no second storage, and broadcast no false success.

If anonymous invalidation fails, memory remains invalid. An explicit new login may atomically overwrite the old record using its current durable generation without first committing an intermediate anonymous state; its own commit must still succeed.

## Consequences

Host restart can silently restore admitted consumer authorization while keeping resource tokens short and no background scheduler. Stateless grants trade individual revocation for simpler persistence; policy allowlists prevent silent expansion. Stable one-login recovery and server rollback floor are real release obligations. Local single-record CAS prevents late OAuth without device management or cross-page coordination machinery.

Private placement alone does not make a published artifact high-risk authoring content. Consumer authority is explicit and separate from provider/Firewall controls. Historical reader support and safe reauthentication are tested per lineage; grant invalidation must never become arbitrary storage deletion.

## Implementation boundary

Reuse Auth contracts/facade/coordinator/narrow ports. Under the [capability-package target](../architecture/capability-package-boundaries.md), Auth owns browser repository/lifecycle/proof and separate server OAuth/grant/exchange/signing operations and repositories. Wiki retains exclusive deployed issuer routes and configured Cookie/origin/secret bindings. Shared policy/token-proof verification and replay primitives use explicit `@daoyuan/auth/server/dpop-consumer`; Registry owns resource acquisition/issuance, download counting, Blob signing coordination and its repositories. Workshop binds routes/resources and Project Firewall configuration. Firewall stays outside Auth; Scripts host never receives credentials. These source-ownership targets do not change the protocol or claim extraction completion. Add no cross-App source import or generic token/device framework.

Before Production release, Android WebView 114/TauriTavern must prove non-exportable key signing after restart, silent exchange, logout, one-login reauthentication, generation races, absent BroadcastChannel, and storage failures. Artifact policy additionally proves old-grant explicit login, private signing, cross-policy rejection, HEAD no signer/count/Location/event, clean Blob second hop, independent application/edge limits, and separate emergency stops. Any other Workshop consumer requires its own decision.
