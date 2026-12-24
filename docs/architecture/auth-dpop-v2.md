# Persistent DPoP Consumer Credentials

DPoP authorizes only registered low-to-medium-risk consumer operations, currently applause and workshop.artifact-download.v1. It never creates Cookie session/WorkshopActor/profile/roles or grants high-risk writing/governance. [Discord Auth](./discord-auth-spec.md) owns shared orchestration and [schema evolution](./schema-evolution.md) owns actual legal-version/JWT/HTTP/storage version lineages; product name DPoP v2 is not a schema-version assertion.

## Credential and persistence model

IndexedDB is sole client durable authority: a nonextractable P-256 private key or, only where native keys are unavailable, a JavaScript-managed Ed25519 key (below), public thumbprint, signed grant and immutable credential generation/metadata. One successful transaction commit, not request success, defines persistence. Cross-page invalidation clears in-memory access tokens/caches and rereads durable generation. Cookie authority remains preferred; consumer connection cannot invent a Cookie session. Storage/crypto denial produces explicit failure rather than a second persistence mechanism.

A committed credential lasts only as long as the browser retains its storage partition. In the [#1456 simulator controls](./discord-auth-spec.md#browser-and-host-acceptance), the iOS 26.5 TauriTavern frame recovered the credential after reload and received HTTP 204. After terminating and restarting the host, the database was already absent before Auth loaded and the operation returned 401. Independent IndexedDB and localStorage counters reset in a cross-site WKWebView frame, while same-site and top-level counters survived. Android TauriTavern retained the credential in the tested configuration. A server grant cannot restore missing local key material. The user must authorize again if the partition is gone.

Discord OAuth alone issues a fixed nonrolling 30-day server-signed grant bound to pseudonymous subject, environment/issuer/audience, the key's cnf.jkt, sorted frozen nonempty policy allowlist and current legalVersion. Exchange never replaces/extends grant. It selects one allowlisted policy still present and DPoP-enabled in current server registry, and mints a 300-second access token kept only in memory. Claims/signature/HKDF/schema may deliberately invalidate old credentials; typed reauth-required remains stable.

Logout atomically writes fresh anonymous generation and removes durable key/grant; best-effort clears loaded contexts. There is no per-grant server revocation guarantee, DRM, protection against compromised same-origin/device, or retroactive revocation of issued download URL/plaintext.

## Ed25519 fallback

A frame beneath an HTTP parent is not a secure context, so it has no SubtleCrypto and no native UUID, while `getRandomValues` and IndexedDB remain. There the client creates an Ed25519 key through `@daoyuan/crypto/ed25519-keys`.

**Key protection.** The fallback private key is JavaScript-managed: 32 seed bytes stored in IndexedDB. It is not a nonextractable CryptoKey and has none of that protection. Any script running in the consumer origin can read and copy it, so a same-origin script compromise can export the credential for use elsewhere until the grant expires, where a native key could only be used in place. This is accepted because the credential authorizes only registered low-to-medium-risk consumers and this environment otherwise has no DPoP at all. The seed never enters URLs, web storage, logs, telemetry or proofs.

**Selection.** Capability alone selects the key type, at key creation. Native P-256 is used whenever the native operations exist. The fallback applies when they are missing or the runtime reports the algorithm unsupported. No other signing, storage or authentication failure changes algorithm. An existing credential keeps its key type until it is replaced.

**Wire.** Proofs use the fully specified RFC 9864 identifier `Ed25519` with an RFC 8037 `OKP` public JWK. Verifiers accept exactly `ES256` with `EC`/`P-256` and `Ed25519` with `OKP`/`Ed25519`. They reject `EdDSA`, private JWK members, noncanonical encodings and small-order keys. Grants, tokens, scopes, lifetimes, thumbprint binding and replay, method, URL and clock checks are the same for both.

**Storage.** Version 3 represents every state, and the shipped version 2 record is registered as its [down-level version](./schema-evolution.md#24-entry-content-tag-and-down-level-emission). Native credentials and the anonymous state round-trip through version 2 and keep being written there, so a build that reads only version 2 never meets, and erases, a working credential. A fallback key cannot, so it is written as version 3. Restore proves the seed derives the stored public key and signs a challenge. A nonsecure context reading a native credential, or a fallback library load failure, reports storage unavailable and leaves the record intact.

**Deployment order.** Deploy every verifier (Wiki issuer and resources, Workshop artifact download) before relying on clients that create fallback keys. In a mixed window, an older verifier rejects an Ed25519 proof, which fails closed as an unauthorized request. Native credentials are unaffected in either order.

## OAuth and exchange

Attempt freezes initiating policy and jkt; OAuth binds subject/legal acceptance and one-time relay. Grant never appears in callback URL/HTML/broadcast/postMessage/log. A durable commit creates new generation; login never silently restores unaccepted old credential.

Exchange validates bounded request/current Envelope, grant signature/protected header/issuer/audience/fixed times/allowlist/cnf, fresh signed proof jti/htm/htu/iat/replay and thumbprint, then current registry policy. Access audience/scope/route/TTL comes only from current server definition. Proof uses fresh jti per request, 60-second freshness and 5-second skew; resource replay is retained 71 seconds. No speculative nonce state machine.

Typed failures control lifecycle: invalid-request retains grant and stops; invalid-dpop-proof retains grant and permits at most one immediate fresh-proof retry; reauth-required atomically becomes anonymous and waits for explicit login; consumer-not-authorized retains grant without retry; rate/service/transport failure retains grant and respects retry policy. Resource 401 permits one exchange and one original request retry, never unbounded retry. Uncertain GET capability-issuance results are not automatically replayed.

## Artifact-download policy

Audience urn:daoyuan:workshop:artifact-download:v1, scope workshop:artifact:read, access class consumer; [private artifact delivery](./workshop-v2-patch-1-private-artifact-delivery.md) owns the route, signed URL, quota, counts and edge limits.

## Ownership and verification

`@daoyuan/auth` owns the complete OAuth/attempt/relay/grant/token-issuance implementation, its persistence, policy/verifier/crypto/client coordination, the Auth client provider and tests. Wiki binds the existing issuer routes, registered consumer configuration, credentials, origins and provider instances; its public issuance authority does not assign the implementation to the App. Resource capabilities retain their replay/quota/business operations and receive the Auth verification result. Auth's constrained host bridge is reused by the owning Widget/Tavern capability; Scripts only supplies configured entrypoints and release values. These are the [accepted package responsibilities](./capability-package-boundaries.md), including work still to migrate from Wiki. Preview/Production remain separate trust/credential/resource environments.

Test durable transaction failure, stale generations/tabs/logout, fresh proof/replay/clock/method/path/audience/scope/allowlist/legal-version tamper, typed failure retention vs reset, bounded one retry, Cookie preference, original iframe survival and exact artifact permissions. Real target WebView/macOS/iOS acceptance and explicit deployment/CDN release are separate from local tests. Future stronger revocation/nonces/multi-account risk require their own design.
