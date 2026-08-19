---
feature: workshop-unified-image-normalization
status: in-progress
updated: 2026-08-19
branch: dev-cf
commits:
---

# Workshop Unified Image Normalization

## Report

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
`sharp-static-lossless-webp-v2` profile. The profile preserves the existing source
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
updates schema/baseline verification only; it does not run a Preview or Production
database rebaseline.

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
- No remote database/R2 rebaseline, deployment, push or release operation.

## Tasks

- [ ] T1: Rebaseline image contracts and database schema to one purpose-free current profile — acceptance: current upload commands contain no purpose, upload intents have no purpose column or integrity trigger, and current metadata/ReleaseDocument validation accepts `sharp-static-lossless-webp-v2` while rejecting removed profile tokens (covers: S2)
- [ ] T2: Converge every normalization and upload caller on the shared lossless pipeline — acceptance: cover and ordinary uploads reach the same normalization input/profile; both provider implementations emit the unified token, and no production upload, recovery or administration path reads an encoding purpose (covers: S2; depends: T1)
- [ ] T3: Preserve path-owned cover behavior and regressions — acceptance: the dedicated control still creates or replaces `assets/cover.webp`, reserved-path mutation rules remain enforced, the canonical cover remains in submission closure, and publication still prefers it over fallback images (covers: S2; depends: T2)
- [ ] T4: Verify the rebaselined delivery — acceptance: focused contract/normalizer/service/database/publication tests, Workshop database checks, typecheck and lint pass, with broader checks added only where the changed boundaries require them (covers: S1, S2; depends: T1, T2, T3)
