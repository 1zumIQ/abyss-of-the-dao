# Persistent DPoP Consumer Credentials

DPoP authorizes only registered low-to-medium-risk consumer operations, currently applause and workshop.artifact-download.v1. It never creates Cookie session/WorkshopActor/profile/roles or grants high-risk writing/governance. [Discord Auth](./discord-auth-spec.md) owns shared orchestration and [schema evolution](./schema-evolution.md) owns actual legal-version/JWT/HTTP/storage version lineages; product name DPoP v2 is not a schema-version assertion.

## Credential and persistence model

IndexedDB is sole client durable authority: nonextractable P-256 private key, public thumbprint, signed grant and immutable credential generation/metadata. One successful transaction commit, not request success, defines persistence. Cross-page invalidation clears in-memory access tokens/caches and rereads durable generation. Cookie authority remains preferred; consumer connection cannot invent a Cookie session. Storage/crypto denial produces explicit failure rather than a second persistence mechanism.

Discord OAuth alone issues a fixed nonrolling 30-day server-signed grant bound to pseudonymous subject, environment/issuer/audience, P-256 cnf.jkt, sorted frozen nonempty policy allowlist and current legalVersion. Exchange never replaces/extends grant. It selects one allowlisted policy still present and DPoP-enabled in current server registry, and mints a 300-second access token kept only in memory. Claims/signature/HKDF/schema may deliberately invalidate old credentials; typed reauth-required remains stable.

Logout atomically writes fresh anonymous generation and removes durable key/grant; best-effort clears loaded contexts. There is no per-grant server revocation guarantee, DRM, protection against compromised same-origin/device, or retroactive revocation of issued download URL/plaintext.

## OAuth and exchange

Attempt freezes initiating policy and jkt; OAuth binds subject/legal acceptance and one-time relay. Grant never appears in callback URL/HTML/broadcast/postMessage/log. A durable commit creates new generation; login never silently restores unaccepted old credential.

Exchange validates bounded request/current Envelope, grant signature/protected header/issuer/audience/fixed times/allowlist/cnf, fresh signed proof jti/htm/htu/iat/replay and thumbprint, then current registry policy. Access audience/scope/route/TTL comes only from current server definition. Proof uses fresh jti per request, 60-second freshness and 5-second skew; resource replay is retained 71 seconds. No speculative nonce state machine.

Typed failures control lifecycle: invalid-request retains grant and stops; invalid-dpop-proof retains grant and permits at most one immediate fresh-proof retry; reauth-required atomically becomes anonymous and waits for explicit login; consumer-not-authorized retains grant without retry; rate/service/transport failure retains grant and respects retry policy. Resource 401 permits one exchange and one original request retry, never unbounded retry. Uncertain GET capability-issuance results are not automatically replayed.

## Artifact-download policy

Exact GET/HEAD `/workshop/api/registry/packages/:packageId/releases/:version/artifact`, audience urn:daoyuan:workshop:artifact-download:v1, scope workshop:artifact:read, access class consumer. Cookie and DPoP share one policy subject limit: 120 requests/60 s combined GET/HEAD, independent of applause. HEAD authenticates/preflights but does not sign/count. GET independently verifies current Registry admission, proof/replay and limits, then returns 200 current Envelope containing exact GET-only private URL for 300 seconds. Client validates artifact identity and reads with credentials omit/no-referrer/no Cookie/Authorization/DPoP. Client cannot choose Store/path/operation/TTL or receive storage credentials; URL pathname is not authority.

Only successful GET emits artifact_url_issued, at most once per subject/package/exactVersion/artifactSha256 per Beijing day. Edge exact method/network limiter adds 50/10 s and separately authorized environment emergency stop. Edge rejection does not erase grants/trigger reauthentication; emergency stop cannot revoke existing five-minute URL. Signed published downloads/forwarded URLs/plaintext are accepted consumer limits; no draft/submission/quarantine/authoring access follows.

## Ownership and verification

`@daoyuan/auth` owns the complete OAuth/attempt/relay/grant/token-issuance implementation, its persistence, policy/verifier/crypto/client coordination, feature UI and tests. Wiki binds the existing issuer routes, registered consumer configuration, credentials, origins and provider instances; its public issuance authority does not assign the implementation to the App. Resource capabilities retain their replay/quota/business operations and receive the Auth verification result. Auth's constrained host bridge is reused by the owning Widget/Tavern capability; Scripts only supplies configured entrypoints and release values. These are the [accepted package responsibilities](./capability-package-boundaries.md), including work still to migrate from Wiki. Preview/Production remain separate trust/credential/resource environments.

Test durable transaction failure, stale generations/tabs/logout, fresh proof/replay/clock/method/path/audience/scope/allowlist/legal-version tamper, typed failure retention vs reset, bounded one retry, Cookie preference, original iframe survival and exact artifact permissions. Real target WebView/macOS/iOS acceptance and explicit deployment/CDN release are separate from local tests. Future stronger revocation/nonces/multi-account risk require their own design.
