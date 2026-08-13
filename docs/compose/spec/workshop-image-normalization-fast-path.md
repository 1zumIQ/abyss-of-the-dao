---
feature: workshop-image-normalization-fast-path
status: delivered
updated: 2026-08-13
branch: dev-cf
commits: 6ae755cff435f7e72161a0dd4b5d1bb7c726e7c5..c1a7c1094cf8c046aed9e94a470cfddad41eb360
---

# Workshop Image Normalization Fast Path

## Report

**What was built** — Cloudflare normalization now performs one source inspection
and the main/LQIP transforms, validates generated WebP locally, and computes the
content digest concurrently with the final provider operation. Canonical R2 writes
carry the expected SHA-256 and attested first writes finalize without a preflight
`HEAD` or readback; conflict, ambiguous and unattested paths retain full read/hash
verification. Raw quarantine cleanup is deferred with Cloudflare `waitUntil()` or
Next.js `after()` and remains best-effort.

**Verification** — Focused provider, service and R2 suites passed (34 tests), as did
Workshop typecheck/lint, module-boundary validation (3,339 production sources), and
both Cloudflare and Vercel builds. The full pre-commit affected suite passed 42/42
tasks, including 3,505 Workshop unit, 8 workflow and 12 Workers tests. An
authenticated Preview upload of the supplied 1.78 MiB PNG completed upload intent
(`201`, 2.712 s), callback (`200`, 4.522 s), normalize (`200`, 21.555 s), attach
(`200`, 3.321 s), asset refresh (`200`, 1.973 s) and preview (`200`, 3.318 s), so
normalize returned before the Wiki rewrite's 30-second timeout. Fresh independent
review after the compatibility correction found no Critical, High or Medium issue.

**Journey log**

1. The 29.592-second baseline localized the timeout to redundant serial provider,
   canonical-readback and cleanup work rather than an Images activation failure or
   an in-Worker image codec.
2. R2 checksum attestation provided a correctness-preserving common-path shortcut;
   Vercel Blob and any unattested result deliberately retain readback verification.
3. Review caught strict RIFF length checking leaking into source/publication WebP
   compatibility; strict container validation is now scoped to normalized output.
4. Repeated root `GET /` 404s were isolated to a lingering HeadlessChrome
   `workshop-auth-e2e` browser session probing port 3001, not Vite, vinext or the
   Workshop application.

## [S1] Problem

`POST /workshop/api/assets/upload-intents/:uploadIntentId/normalize` currently
performs four serial Cloudflare Images calls and, on the common first-write path,
surrounds an immutable R2 write with a preflight `HEAD` and a full post-write
download/hash verification. It then waits for best-effort raw-object deletion and
its confirming `HEAD` before returning. A representative 1.78 MiB PNG therefore
reached `ready` only after 29.592 seconds; the Workshop upstream eventually returned
`200`, but the Wiki vinext external rewrite returned its fixed 30-second `504` first.

The normalized bytes, database state, immutable object identity, lease fencing and
retry safety are all correctness boundaries. The fast path must remove redundant
remote work without weakening any of them or changing the browser/API contract.

## [S2] Design

### Critical path

For a newly uploaded image with no canonical-object race, the synchronous path will
contain one bounded quarantine R2 read, one source `IMAGES.info()` validation, one
main Images output, one LQIP Images output, the existing required database
transitions, and one checksum-constrained conditional R2 `PUT`. It will not perform
a canonical preflight `HEAD`, canonical readback, or raw delete confirmation before
returning the ready response.

### Images output validation

Source signature, MIME, animation, size, edge and pixel validation remain unchanged.
The main WebP output will be inspected locally with the mature WebP-only parser from
`image-size`, imported through its narrow `types/webp` export. The adapter will
validate the WebP signature, chunk boundaries, absence of animation/metadata,
positive dimensions, 4096-edge limit and byte limit locally. The LQIP transform
continues to consume the main normalized bytes, so successful LQIP generation also
forces the provider to decode the complete main output. SHA-256 calculation may run
concurrently with that final provider operation.

This replaces only the second remote `IMAGES.info()` call. Output format, quality,
scale-down behavior, LQIP profile, normalizer compatibility tokens and persisted
metadata remain unchanged. Invalid provider output continues to fail closed as
`NORMALIZATION_FAILED`.

### Content-addressed storage

The provider-neutral Blob put request may carry an expected lowercase SHA-256, and
the write result may attest a SHA-256 only when the provider actually verified it.
The R2 adapter will pass the digest through `R2PutOptions.sha256`, require the
returned `checksums.sha256` to match, and expose that attestation. The service will
optimistically attempt its existing create-if-absent write after renewing the lease.

On an attested successful write, the returned provider metadata is sufficient for
finalization: R2 has checked the received bytes, the write is strongly consistent,
and the object key is already content-addressed by the same digest. If the write
conflicts, fails ambiguously, omits an attestation, or a retry finds an existing
planned object, the existing fresh full-object readback and SHA-256 verification
remain mandatory. Vercel Blob therefore retains readback verification unless it
gains an equivalent provider attestation.

### Post-response raw cleanup

Raw quarantine deletion remains opportunistic and never controls the durable ready
state or quota reconciliation. After successful database finalization, runtime
composition will schedule delete-plus-confirm work with the platform lifecycle
primitive: Cloudflare `waitUntil()` or Next.js `after()`. The task is detached from
the completed request signal, absorbs its own failure, and leaves the existing
leased maintenance/reconciliation path authoritative. Failure to schedule the
optimization must not replace a successful ready response.

### Compatibility and verification

URLs, request/response schemas, authentication, upload/attach ordering, database
schema, Blob pathnames, normalizer versions, error codes, lease/permit behavior and
public commands remain unchanged. Tests will prove the reduced provider boundary
calls on the common path and retain representative conflict/unverified fallbacks;
Cloudflare and Vercel builds remain required because the lifecycle seam is
provider-selected.

## [S3] Out of Scope

- No asynchronous normalization job, polling protocol, queue or workflow migration.
- No vinext dependency patch or change to its external rewrite timeout.
- No Cloudflare Images subscription, billing, cache or dashboard changes.
- No database migration, persisted schema change, image profile/version change or
  relaxation of publication/preview read verification.
- No broad tracing, APM or generic performance-logging subsystem.

## Tasks

- [x] T1: Collapse Cloudflare output inspection to one source info call and two output calls — acceptance: representative normalization produces the same bounded WebP metadata/LQIP while invalid or animated provider WebP fails closed, and the provider-boundary regression observes exactly one `info` plus two `output` operations (covers: S2)
- [x] T2: Add provider-attested SHA-256 writes and an optimistic canonical create fast path — acceptance: R2 passes and verifies the expected checksum; a newly written attested object finalizes without canonical `HEAD`/GET, while conflicts and unattested providers still complete only after full readback/hash verification (covers: S2)
- [x] T3: Move opportunistic raw cleanup behind the runtime lifecycle boundary — acceptance: a ready response no longer waits for raw delete/HEAD, both Cloudflare and Vercel select supported lifecycle primitives, and cleanup/scheduling failure leaves durable ready and reconciliation behavior unchanged (covers: S2)
- [x] T4: Verify the complete path — acceptance: focused tests, Workshop typecheck/lint, Cloudflare and Vercel builds pass; when local Preview dependencies are available, one representative authenticated upload reaches normalize and attach without the Wiki 30-second `504`, otherwise the external blocker is recorded precisely (covers: S1, S2; depends: T1, T2, T3)
