---
feature: workshop-artifact-media-boundaries
status: delivered
updated: 2026-08-23
branch: preview-cf
commits:
  - 87db44b9bd306c3263ddd130360d3e318165bb20..26ab3d4b61d441369a1ddd2e076b6b1b971c87ad
  - 45dafb009b4e76925323041f4d38bcb90957eefd
---

# Workshop Artifact Media Boundaries

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

Delivered a direct current-state repair for the complete Workshop DYMOD artifact media chain.
Registry governance now treats Registry logical identity and private Blob storage metadata as two
independent facts. One shared media contract owns both values, production consumers select the
correct fact for their boundary, and Workshop only re-exports the contract. No schema version,
historical reader, migration, dual write, compatibility branch, data rewrite, or retry workaround was
added.

The regression journey first reproduced the later-version failure with writer-faithful fixture data:
the existing successful-history case failed with `data_integrity` against the old implementation.
After repairing governance and the production consumers, the first independent review found two
remaining fixture-chain defects: the real-browser private Blob response still advertised the logical
media type, and related SQL/test fixtures still duplicated media literals. The follow-up centralized
both facts in the shared contract, parameterized the relevant raw SQL fixtures, and corrected the
browser storage response while retaining logical identity in capability and release data. The final
independent review reported no findings.

Fresh verification completed for the delivered range:

- governance and related database integration coverage: 5 files, 71 tests passed;
- Workshop unit/integration suite: 498 files, 3,841 tests passed;
- Workshop durable Workflow suite: 8 tests passed;
- Workshop Workers suite: 18 tests passed;
- shared Catalog suite: 30 files, 189 tests passed;
- focused real-browser private Blob hop: 1 test passed;
- typecheck, lint, and module-boundary validation: 3,443 production sources passed;
- Cloudflare build: 5 of 5 workspace builds passed;
- final implementation commit hook: 42 of 42 affected tasks passed.

After separate explicit Preview authorization, `dev-cf` commit
`f78ca7202dc203c2f88f615c054c5de9eace2f1a` was merged as
`45dafb009b4e76925323041f4d38bcb90957eefd`. The only conflict retained the shared storage
`Content-Type` constant while accepting the newer Tavern protocol and open-button fixture behavior.
Focused Scripts tests passed 24 of 24, the browser bridge and private Blob tests passed 2 of 2, and
the merge hook passed 42 of 42 affected tasks plus module boundaries for 3,444 production sources.

The repository Preview deployment check rebuilt the target and completed Wrangler dry-run before the
generated config was confirmed to name only `daoyuan-workshop-preview` and its Preview routes,
Hyperdrive, R2 buckets, Workflows, and Queues. Deployment
`b92b972c-a263-4568-861c-ed193f57a4d4` then promoted Worker version
`073e5686-21d9-4057-8793-215215a80237` to 100 percent. Public health returned 204.

One idempotent manual retry was registered for release publication
`01a02ad7-f19c-766b-a5db-54556bba1905`. Attempt
`01a02ad8-7f10-7561-bcfa-61fe38784b4c` ran from 2026-08-22T20:07:20Z through
2026-08-22T20:07:29Z and succeeded as release `01a02ad7-f19c-766b-a5db-5adb6cb51608`.
Registry advanced atomically from generation 3 to generation 4. Its verified Index exposes both
1.0.0 and 1.1.0 with logical media type `application/vnd.daoyuan.dymod+zip`; the 1.1.0
ReleaseDocument bytes match frozen SHA-256
`e079729202498c2f8018ccb9440f230dd64b49bae90e20c10057e2004f395a04`. Read-only Preview database
evidence reports both artifact objects as private, verified, and stored with
`mime_type = content_type = application/octet-stream`. The public 1.1.0 page renders the released
assets, character entry, README, dependency, and two-version history.

No migration, backfill, direct Registry/R2/Neon repair, Production operation, Scripts CDN release,
or Git push was performed. Registry and R2 writes above were only the normal effects of the single
authorized publication retry.

## [S1] Problem

