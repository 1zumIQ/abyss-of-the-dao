---
feature: workshop-dpop-consumer
status: delivered
updated: 2026-09-10
branch: codex/workshop-dpop-access
commits: 8976e436be5c8e5707cee7915bb6a2c9f083a3cc..c473830547912832343be33eb015f7331f223089
---

# Workshop restricted DPoP consumer recovery

## Report

**What was built** — The earlier browser-policy repair made Workshop's artifact
consumer eligible for DPoP. Actual Preview testing then exposed the remaining
Cookie-only ingress gate. Exact artifact GET/HEAD now enter the existing Proxy
zone check and delegate authentication to the existing private artifact handler.
Its Cookie/DPoP verifier, canonical shape validation, replay protection, limiter,
Registry checks and short-lived object capability remain authoritative. Other
methods and high-risk user paths retain the Cookie/access-flag gate.

DPoP callback success/failure text now describes authorization generically for
both registered consumers. The production repair adds one route class/branch and
two text replacements; no new verifier, token format, dependency, native workaround
or parallel login state machine. Existing crypto fixtures were extracted for
reuse by a middleware-to-handler integration regression. Independent review passed
spec compliance, correctness/security, consistency and complexity proportionality.

**Verification** — The regression was first observed failing with the old Proxy:
valid DPoP GET/HEAD returned 401 before the resource handler. After the repair,
actual vinext middleware composition and real Cookie/DPoP verification pass,
including replay, missing/invalid/wrong-policy credentials, method-bound HEAD,
zone-off rejection and Cookie parity with continued authoring flag denial.

| Command / check | Observed result |
| --- | --- |
| Focused Proxy + artifact integration + cache admission + DPoP suites | PASS: 159 tests before the additional Cookie parity case; final full check below includes parity |
| `pnpm --filter @daoyuan/wiki exec vitest run src/app/api/auth/discord/callback/route.test.ts` | PASS: 9 tests, both consumers' success/failure and no session Cookie |
| `pnpm validate:module-boundaries` | PASS: 3984 production sources |
| `pnpm check` | PASS: 56 tasks; Wiki 1715 passed/34 skipped, Workshop 4582 passed/550 files; type/lint and both workflow runtimes included |
| `pnpm build:cloudflare` | PASS: 5 tasks, exit 0; final cache I/O warning observed, no failed build task; actual cloud builds also succeeded |
| `pnpm build:vercel` | PASS: 5 tasks, exit 0 |
| Implementation `check:affected` commit hook | PASS: 35 tasks |
| `git push origin HEAD:dev-cf` / required `verify:local` hook | PASS: remote advanced 8976e436b to c47383054; audit/full checks/schema/WASM/both builds and required browser suites completed |
| Cloudflare exact-commit Preview builds | PASS: Workshop 2026-09-09 18:34:52 UTC, Wiki 18:36:44 UTC, both c47383054 |
| Independent code and subsequent rollout-evidence review | PASS: T4–T6, no unresolved Critical findings |

The actual operator test used the iPhone 17 Pro **simulator**, iOS 26.5 and installed
TauriTavern 2.2.0. The parent remained `tauri://localhost`, with Preview script
`20260909171354-8976e43` and `https://preview.daoyuan.mayuworld.com` in the original
Workshop iframe. No script runtime changed in this correction, so that already
published script was reused. Previous authorization was cleared through the real
settings action (204), then the download preparation for “示例自定义角色 MOD” v1.0.2
started fresh real Discord OAuth. The callback showed the new generic completion
text; no OAuth or resource fixture was used in this run.

| Actual request / state | Result |
| --- | --- |
| Original iframe Cookie availability | `navigator.cookieEnabled=false`; probe issue/confirm requests completed without Cookie |
| DPoP attempt | 201 |
| Real Discord authorization and Preview callback | Successful; returned to the original TauriTavern iframe |
| Token exchange, request 0.117248 | 200, DPoP proof present, no Cookie |
| Artifact capability GET, request 0.117350 | 200; Authorization scheme DPoP and proof present, no Cookie |
| Private R2 artifact.dymod GET, request 0.118763 | 200; Content-Length 19804; no Cookie, Authorization or DPoP header sent to R2 |
| Download processing / application preparation | Enabled “确认应用到 SillyTavern”; locked preview reports 2 adjustments / 9 changed entries |
| Final application | Not clicked; no claim of writing the MOD into the character card |

The actual response times were 18:48:59 UTC for token exchange, 18:49:03 UTC for
artifact capability and 18:49:04 UTC for R2 download on 2026-09-09 (2026-09-10 local).
Raw sanitized observations remain in `/tmp/daoyuan-preview-real-auth-network-fixed.jsonl`;
selected evidence and final UI observation are in
`/tmp/daoyuan-dpop-access-preview-verification.json`. No Cookie/token/grant/private
key or signed-URL query was logged. The observer is disconnected and the user's
TauriTavern is left at application confirmation.

The simulator stopped before the new OAuth run; the same device/app was restarted
without clearing app data. Appium's default pause-on-start also held initial Worker
startup during observation: detaching let role reading finish, then the observer
used `Target.setPauseOnStart=false`. Neither action changed WebKit's Cookie or
tracking policy. This is not physical-device validation or proof that a newly
issued grant survives a native cold restart; WebKit's ephemeral third-party IDB
limitation remains. Production was not deployed.

**Journey log**

1. Wiki-surface tests hid the original Workshop DPoP policy omission; the real
   Workshop surface is required in consumer-flow coverage.
2. OAuth/token success does not prove resource access. The first actual iOS run
   reached token 200 but artifact 401 because middleware ran before the verifier.
3. Delegate registered resource authentication to its owner; do not duplicate
   cryptographic verification or trust the presence of an Authorization header.
4. A real vinext middleware→handler regression caught the missing connection,
   while preserving the existing cryptographic and high-risk refusal tests.
5. Native diagnostic tooling can pause Worker startup, and third-party IDB may be
   ephemeral. Separate observation effects and storage limits from product defects.

## [S1] Problem

On iOS TauriTavern with unavailable embed Cookies, Workshop's registered artifact
consumer cannot authorize: the shared browser policy admits only the Tauri Wiki
surface. Workshop UI and resource verification already carry the artifact policy,
but the coordinator cannot select it. Tests cover the artifact policy from a Wiki
surface and miss the actual Workshop surface. Full-session account login is a
separate Cookie-only operation and must not silently become consumer authorization.

The first repair was deployed in Preview at 8976e436b. Actual iOS Discord OAuth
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

- [x] T4: Correct artifact ingress classification and owning access documentation — acceptance: exact GET/HEAD delegate to existing consumer authentication after zone checking; other methods/routes retain the Cookie/flag gate. (covers: S4)
- [x] T5: Correct callback copy and compose end-to-end regression coverage — acceptance: both registered consumers receive accurate callback instructions; real DPoP verification through middleware succeeds only for authorized artifact requests, with disabled/invalid/replay cases rejected. (covers: S4; depends: T4)
- [x] T6: Verify, independently review, and repeat Preview acceptance — acceptance: relevant checks/builds and complexity review pass; authorized Preview rollout and actual iOS download outcome are recorded without masking a remaining blocker. (covers: S2, S4; depends: T5)
