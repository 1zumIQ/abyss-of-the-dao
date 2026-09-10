---
feature: workshop-sealed-artifact-replay
status: in-progress
updated: 2026-09-10
branch: ui
---

# Workshop sealed artifact replay

## Report

## [S1] Problem

An interrupted publication can retain a sealed signed Manifest v1 and artifact identity while delivery is still incomplete. The current compiler and signer emit v2 under the unchanged v1 compiler profile, so retry produces different bytes and fails the immutable inventory comparison. Manifest v2 may also have been sealed under the same historical profile.

## [S2] Design

- The verified sealed build is the authority for replay. Reconstruct its exact v1 or v2 manifest and ZIP bytes, preserve its signature and every persisted identity, and verify the complete result before a Blob write. A verified artifact retains its existing fast path. Missing, inconsistent, or unsupported evidence fails closed; retry never replaces the sealed build.
- New plans use an explicit current compiler profile identifying v2 output. Preserve shipped profile/plan schemas and raw hash-verified envelopes. For an unsealed historical v1 profile, the verified original SubmissionContent envelope version determines the historical output version; do not infer it from whether the preset collection is empty. A sealed manifest takes precedence because v2 was also emitted under the historical profile.
- Share content compilation, file closure, canonical encoding, and deterministic ZIP assembly. Version differences belong to narrow schema/payload selection and replay boundaries, not copied pipelines or another publication service. Historical v1 output cannot silently drop opening presets.
- Audit adjoining signing, compiler-profile dispatch, frozen plan/build decoding, object sealing, and Registry finalization for the same identity drift. Keep the ZIP profile unchanged while its actual serialization is unchanged. Document reachable historical bytes and their ownership in the schema-evolution source of truth.
- Preserve the named shipped schemas: Plan v2 admits the new compiler profile, Build v3 admits original Plan v1/v2, and PackageRelease v3 admits original Build v1/v2/v3. Append a forward migration for the existing JSON-version CHECK constraints; retain historical SQL and rows. Sealed replay must not resolve a private signing key merely to reuse a stored signature.

## [S3] Out of Scope

No remote retry, deployment, remote migration/rebaseline, R2 mutation, new storage, or generalized serializer framework. Existing publication fencing, cleanup, and authorization remain owned by their current modules.

## Tasks

- [x] T1: Reproduce historical incomplete sealed replay and implement authoritative version selection — acceptance: sealed v1 and legacy-profile sealed v2 reproduce exact manifest/artifact identities; current output remains v2; incompatible evidence fails before any write (covers: S2).
- [x] T2: Verify integrated publication lifecycle and analogous identity boundaries — acceptance: tests cover unsealed historical inputs, new profile rejection/selection, verified fast path, and tampered replay evidence; relevant typechecks, graph checks, and builds pass (covers: S2; depends: T1).
- [ ] T3: Independently review correctness and complexity — acceptance: no unresolved correctness or acceptance failures, duplicate pipeline, speculative abstraction, or unnecessary version drift (covers: S2; depends: T2).
