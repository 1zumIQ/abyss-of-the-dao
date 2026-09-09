---
feature: workshop-dpop-consumer
status: in-progress
updated: 2026-09-10
branch: codex/workshop-dpop-consumer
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
limitation, not grounds to export nonextractable keys. No deployment or remote
write is authorized by this feature. Record any environment limitation explicitly.

## [S3] Out of Scope

Changing full-session login into token authentication; changing production gates,
RBAC, native TauriTavern/WebKit or third-party Cookie policy; publishing Scripts,
pushing or deploying; redesigning account UI unrelated to consumer correctness.

## Tasks

- [ ] T1: Correct shared consumer plan eligibility — acceptance: Workshop artifact consumer selects DPoP after explicit Cookie miss; unknown key remains indeterminate; ordinary/full-session/mismatched-policy and non-capability failures retain their boundaries. (covers: S2)
- [ ] T2: Audit and repair remaining consumer path mismatches — acceptance: existing entry, external bridge, persistence/recovery, token and artifact request compose correctly for Workshop; evidence distinguishes consumer authorization from full session. (covers: S2; depends: T1)
- [ ] T3: Verify, independently review and document delivery — acceptance: fresh relevant tests/checks and browser/native evidence or concrete environment limitations are recorded; independent review separately assesses compliance, correctness, consistency and added complexity. (covers: S2; depends: T2)
