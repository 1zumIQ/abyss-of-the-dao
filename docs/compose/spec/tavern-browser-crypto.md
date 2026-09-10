---
feature: tavern-browser-crypto
status: in-progress
updated: 2026-09-10
branch: ui
---

# Tavern browser cryptographic primitives

## Report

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
- [ ] T3: Independently review correctness and complexity — acceptance: no unresolved correctness or acceptance failures, duplicate cryptographic implementation, needless facade, or weakened trust boundary (covers: S2; depends: T2).
