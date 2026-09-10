---
feature: workshop-sealed-artifact-replay
status: delivered
updated: 2026-09-10
branch: ui
commits: 7a644a9f289623abb33eae71fa733eea1e6b99f4..802a19c3c639b031616961e099000b5b8f43015b
---

# Workshop sealed artifact replay

## Report

**What was built** — Publication now treats a verified sealed manifest as the authority for exact replay. Historical Manifest v1 and v2 artifacts, including v2 emitted under the legacy compiler profile, are reconstructed through the existing content and ZIP owners with their original signatures and hashes. Incomplete uploads resume without replacing sealed build/object identities or resolving a historical private signing key. The verified-artifact fast path is retained.

New approvals select compiler profile v2 in Plan v2. Build v3 and PackageRelease v3 admit the corresponding nested lineage while retaining shipped schemas and raw nested versions. Unsealed legacy execution selects output from the original verified source envelope. One forward migration replaces only two JSON-version CHECK constraints with supersets; historical SQL and data remain intact. No remote migration, retry, deployment, or publication was performed.

**Verification** — All commands completed successfully from the repository root:

- `pnpm check`: 56/56 tasks passed, including Workshop 562 files / 4,777 tests, all workspace typechecks/lints, Workflow/WASM checks, and module boundaries for 3,989 production sources. The final run followed correction of the approval test fixture to current Plan/profile v2.
- `pnpm --filter @daoyuan/workshop exec vitest run src/modules/publication/server/drizzle-persistence.integration.test.ts --config vitest.config.ts`: 28/28 tests passed. Both historical manifest versions resumed from sealed-but-unuploaded state with a new execution fence and identical persisted build/object identities.
- `pnpm --filter @daoyuan/workshop exec vitest run src/modules/review/server/drizzle-persistence.integration.test.ts --config vitest.config.ts`: 10/10 passed; the full check additionally verified the explicit new-profile assertion.
- `pnpm --filter @daoyuan/workshop db:check`: 7 migrations verified. `pnpm --filter @daoyuan/workshop db:verify-current-lineage`: passed, current catalog SHA-256 `0404f47274b33643a62ca836d4ae630e7f6889dc5f93740508a1995273bc1d4d`.
- `pnpm build:cloudflare` and `pnpm build:vercel`: each passed 5/5 tasks.
- Independent read-only review of the recorded range passed spec compliance, correctness/integrity, codebase consistency, and complexity. No actionable findings remained. Implementation pre-commit `pnpm check:affected` passed 56/56 cached tasks.

**Journey log**

1. Historical profile v1 identifies mixed deployed history: the sealed manifest, not preset presence, determines replay semantics; unsealed execution still retains the original source envelope discriminator.
2. Normalized Zod values are not substitutes for raw nested envelopes when immutable hashes include additive fields. The database replay fixtures preserve that distinction.
3. Replay and Registry projection now share exact signed-output closure; a historical ZIP golden from the pre-upgrade base proves byte identity independently of new expected-value generation.
4. CHECK replacement is classified as `contract` by the existing migration tool even when the accepted version set expands. The generated snapshot changes only those two constraints and its snapshot identifiers.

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
- [x] T3: Independently review correctness and complexity — acceptance: no unresolved correctness or acceptance failures, duplicate pipeline, speculative abstraction, or unnecessary version drift (covers: S2; depends: T2).
