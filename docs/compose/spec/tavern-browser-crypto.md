---
feature: tavern-browser-crypto
status: delivered
updated: 2026-09-10
branch: ui
commits: 7a644a9f289623abb33eae71fa733eea1e6b99f4..802a19c3c639b031616961e099000b5b8f43015b
---

# Tavern browser cryptographic primitives

## Report

**What was built** — The production character creator now mounts and preserves local drafts on non-loopback HTTP Tavern origins. Creator nonce/request/attempt IDs and Tavern controller installation/Regex IDs use the existing uuid package. Related Workshop preview action IDs, authoring image/history IDs and diagnostic failure IDs use the same primitive, removing duplicate UUID code and weak-random history fallback.

Creator persistence, Tavern controller hashing and content-runtime hashing use the existing shared Workshop digest owner. Native SHA-256 remains preferred; only an absent native digest selects the maintained `@noble/hashes` implementation. Native execution failures, Ed25519 verification and DPoP capability policy remain intact. Existing persisted hashes and UUID formats do not change.

**Verification** — All commands completed successfully from the repository root:

- `pnpm --filter @daoyuan/scripts exec vitest run src/modules/character-creator src/modules/workshop/tavern/controller/controller.test.ts src/modules/workshop/tavern/runtime/content.test.ts --config vitest.config.ts`: 9 files / 189 tests passed. Creator host lifecycle tests run with only `getRandomValues`, covering fixed/generated completion, pending resume, new-worldbook retry and storage conflicts.
- `pnpm --filter @daoyuan/catalog exec vitest run src/embed/protocol/workshop-crypto.test.ts --config vitest.config.ts`: 11/11 passed, including native/fallback binary and Unicode parity, native execution errors and unavailable Ed25519.
- `pnpm --filter @daoyuan/workshop exec vitest run src/platform/observability/sanitizer.test.ts src/modules/local-preview/client/workshop-preview-session.test.ts src/modules/authoring/ui/state/navigation-guard.test.ts src/modules/authoring/ui/editor/entries/EntryWorkspace.test.tsx --config vitest.config.ts`: 4 files / 113 tests passed.
- `OPENING_HTTP_CRYPTO_OUTPUT=/tmp/daoyuan-ui-http-crypto-review pnpm --filter @daoyuan/scripts exec playwright test -c e2e/character-creator/http-crypto.config.ts`: 2/2 Chromium cases passed. The actual production build mounted on loopback and non-loopback HTTP, edited/saved a draft and restored it after reload, with no page/console errors. The restored-page screenshot was inspected. Browser skill was unavailable, so the installed Playwright runtime was used. The fixture supplies only Tavern identity/events; it does not establish real Discord or native Tavern end-to-end acceptance.
- `pnpm check`: 56/56 tasks passed, including Scripts 770 tests, all relevant types/lints and module boundaries for 3,989 production sources. `pnpm build:cloudflare` and `pnpm build:vercel`: each passed 5/5 tasks.
- Independent read-only review of the recorded range passed spec compliance, correctness, codebase consistency and complexity with no actionable findings. Implementation pre-commit `pnpm check:affected` passed 56/56 cached tasks. No CDN or MOD publish was performed.

**Journey log**

1. HTTP non-loopback origins retain cryptographic random bytes but lack `randomUUID` and SubtleCrypto; loopback-only testing concealed the original startup failure.
2. Replacing only the first UUID call would leave opening persistence and retry hashing broken. Existing lifecycle suites now exercise the restricted capability environment rather than duplicating their scenarios.
3. Plain SHA-256 fallback does not grant signature or authentication capability. Remaining signature-dependent Workshop paths retain their existing fail-closed boundary.
4. Production bootstrap is essential to the browser regression: the standalone debug demo bypasses the real directory client and would miss the original failure.

## [S1] Problem

Non-loopback HTTP Tavern origins have crypto.getRandomValues but no crypto.randomUUID or SubtleCrypto. Creating the opening-directory client throws before Vue mounts, and replacing only its UUID calls leaves later opening persistence hashes broken. Tavern controller and content-runtime hashing have the same direct SubtleCrypto dependency.

## [S2] Design

- Reuse the existing uuid package for UUID v4 generation in the creator and Tavern controller; remove the duplicate hand-written UUID implementation. Apply the same fix to Workshop browser preview action IDs, authoring image filenames/history IDs, and diagnostic failure IDs, which can also run beneath an HTTP Tavern ancestor. Keep cryptographic randomness and existing UUID wire shapes, without a new UUID facade or weak-random fallback.
- Route creator, Tavern controller, and content-runtime SHA-256 through the existing shared Workshop digest owner. Use native digest when available and a mature maintained SHA-256 implementation only when the native method is absent. Available-native failures remain failures, and both paths emit identical digest bytes and existing canonical hashes. Register any required dependency in the pnpm catalog and its real consuming workspace.
- Keep Ed25519 verification, trust roots, DPoP, and authentication capability requirements unchanged. Check related calls for correct capability handling; do not broaden signature policy simply because SHA-256 works on HTTP.
- The creator mounts, edits, saves and completes fixed/generated opening persistence without randomUUID/SubtleCrypto; pending resume and new-worldbook retry use the same primitives. Directory nonce/request rotation remains source/origin bound. No changes to persisted or cross-realm formats.

## [S3] Out of Scope

No browser-wide polyfill, generic crypto service, hand-written cryptographic algorithm, auth downgrade, remote publish, or unrelated UI redesign.

## Tasks

- [x] T1: Add failing regressions and unify UUID/digest use — acceptance: native and fallback hashes agree on representative binary and Unicode inputs; no-subtle creator completion/recovery and directory lifecycle pass; unsupported signature verification still fails closed (covers: S2).
- [x] T2: Verify HTTP browser behavior and surrounding runtime — acceptance: non-loopback HTTP reproduction mounts the real creator and exercises local persistence; existing Tavern tests, relevant typechecks, graph checks, and builds pass (covers: S2; depends: T1).
- [x] T3: Independently review correctness and complexity — acceptance: no unresolved correctness or acceptance failures, duplicate cryptographic implementation, needless facade, or weakened trust boundary (covers: S2; depends: T2).