Registry governance rebuilds every already-published release before preparing the next release's
Registry request. It currently compares the logical `.dymod` media type frozen in Registry
(`application/vnd.daoyuan.dymod+zip`) with the private Blob object's storage `Content-Type`
(`application/octet-stream`). The first package version has no historical release to rebuild, so the
defect appears only when publishing a later version and is classified as the non-retryable
`REGISTRY_PERSISTENCE_STATE_INVALID` finalization failure.

The governance integration fixture bypasses the publication writer with raw SQL and stores the
logical media type as the Blob `mime_type` and `content_type`. That impossible writer state makes the
invalid production comparison pass. Workshop and its shared Tavern/DYMOD protocol also repeat the
logical media type literal instead of consuming one owner.

## [S2] Media contract ownership

The shared Workshop DYMOD media contract owns two distinct constants: the logical artifact media
type consumed by Workshop and Scripts, and the opaque private storage/transfer `Content-Type`
consumed by publication, Registry delivery, local preview, and cross-zone verification. Workshop's
DYMOD domain re-exports that contract for application modules without defining another fact.

Publication object schemas and writers, Registry private-artifact admission, download clients, and
cleanup use only the storage constant. Registry Index, ReleaseDocument, capability, and Tavern
identity schemas use only the logical constant. Existing Registry and `.dymod` wire values do not
change; this is an ownership correction, not a new schema version or compatibility layer.

## [S3] Governance reconstruction

Historical release reconstruction verifies immutable release lineage, public presentation, artifact
hash and length against the frozen Registry source. It independently requires the persisted private
artifact object to use the canonical storage `Content-Type`. It must never compare the Registry
logical media type with provider storage metadata.

The frozen Registry source remains the authority for the logical artifact media type and is already
decoded by the strict current Registry schema. Invalid storage metadata still fails closed as data
integrity failure; valid opaque storage metadata reconstructs the logical release unchanged.

## [S4] Regression and fixture fidelity

The governance database fixture must represent the real publication writer: private artifact
`mime_type` and verified destination `content_type` are the storage constant, while the frozen source
uses the logical constant. The successful-history test proves a later release can reconstruct an
existing version with these distinct values. A negative case proves non-canonical private storage
metadata remains rejected.

Tests that construct Workshop DYMOD protocol identities or publication destinations reuse the owning
constants where doing so prevents fixture drift. Exact protocol-schema tests may still assert the
external literal itself.

## [S5] Delivery boundaries

Workshop is pre-launch, so the implementation directly removes superseded internal constant names
and duplicate ownership. It adds no historical reader, migration, dual write, alias, data rewrite,
retry workaround, or compatibility branch. Existing Preview facts are valid under the corrected
contract and require no database or object mutation.

Build and deployment commands must not implicitly retry a failed publication, rewrite Registry/R2/
Neon facts, or operate Production. A Preview deployment and publication retry are separate explicit
operator actions; the authorized follow-up and its readback evidence are recorded in the report.

## Tasks

- [x] T1: Reproduce the later-version governance failure with writer-faithful storage metadata —
  acceptance: the successful-history integration case uses distinct logical and storage media values
  and fails on the old implementation for `data_integrity` (covers: S1, S4)
- [x] T2: Centralize logical and storage media contracts — acceptance: shared DYMOD protocol owns the
  distinct logical and storage constants, Workshop DYMOD domain re-exports them, production and
  fixture consumers use the correct fact, and superseded duplicate constant names are absent
  (covers: S2, S5; depends: T1)
- [x] T3: Repair governance reconstruction — acceptance: valid historical releases with opaque private
  storage reconstruct successfully, invalid storage metadata fails closed, and logical media identity
  remains the Registry source value (covers: S3, S4; depends: T2)
- [x] T4: Verify the complete affected chain — acceptance: focused governance/release projection/private
  artifact tests, Workshop and shared Catalog typecheck/lint/tests, broader Workshop tests, and relevant
  build or dependency-boundary checks pass with fresh output (covers: S2, S3, S4, S5; depends: T3)
- [x] T5: Complete independent review — acceptance: reviewer confirms spec compliance, correctness, and
  codebase consistency with no unresolved critical finding (covers: S2, S3, S4, S5; depends: T4)
