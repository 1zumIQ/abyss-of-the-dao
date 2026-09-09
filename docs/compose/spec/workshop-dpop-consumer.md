---
feature: workshop-dpop-consumer
status: in-progress
updated: 2026-09-10
branch: codex/workshop-dpop-access
---

# Workshop restricted DPoP consumer recovery

## Report

## [S1] Problem

On iOS TauriTavern with unavailable embed Cookies, Workshop's registered artifact
consumer cannot authorize: the shared browser policy admits only the Tauri Wiki
surface. Workshop UI and resource verification already carry the artifact policy,
but the coordinator cannot select it. Tests cover the artifact policy from a Wiki
surface and miss the actual Workshop surface. Full-session account login is a
separate Cookie-only operation and must not silently become consumer authorization.

The first repair was deployed in Preview at 5346f4546. Actual iOS Discord OAuth
then succeeded and token exchange returned 200, but artifact requests still
returned an empty 401: the access proxy classified the artifact as a user API,
requiring a full Cookie session before its consumer verifier could run. The DPoP
callback also retained applause-only copy for Workshop downloads.

## [S2] Design

Use the existing browser facade, capability probe, external host bridge, bound
DPoP attempt, persisted credential owner and resource verifier. Admit the registered
`workshop.artifact-download.v1` consumer on `workshop-tavern-iframe` with a verified
external capability after an explicit Cookie capability miss. Preserve existing
Tauri Wiki consumer support. Resolve available, unknown and unavailable DPoP key
capabilities through the same eligibility condition, and retain Cookie preference.
Ordinary browser flows, full sessions, mismatched/unknown policies and probe network,
HTTP or schema failures must not gain a new DPoP fallback.

Audit the complete consumer path for the same class of scene/policy/URL mismatch:
Workshop entry, external start URL, attempt/result, key persistence and restart,
token exchange and exact artifact request. Repair demonstrated blockers at their
existing owner, without a second coordinator, new dependency, native WebKit policy
hack, or token transport through Tavern. Consumer completion stays distinct from
full-session/profile/RBAC success. Account settings must expose existing consumer
authorization and its removal through the existing logout operation without
fabricating a Cookie identity. Failed storage removal must remain fail closed and
offer a retry through the existing error-action slot. Existing wire schemas, persisted formats, URLs,
TTL, scopes and high-risk authorization remain unchanged.

Prove the policy matrix and observable facade outcomes with regression tests, then
verify the existing resource/bridge boundaries. Browser/native verification must
report whether it used local code, actual WebKit and real or fixture authorization;
never present a mock OAuth success as a real Discord login. Native verification
confirmed that WebKit third-party IndexedDB may be ephemeral: missing records
after process termination must require fresh authorization, not a weaker storage
fallback. Same-context/page restoration does not establish native cold-restart
persistence. A diagnostic app's missing Keychain entitlement is an environment
limitation, not grounds to export nonextractable keys. Record any environment
limitation explicitly. The user subsequently authorized dev-cf push and Preview
publication/testing; that authorization covers the corrective Preview rollout.

## [S3] Out of Scope

Changing full-session login into token authentication; changing high-risk Cookie/
flag requirements, flag targeting, RBAC, native TauriTavern/WebKit or third-party
Cookie policy; Production release; redesigning unrelated account UI.

## [S4] Registered artifact ingress and callback correction

Keep the existing static Proxy matcher: artifact paths must still enter the zone
enable check. Add one distinct route class for exactly
`GET|HEAD /workshop/api/registry/packages/:packageId/releases/:version/artifact`.
This class delegates to the existing artifact handler without calling the full
Cookie/access-flag policy. It is not an anonymous/public-resource class and does
not infer authorization from header presence. The handler remains the sole owner
of canonical parameter validation, Cookie/DPoP verification, current Registry,
limiter, proof replay and short-lived object capabilities. Invalid parameters and
queries fail at that boundary. Other methods, extra suffixes, unknown API routes,
private assets and high-risk user paths keep the existing Cookie/flag gate.

This reconciles the registered consumer contract with the older blanket gate:
flag targeting controls the high-risk user surface, not the already-published
artifact consumer. Both Cookie and DPoP downloads use the same resource owner;
no raw Discord identity is added to consumer credentials, no schemas or tokens
change, and no new verification service is placed in Proxy.

Use generic authorization completion/failure text in the existing DPoP callback
renderer, preserving its CSP, opener, Cookie and grant semantics for all consumers.

Verification must exercise the installed vinext middleware/route composition with
real token/proof verification, not only a mocked resource endpoint: valid Cookie-
less DPoP reaches GET capability/HEAD metadata; anonymous, invalid or replayed
proofs remain rejected; the zone-off case cannot reach resource I/O. Keep Next and
vinext matcher tests for exact consumer paths and protected neighbours. Reuse
existing crypto and middleware test fixtures and avoid a parallel auth framework.

## Tasks

- [ ] T4: Correct artifact ingress classification and owning access documentation — acceptance: exact GET/HEAD delegate to existing consumer authentication after zone checking; other methods/routes retain the Cookie/flag gate. (covers: S4)
- [ ] T5: Correct callback copy and compose end-to-end regression coverage — acceptance: both registered consumers receive accurate callback instructions; real DPoP verification through middleware succeeds only for authorized artifact requests, with disabled/invalid/replay cases rejected. (covers: S4; depends: T4)
- [ ] T6: Verify, independently review, and repeat Preview acceptance — acceptance: relevant checks/builds and complexity review pass; authorized Preview rollout and actual iOS download outcome are recorded without masking a remaining blocker. (covers: S2, S4; depends: T5)
