# @daoyuan/auth

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

browser-safe contracts/coordinator, the external-auth host bridge, the shared pseudonymous consumer-subject key, and server session/principal/DPoP verifier primitives; the Wiki issuer and consumer: runtime config schemas, session Cookies and tokens, Discord OAuth and callback pages, DPoP consumer attempts, grants and tokens, embed session grants, external embed attempts, their Redis repositories over a supplied store opener, and the Auth client provider. The provider hands its settings and sign-in prompt state to a `Dialogs` component the delivery supplies; the Wiki App owns the dialogs it renders there (`apps/wiki/src/app/composition`), so this package has no UI dependency.

## Explicit entry examples

`/contracts`, `/browser`, `/external-auth-host`, `/consumer-subject/config`, `/session/config`, `/session/server`, `/server/principal`, `/server/dpop-consumer`, `/wiki/client`, `/wiki/config`, `/wiki/session`, `/wiki/discord-oauth`, `/wiki/dpop-consumer`, `/wiki/embed-session`, `/wiki/external-embed`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Auth session response | v2 | Read unversioned legacy. `auth/contracts` |
| Auth session-changed broadcast | v2 on `daoyuan:auth` | Current-only. Production has written only v2 on the current channel since 20a638e49 (`main-cf` 4e74b9418, 2026-07-17); flat v1 travelled only on `daoyuan:auth:v1` between tabs of older builds, which no deployed Wiki or Workshop build opens. A straggler is ignored; the next visible-tab session read catches up. `auth/contracts`, `auth/browser` |
| Auth session JWE | current-only v3 with current legalVersion | Old v1/v2 requires login; no retained session secret. `auth/session/server` |
| OAuth state | current-only v5 with legalVersion | Reject v1–v4/legacy; restart login. Wiki discord-oauth/server |
| Ordinary OAuth start | v1 JSON or form `request` encoded by same codec | Keep shipped JSON POST/201. Form writes state Cookie and returns 303; popup form requires requestId. GET/flat/old consent reject. `auth/contracts`, Wiki start route |
| Popup result/result channel | result v2, optional verified-state requestId; existing outer channel ID | Current-only v2, including shipped v2 without ID. Production has written only v2 under the current names since 20a638e49 (`main-cf` 4e74b9418, 2026-07-17); unversioned results, the `daoyuan:discord-auth-result:v1` type, flat v1 on `daoyuan:auth-result-channel:v1` and the `daoyuan:auth-result:v1` sessionStorage key were in-flight sign-in state lasting one popup or redirect round trip. Scripts and Tavern bundles use only the external bridge lineages. A straggler is ignored and the user signs in again. Unbound source requires exact origin/surface/random requestId/real other Window; v2 without ID requires already-bound source. Final grant/session verification remains. Wiki callback response |
| Pending redirect sessionStorage | v2 | Current-only on the same evidence as the popup result: the unversioned record under `daoyuan:auth-pending-redirect:v1` lasted one redirect round trip and is no longer read or cleared. `auth/contracts`, `auth/browser` |
| Other Auth errors/messages | v2 | Embed bootstrap request reads unversioned legacy; the error response has shipped only v2. `auth/contracts` |
| Embed Cookie probe | v1 | Shipped first version. `auth/contracts` |
| External bridge capability/open | shipped v2 unchanged | Independently released host/cached frame keeps v2 reachable; attempt TTL does not retire bridge. `auth/contracts` and Auth's host bridge, bound by the owning Widget/Tavern runtime |
| External bridge recovery navigation | independent shipped Envelope v1 unchanged | Retain v1 historical reader for independently released host/cached frame/old-page recovery; do not infer v2 from capability/open lineage |
| Capability request | new independent `request-external-auth-capability` v2 | Source/type only; exact source/origin validation, existing unsolicited announcement remains; old host ignores request. No ACK/retry/store. `auth/browser` |
| Host opener failure | new independent `external-auth-open-failed` v2 | Host → frame, source/type/bridge ID only, sent only when the host opener threw; the frame accepts it from its bound parent and bridge and ends the attempt as `navigation-unavailable`. Old frames ignore it and keep their deadline; old hosts never send it. No ACK/retry/store. `auth/contracts`, Scripts embedded platform |
| External attempt/result/Redis | current-only v2 with legalVersion | Existing reader unchanged, reject v1/flat; five-minute attempt can be recreated. Excludes host/frame bridge |
| DPoP attempt/result/state | current-only v2/legalVersion | Restart old attempts. Wiki dpop-consumer |
| Attempt claim binding Redis | new independent keyspace `external-embed-attempt-claim:v1` and `dpop-attempt-claim:v1`; validated scalar: lowercase hex SHA-256 of the claim token | Written only by the claim script that moves `created` to `started`, with the attempt's remaining TTL, and read only by that script; the attempt state bytes are unchanged. Workers without it neither write nor read the binding, so their claims stay unrecoverable as before; rollback leaves bindings that expire with their attempts. Wiki external-embed, dpop-consumer |
| Attempt start claim Cookie | new independent opaque value: 32 random bytes as unpadded base64url, one Cookie per attempt under the OAuth Cookie prefix | Set only on an attempt start whose claim step failed, cleared by the redirect that presents it, ten-minute Max-Age. A malformed value is replaced by a fresh token; a token whose digest the binding does not hold is refused like any other browser. Wiki discord-oauth, Wiki start route |
| DPoP grant/access claims | current-only payload v2, v2 HKDF/legalVersion | Old credentials require `reauth-required`. `auth/server/dpop-consumer` |
| DPoP IndexedDB state | v3 native, anonymous or Ed25519 fallback; down-level v2 for native or anonymous ([§2.4](../../docs/architecture/schema-evolution.md#24-entry-content-tag-and-down-level-emission)) | Read v2/v3. v2-only builds never meet and erase a native credential, and fallback keys are only created where those builds cannot use DPoP. Other invalid state becomes a new anonymous generation. `auth/browser` |
