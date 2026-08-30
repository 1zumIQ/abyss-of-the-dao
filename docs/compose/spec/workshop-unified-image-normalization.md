---
feature: workshop-unified-image-normalization
status: in-progress
updated: 2026-08-19
branch: dev-cf
commits: 87b73db17d852a75364637394dc56fe1e5c7cdc2..10f9c0be4330a5073a5baa5f1ebb6588717725df
---

# Workshop Unified Image Normalization

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

Delivered one current Workshop image contract: every managed image uses the
shared lossless WebP normalization profile, while the reserved
`assets/cover.webp` path remains the sole cover-specific product signal. The
purpose-bearing upload and database dimension, cover-only encoder branch and
historical normalizer readers were removed atomically across Workshop and the
shared Tavern/Scripts ReleaseDocument decoder.

### Verification

- Focused image contract, normalizer, service, persistence, publication and
  transport verification passed, including the Cloudflare worker provider.
- Workshop typecheck, lint, database contract check and database rebaseline
  verification passed; Scripts typecheck passed after aligning the shared
  ReleaseDocument decoder.
- The repository pre-commit gate passed with 42/42 Turbo tasks, 479 Workshop
  test files and 3,668 tests, eight workflow tests, 15 Cloudflare Worker tests
  and module-boundary validation over 3,397 production sources.
- Both `apps/workshop` Cloudflare and Vercel production builds completed.
- Independent review of the final implementation range reported no findings and
  PASS for specification compliance, correctness and codebase consistency.

### Journey log

1. Test-first failures localized the encoding split to the upload `purpose`
   discriminator and cover-only normalization branch.
2. Removing the database field required regenerating the checked-in
   consolidation reference from the same reviewed baseline and current target.
3. Independent review found a shared Tavern/Scripts ReleaseDocument decoder
   still accepting removed profile tokens; the decoder was made current-only and
   protected at both schema and full transport-verifier boundaries.

## [S1] Problem

Workshop currently gives package covers a dedicated upload purpose, lossy WebP
profile and normalizer token even though the only durable product distinction is
the reserved `assets/cover.webp` path used by Registry thumbnail selection. The
purpose discriminator is carried through browser commands, upload-intent storage,
normalization claims, attachment checks, recovery and administration, so one
encoding choice creates a second protocol and persistence dimension throughout the
image pipeline.

Workshop has not launched. Its image-upload protocol and database baseline can be
rebaselined atomically to the final contract without historical purpose readers,
dual-version codecs, migration adapters or remote data mutation in this delivery.

## [S2] Design

### One image normalization profile

All Workshop managed images, including `assets/cover.webp`, use one current
`static-lossless-webp-v3` profile. The profile preserves the existing source
signature and full-decode validation, static-image restriction, EXIF orientation,
inside resize to a maximum 4096-pixel edge without enlargement, metadata removal,
bounded WebP output, SHA-256 content identity and bounded WebP LQIP generation.
The Sharp implementation uses its existing lossless WebP options, while the
Cloudflare implementation uses the same provider profile currently used for
ordinary images instead of the cover-only quality-90 branch.

The current metadata, database and ReleaseDocument schemas accept only this one
normalizer token. The historical generic and cover-specific tokens are not read or
written by the rebaselined Workshop contract.

### Purpose-free upload protocol and persistence

The current image-upload Envelope is rebaselined to a single current version whose
begin command contains source declarations but no `purpose`. Browser upload callers,
service records, persistence claims, normalization adapters and recovery paths no
longer transmit or infer an encoding purpose. No reader for the prior purpose-bearing
version is retained.

The database baseline removes the upload-intent `purpose` column, its check, its
immutability trigger and supporting function. Ready/attach integrity is expressed
through the single accepted normalizer profile and existing ownership, lifecycle,
content-addressing, Draft revision and asset mutation invariants. This local delivery
updates schema/baseline verification and advances both the exact and runtime catalog
compatibility fingerprints derived from that final baseline. A focused verifier
recomputes both fingerprints from a fresh application of the current migration
lineage so schema changes cannot leave the deployment compatibility tag stale.

The separately authorized Preview operation uses the fixed-target rebaseline
operator. The repository target, remote identities, quiescence and exact external
resource inventories gate the destructive stage. After the target database baseline
and catalog are verified, the exact deployed Worker compatibility tag gates the
Registry write window. A mismatch remains fenced at the `database-baselined`
checkpoint for same-operation resume; successful completion must finish with an
idempotent remote readback.

### Cover semantics remain path-owned

`assets/cover.webp` remains a reserved package asset path. Cover creation,
replacement and deletion continue through the dedicated authoring control and
existing asset-mutation path guards. Validation/submission keeps the canonical cover
as a package resource root, and Registry publication continues to prefer it before
the stable ordinary-image fallback. No cover marker is added to image metadata,
upload intents or release documents.

### Verification boundary

Behavioral tests prove that cover uploads send the same purpose-free command as
ordinary uploads and normalize losslessly under the one current token; ordinary
source validation, rotation/resize/no-enlargement, static limits, metadata removal,
LQIP and publication verification remain intact. Database tests prove the rebaselined
schema and attach flow no longer depend on a purpose column, while the reserved cover
path rules and Registry thumbnail priority remain covered at their existing owning
layers.

## [S3] Out of Scope

- No change to the reserved cover path, catalog crop/presentation, fallback ordering
  or release resource-closure behavior.
- No client-side image transcoding, animation support, larger source/output limits,
  new image dependency or generic media-profile framework.
- No compatibility reader for purpose-bearing upload commands or historical
  normalizer tokens, and no migration/backfill layer for pre-launch Workshop data.
- No Production database/R2 rebaseline, push, Scripts release or deployment operation.

## Tasks

- [x] T1: Rebaseline image contracts and database schema to one purpose-free current profile — acceptance: current upload commands contain no purpose, upload intents have no purpose column or integrity trigger, and current metadata/ReleaseDocument validation accepts `static-lossless-webp-v3` while rejecting removed profile tokens (covers: S2)
- [x] T2: Converge every normalization and upload caller on the shared lossless pipeline — acceptance: cover and ordinary uploads reach the same normalization input/profile; both provider implementations emit the unified token, and no production upload, recovery or administration path reads an encoding purpose (covers: S2; depends: T1)
- [x] T3: Preserve path-owned cover behavior and regressions — acceptance: the dedicated control still creates or replaces `assets/cover.webp`, reserved-path mutation rules remain enforced, the canonical cover remains in submission closure, and publication still prefers it over fallback images (covers: S2; depends: T2)
- [x] T4: Verify the rebaselined delivery — acceptance: focused contract/normalizer/service/database/publication tests, Workshop database checks, typecheck and lint pass, with broader checks added only where the changed boundaries require them (covers: S1, S2; depends: T1, T2, T3)
- [ ] T5: Align deployment compatibility evidence with the final database baseline — acceptance: a fresh current-lineage application derives the exact and runtime fingerprints declared by deployment compatibility, and the resulting Worker tag changes with the schema contract (covers: S2; depends: T1)
- [ ] T6: Execute the authorized fixed-target Preview rebaseline — acceptance: preflight and apply complete without bypassing compatibility gates, remote catalog verification reports no differences, and a repeat dry-run is idempotent with no mutation (covers: S2; depends: T5)
