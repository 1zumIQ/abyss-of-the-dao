# Persistent DPoP Consumer Credentials

DPoP authorizes only registered low-to-medium-risk consumer operations, currently applause and workshop.artifact-download.v1. It never creates Cookie session/WorkshopActor/profile/roles or grants high-risk writing/governance. [Discord Auth](./discord-auth-spec.md) owns shared orchestration and [schema evolution](./schema-evolution.md) owns actual legal-version/JWT/HTTP/storage version lineages; product name DPoP v2 is not a schema-version assertion.

## Credential and persistence model

IndexedDB is sole client durable authority: a nonextractable P-256 private key or, only where native keys are unavailable, a JavaScript-managed Ed25519 key (below), public thumbprint, signed grant and immutable credential generation/metadata. One successful transaction commit, not request success, defines persistence. Cross-page invalidation clears in-memory access tokens/caches and rereads durable generation. Cookie authority remains preferred; consumer connection cannot invent a Cookie session. Storage/crypto denial produces explicit failure rather than a second persistence mechanism.

Discord OAuth alone issues a fixed nonrolling 30-day server-signed grant bound to pseudonymous subject, environment/issuer/audience, the key's cnf.jkt, sorted frozen nonempty policy allowlist and current legalVersion. Exchange never replaces/extends grant. It selects one allowlisted policy still present and DPoP-enabled in current server registry, and mints a 300-second access token kept only in memory. Claims/signature/HKDF/schema may deliberately invalidate old credentials; typed reauth-required remains stable.

Logout atomically writes fresh anonymous generation and removes durable key/grant; best-effort clears loaded contexts. There is no per-grant server revocation guarantee, DRM, protection against compromised same-origin/device, or retroactive revocation of issued download URL/plaintext.

## Ed25519 fallback

A frame beneath an HTTP parent is not a secure context, so it has no SubtleCrypto and no native UUID, while `getRandomValues` and IndexedDB remain. There the client creates an Ed25519 key through `@daoyuan/crypto/ed25519-keys`.

**Key protection.** The fallback private key is JavaScript-managed: 32 seed bytes stored in IndexedDB. It is not a nonextractable CryptoKey and has none of that protection. Any script running in the consumer origin can read and copy it, so a same-origin script compromise can export the credential for use elsewhere until the grant expires, where a native key could only be used in place. This is accepted because the credential authorizes only registered low-to-medium-risk consumers and this environment otherwise has no DPoP at all. The seed never enters URLs, web storage, logs, telemetry or proofs.

**Selection.** Capability alone selects the key type, at key creation. Native P-256 is used whenever the native operations exist. The fallback applies when they are missing or the runtime reports the algorithm unsupported. No other signing, storage or authentication failure changes algorithm. An existing credential keeps its key type until it is replaced.

**Wire.** Proofs use the fully specified RFC 9864 identifier `Ed25519` with an RFC 8037 `OKP` public JWK. Verifiers accept exactly `ES256` with `EC`/`P-256` and `Ed25519` with `OKP`/`Ed25519`. They reject `EdDSA`, private JWK members, noncanonical encodings and small-order keys. Grants, tokens, scopes, lifetimes, thumbprint binding and replay, method, URL and clock checks are the same for both.

