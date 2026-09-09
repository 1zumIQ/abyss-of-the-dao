---
feature: workshop-dpop-consumer
status: delivered
updated: 2026-09-10
branch: codex/workshop-dpop-consumer
commits: b810c9fd86ec318c3cb8e1ef4079ca6227a1a989..c279c1e7119d8fef9538348ba65c52e7b4380e87
---

# Workshop restricted DPoP consumer recovery

## Report

**What was built** — Workshop's registered artifact-download consumer now selects
DPoP in a verified Tavern host after an explicit embed-Cookie capability miss.
The existing shared policy handles key availability through one eligibility
condition. Full-session login, ordinary browser behavior, Cookie preference,
exact resource authorization and non-capability failures retain their boundaries.

Workshop settings now display restricted download authorization without a Cookie
profile and can exit it through the existing logout operation. A failed persistent
clear remains fail closed and offers retry; the UI does not pretend the stored
credential was removed. Existing components, state machine, credential storage and
host bridge are reused. No new dependency, wire schema or native workaround was
introduced. Independent review passed compliance, correctness/security, codebase
consistency and complexity proportionality for the exact range above.

**Verification** — All commands completed; no check below was inferred from a
partial log. The first policy/facade regression run failed on the two intended
Workshop eligibility cases before the production change, then passed afterward.

| Command / check | Observed result |
| --- | --- |
| `pnpm --filter @daoyuan/auth test:unit` | PASS: 22 files, 261 tests |
| `pnpm --filter @daoyuan/auth typecheck` and `pnpm --filter @daoyuan/auth lint` | PASS |
| `pnpm check` | PASS: 56 tasks; includes boundary validation, type/lint, unit/integration and both workflow runtimes |
| `pnpm build:cloudflare` | PASS: 5 tasks; no deployment |
| `pnpm build:vercel` | PASS: 5 tasks; no deployment |
| `pnpm exec playwright test --config e2e/dpop-browser.playwright.config.ts --reporter=line` | PASS: 4 tests, Chromium/WebKit × Wiki/Workshop |
| `pnpm --filter @daoyuan/workshop exec vitest run src/modules/shell/ui/WorkshopAccountSettingsDialog.test.tsx src/modules/shell/ui/WorkshopLoginAction.test.tsx src/modules/shell/ui/useWorkshopBrowserAuth.test.tsx` | PASS: 3 files, 17 tests |
| `pnpm --filter @daoyuan/e2e typecheck`, changed-file ESLint, `git diff --check` | PASS |
| Implementation commit's `pnpm check:affected` hook | PASS: 41 tasks, including final UI failure/retry changes; Workshop 549 files/4560 tests |
| Isolated settings component browser check | PASS: Chromium 390×844 and 1280×900; actual component/facade with fixture ports, built CSS/system fonts; authorization visible, exit removes it, full login remains, no page/console errors |
| Independent review | PASS: no actionable findings; no passed command reruns |

Browser tests use actual WebCrypto, nonextractable CryptoKeys, IndexedDB, default
adapters and signature verification, with fixture OAuth/token/resource responses.
The routed document is top-level while the facade uses the embedded surface;
page recreation in one browser context does not prove native third-party storage
survival. The repository's browser plugin/skill was unavailable, so the existing
Playwright installation was used. UI screenshots and temporary harness evidence
were saved outside the repository under `/tmp/daoyuan-dpop-ios/`.

A separate locally compiled UIKit/WKWebView diagnostic ran on the booted iOS 26.5
simulator. Its HTTPS localhost host embedded a cross-site 127.0.0.1 Workshop fixture,
using the current default facade and real WebCrypto/IndexedDB/network. An actual
`HttpOnly; Secure; SameSite=None; Partitioned` probe Cookie did not return, yet the
consumer flow completed; the local resource server verified the exchange/resource
signatures, thumbprint/method/URL/access-token binding and returned 204 with no
Cookie. Full-session state stayed anonymous. Logout cleared the credential and
returned subsequent authorization checks to unauthenticated.

Native process termination discarded the third-party IDB record; subsequent fresh
authorization and resource access succeeded. This matches WebKit's documented
[ephemeral third-party storage](https://webkit.org/tracking-prevention/), and is
not reported as successful cold-restart login persistence. The initial diagnostic
target also lacked Keychain entitlements: native logs showed WebCrypto master-key
error -34018 and CryptoKey cloning failed. Correcting only the temporary simulator
target's embedded entitlement section resolved that setup failure. The installed
TauriTavern binary has an embedded application-identifier entitlement; its empty
codesign display alone did not establish a TauriTavern signing defect. The temporary
app and server were removed/stopped and TauriTavern restored to the foreground.

No real Discord flow, deployed Workshop/Scripts release, production TauriTavern
build, or high-risk authoring workflow was claimed as tested. This feature does
not repair WKWebView's Cookie policy or promise native cold-restart persistence.
The branch has not been pushed, merged or deployed.

**Journey log**

1. The actual Workshop surface was excluded even though its policy, UI entry and
   resource verifier existed; Wiki-surface tests hid the mismatch.
2. Available and unknown DPoP key handling now share one bounded eligibility
   condition instead of duplicating surface checks.
3. Consumer authorization must be visible and removable independently of a Cookie
   profile; failed clear needs a retry while effective authorization stays dropped.
4. A successful third-party IDB write and same-context reload are weaker evidence
   than a native process restart; WebKit can intentionally discard the partition.
5. Simulator CryptoKey cloning depends on embedded Keychain entitlements. Diagnose
   the native error before weakening browser key storage or changing app code.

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

- [x] T1: Correct shared consumer plan eligibility — acceptance: Workshop artifact consumer selects DPoP after explicit Cookie miss; unknown key remains indeterminate; ordinary/full-session/mismatched-policy and non-capability failures retain their boundaries. (covers: S2)
- [x] T2: Audit and repair remaining consumer path mismatches — acceptance: existing entry, external bridge, persistence/recovery, token and artifact request compose correctly for Workshop; evidence distinguishes consumer authorization from full session. (covers: S2; depends: T1)
- [x] T3: Verify, independently review and document delivery — acceptance: fresh relevant tests/checks and browser/native evidence or concrete environment limitations are recorded; independent review separately assesses compliance, correctness, consistency and added complexity. (covers: S2; depends: T2)