**Storage.** Version 3 represents every state, and the shipped version 2 record is registered as its [down-level version](./schema-evolution.md#24-entry-content-tag-and-down-level-emission). Native credentials and the anonymous state round-trip through version 2 and keep being written there, so a build that reads only version 2 never meets, and erases, a working credential. A fallback key cannot, so it is written as version 3. Restore proves the seed derives the stored public key and signs a challenge. A nonsecure context reading a native credential, or a fallback library load failure, reports storage unavailable and leaves the record intact.

**Deployment order.** Deploy every verifier (Wiki issuer and resources, Workshop artifact download) before relying on clients that create fallback keys. In a mixed window, an older verifier rejects an Ed25519 proof, which fails closed as an unauthorized request. Native credentials are unaffected in either order.

**Evidence.** Local: unit tests, and Chromium acceptance of the complete flow beneath a real nonsecure HTTP parent, including reload, fresh proofs, replay, a wrong key and logout, with native ES256 beneath an HTTPS parent as its control. The verifier was also run once under the local `workerd` runtime. Not established: Preview or Production deployment, WebKit beneath an HTTP parent, or real-device acceptance.


## OAuth and exchange

Attempt freezes initiating policy and jkt; OAuth binds subject/legal acceptance and one-time relay. Grant never appears in callback URL/HTML/broadcast/postMessage/log. A durable commit creates new generation; login never silently restores unaccepted old credential.

Exchange validates bounded request/current Envelope, grant signature/protected header/issuer/audience/fixed times/allowlist/cnf, fresh signed proof jti/htm/htu/iat/replay and thumbprint, then current registry policy. Access audience/scope/route/TTL comes only from current server definition. Proof uses fresh jti per request, 60-second freshness and 5-second skew; resource replay is retained 71 seconds. No speculative nonce state machine.

Typed failures control lifecycle: invalid-request retains grant and stops; invalid-dpop-proof retains grant and permits at most one immediate fresh-proof retry; reauth-required atomically becomes anonymous and waits for explicit login; consumer-not-authorized retains grant without retry; rate/service/transport failure retains grant and respects retry policy. Resource 401 permits one exchange and one original request retry, never unbounded retry. Uncertain GET capability-issuance results are not automatically replayed.

## Artifact-download policy

Exact GET/HEAD `/workshop/api/registry/packages/:packageId/releases/:version/artifact`, audience urn:daoyuan:workshop:artifact-download:v1, scope workshop:artifact:read, access class consumer. Cookie and DPoP use the same canonical Auth subject and consume the [shared site request quota](../decisions/2026-11-11-unify-request-rate-limiting.md#authenticated-requests-one-site-wide-quota-per-user) across Wiki and Workshop, including token exchange and Applause. HEAD authenticates/preflights but does not sign/count. GET independently verifies current Registry admission, proof/replay and limits, then returns 200 current Envelope containing exact GET-only private URL for 300 seconds. Client validates artifact identity and reads with credentials omit/no-referrer/no Cookie/Authorization/DPoP. Client cannot choose Store/path/operation/TTL or receive storage credentials; URL pathname is not authority.

Only successful GET emits artifact_url_issued, at most once per subject/package/exactVersion/artifactSha256 per Beijing day. The Worker applies a separate 50/10 s network limit; WAF owns method filtering and the environment emergency stop. Edge rejection does not erase grants/trigger reauthentication; emergency stop cannot revoke existing five-minute URL. Signed published downloads/forwarded URLs/plaintext are accepted consumer limits; no draft/submission/quarantine/authoring access follows.

## Ownership and verification

`@daoyuan/auth` owns the complete OAuth/attempt/relay/grant/token-issuance implementation, its persistence, policy/verifier/crypto/client coordination, the Auth client provider and tests. Wiki binds the existing issuer routes, registered consumer configuration, credentials, origins and provider instances; its public issuance authority does not assign the implementation to the App. Resource capabilities retain their replay/quota/business operations and receive the Auth verification result. Auth's constrained host bridge is reused by the owning Widget/Tavern capability; Scripts only supplies configured entrypoints and release values. These are the [accepted package responsibilities](./capability-package-boundaries.md), including work still to migrate from Wiki. Preview/Production remain separate trust/credential/resource environments.

Test durable transaction failure, stale generations/tabs/logout, fresh proof/replay/clock/method/path/audience/scope/allowlist/legal-version tamper, typed failure retention vs reset, bounded one retry, Cookie preference, original iframe survival and exact artifact permissions. Real target WebView/macOS/iOS acceptance and explicit deployment/CDN release are separate from local tests. Future stronger revocation/nonces/multi-account risk require their own design.
