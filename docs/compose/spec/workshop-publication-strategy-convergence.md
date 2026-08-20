---
feature: workshop-publication-strategy-convergence
status: delivered
updated: 2026-08-20
branch: dev-cf
commits: 47ec6617f..7839188dd
---

# Workshop Publication Strategy Convergence

## Report

Completed on 2026-08-20 without deployment, Registry publication, database mutation, R2 writes, or
publication retry.

### Delivery

- `compileDymodContent` now owns the structured published entries, README, styles, archive files, and
  manifest source. `requireSignedCompiledDymodContent` recompiles frozen inputs and closes the complete
  manifest source plus every signed file path, SHA-256, and byte length before Registry projection.
- ReleaseDocument publication and Registry README reads consume that verified compiler result. A real
  RFC 8032 signed ZIP produced from relative README/CSS references, projected through the production
  ReleaseDocument projector, is accepted by the real Scripts/Tavern transport verifier; a document-only
  rewritten URL remains rejected after its outer document hash is recomputed.
- Authoring now owns explicit source-representation budgets while Dymod retains compiled/archive
  budgets. Both workflow adapters build, sign, and hostile-verify the artifact immediately after the
  object plan and before public asset work. Artifact compilation uses sealed asset pathname/metadata and
  the frozen public origin, without provider ETags or verified-public-object preconditions.
- The public release asset pathname is owned by the explicit
  `@daoyuan/catalog/embed/protocol/workshop-dymod/release-asset-pathname` V1 protocol export. Publication,
  Blob, Workshop hostile verification, Catalog ReleaseDocument, and Registry asset parsing reuse its
  schema/builder/parser. Registry linkage, hostile URL/resource checks, and the PostgreSQL CHECK remain
  independent trust boundaries.
- Independent review found and then verified the repair of one blocker: the pathname schema originally
  accepted an oversized numeric SemVer that the parser rejected. Schema and parser now reuse one total
  identity decoder, and hostile `safeParse` boundaries reject the input without escaping an exception.
- Sealed object-plan replay now treats the artifact hash/length frozen by a successful build as a
  refinement of the original artifact placeholder, not as a new plan. Manual retry reuses the exact
  artifact ledger, build, inventory, pathname, hash, and length while asset/pathname drift and partial
  or predeclared artifact candidates remain rejected.

### Failing-first evidence

- The production-shaped projector regression initially exposed relative README/CSS source in the
  ReleaseDocument instead of the compiler's immutable URLs.
- The workflow ordering regression initially observed asset work after an artifact build failure.
- The new Catalog pathname test initially failed because no shared protocol module existed.
- The first real signed transport fixture additionally exposed two invalid test assumptions—an absent
  conflict target and a Tavern-inexpressible Worldbook display index—which were corrected in the frozen
  fixture rather than by weakening production verification.
- The retry regression failed at `plan_objects` after the first artifact build, reproducing the reported
  `PUBLICATION_OBJECT_IDENTITY_CONFLICT`: the old comparison treated the planned null/null artifact
  placeholder and its later fully frozen ledger identity as different plans.

### Fresh verification

- Catalog pathname protocol: 13/13 tests passed.
- Workshop focused compiler, archive, transport, publication, persistence, Registry projector/service,
  and snapshot suites: 161/161 tests passed before final review; the post-review pathname fix reran the
  affected snapshot/projector/transport set at 63/63.
- Publication Workflow runtime integrations: 4/4 passed. Scripts Tavern controller: 21/21 passed.
- Catalog, Workshop, and Scripts typechecks passed. Full package lint for all three passed.
- Module boundaries passed for 3,410 production sources.
- The root Cloudflare build passed after the final review fix: 5/5 Turbo build tasks successful.
- Final `git diff --check` passed. Independent re-review reported no remaining Critical, High, Medium, or
  Low findings.
- The final pre-commit affected suite passed 42/42 Turbo tasks: Workshop unit/integration 3,726/3,726,
  durable Workflow 8/8, Cloudflare Worker 16/16, affected typechecks/lints, and module boundaries for
  3,410 production sources. The retry-specific persistence suite passed 16/16, including exact frozen
  identity replay and four drifted-candidate failures.

### Residual boundary

Existing durable retry/recovery tests and persisted-build replay logic were reviewed and remain valid.
The previously optional service-level sequence “verified artifact, later failure, new manual attempt,
artifact replay” is now covered with a real asset and exact persisted identity checks. Real-host Preview
acceptance still requires a separately authorized deployment and publication retry.

### Journey log

1. The reported conflict occurred before Blob I/O: `plan_objects` was replaying a sealed database plan.
2. The first build legitimately refined the artifact ledger from null/null to a complete hash and length;
   strict whole-descriptor equality made every later manual attempt look corrupt.
3. Independent review required persistence-level proof that retry reused the exact artifact ledger/build,
   not merely that both build calls returned successfully.
4. The full commit hook exposed one stale Cloudflare Worker expectation for the old asset-before-artifact
   order; the test now enforces the artifact-first public-side-effect boundary used by production.

## [S1] Problem

Workshop publication currently has three remaining ownership splits along the same signed release
pipeline:

1. The Dymod compiler signs README, CSS, and entry content after managed resource references are
   rewritten to immutable public Blob URLs, while the ReleaseDocument projector independently emits
   authoring README/CSS and separately reprojects entries. A valid release can therefore enter the
   Registry but fail the Scripts/Tavern transport verifier because its signed artifact and public
   document describe different bytes.
2. Authoring source text and compiled archive files use the same numeric constants even though URL
   rewriting changes their byte representation. The only exact compiled-size check currently runs
   after public asset PUTs, so a publication that can never compile may still create immutable public
   objects before failing.
3. The public release asset pathname
   `packages/{packageRecordId}/releases/{version}/assets/{sha256}.webp` is independently defined by
   Publication, the Blob adapter, Workshop hostile readers, the shared ReleaseDocument codec,
   Registry locators, and PostgreSQL constraints. The formulas currently agree but can drift without
   a compile-time signal.

These are ownership defects rather than requests to weaken verification. Every hostile consumer must
continue to derive and check its own trust conclusion from signed or persisted input.

## [S2] Compiler-owned published content

- `compileDymodContent` is the sole transformer from immutable Submission source content plus public
  Blob identities to the published entry, README, CSS, archive-file, and manifest-source
  representation. Its result exposes structured published entries/readme/styles derived from the
  same values that become canonical archive bytes; no Registry code reimplements Markdown, CSS, or
  entry image URL rewriting.
- A narrow Dymod server helper recompiles frozen Submission content with the frozen compiler profile,
  verifies the resulting manifest source and every file hash/length against the signed manifest, and
  returns the verified compiled projection. ReleaseDocument publication and Registry compiled README
  reads reuse this helper.
- `projectReleaseDocumentWireV2` selects entries, README, and styles only from that verified compiled
  projection. Summary and other non-artifact presentation fields remain sourced from the frozen
  authoring snapshot. Existing asset, relation, artifact, ledger, manifest, and PackageRelease
  closure checks remain independent and fail closed.
- ReleaseDocument V2 already represents compiled strings, so this changes current writer semantics
  without adding a compatibility reader, migration, or schema version. The transport verifier keeps
  exact artifact/document comparison and must accept a production-projected release containing
  relative README and CSS source references after they become immutable URLs; tampering either side
  still fails.

## [S3] Representation-specific budgets and side-effect order

- Authoring owns explicitly named source-byte budgets for Draft README, CSS, and entries. They retain
  the current numerical capacity to avoid an unrelated product-limit change, but no longer import or
  claim ownership of Dymod compiled/archive limits. API/editor early guards and the authoritative
  complete-Draft write guard use the Authoring source policy.
- Dymod build profile remains the only owner of compiled per-file, aggregate payload, manifest,
  uncompressed archive, and final artifact limits. No fixed URL headroom estimate or parallel size
  calculator is introduced; the production compiler evaluates the exact frozen public URLs.
- Workflow order becomes `claim -> plan objects -> build/sign/hostile-verify private artifact ->
  publish public assets -> Registry`. Artifact construction reads the sealed planned asset identities
  and deterministically derives the same canonical public URLs later used by asset publication; it no
  longer requires provider ETags or already-verified public objects.
- A compiler/archive failure occurs before any public or private Blob PUT. A successfully built private
  artifact may exist while later public asset publication retries or fails, but it remains immutable,
  ledger-owned, reusable by the same frozen publication, and covered by existing cleanup ownership.
  Registry preparation and finalization still require every public asset and the artifact to be
  verified.
- The production compiler is not duplicated as a separate preflight implementation or invoked twice
  for the same publication build. Failure classification remains the existing non-retryable content
  or artifact build result, and no compiled bytes are added to Workflow durable payloads.

## [S4] Shared release asset pathname protocol

- The Workshop Dymod public protocol in `@daoyuan/catalog` owns one explicit V1 release-asset pathname
  schema, builder, and parser. It validates lowercase UUIDv7 package records, canonical stable SemVer,
  lowercase SHA-256, exact segments, and the `.webp` suffix, and returns the parsed identity.
- Publication domain uses the shared protocol identity directly. Blob platform retains strict caller
  input validation and `ServerOwnedBlobPathname` branding but delegates the public release-image
  formula to the shared builder. Workshop archive verification uses the shared builder/parser while
  retaining origin, credentials, query, fragment, signature, URL uniqueness, and resource-closure
  checks.
- The shared ReleaseDocument codec uses the protocol schema/parser and closes each pathname's version
  and SHA-256 against document/asset fields. Scripts transport verification continues to validate
  canonical bytes, hashes, signature, archive, URLs, resources, and apply-plan content; it must not
  claim an external Registry package-record identity that the transfer does not carry.
- Registry keeps its broader release locator parser for ReleaseDocument, artifact, and asset locators,
  but its asset branch reuses the shared parser and still closes package record, version, hash, Index,
  and ReleaseDocument identity. PostgreSQL retains its independent SQL CHECK because SQL cannot call a
  TypeScript helper; focused parity evidence prevents the database rule from silently drifting.
- The shared primitive owns only pathname syntax and identity. Provider URLs, stores, download URLs,
  Blob I/O, ledgers, Registry authority, signed verification, cleanup, and database enforcement remain
  with their existing owners. Artifact and release-document sibling pathname families are not moved
  merely to create a generic locator framework.

## [S5] Verification boundaries

- A production-shaped regression builds an artifact from Submission content with relative README and
  CSS asset references, projects its ReleaseDocument through the production projector, and passes the
  document/artifact pair through the real shared transport verifier. A rewritten URL mismatch remains
  rejected.
- A compiled-size regression starts with source inside the Authoring budget and proves URL expansion
  exceeds the Dymod compiled budget. Workflow/service coverage proves that this failure performs no
  public or private store PUT and never enters Registry preparation.
- Shared pathname tests cover canonical build/parse round-trip and representative identity drift.
  Publication/Blob, Workshop hostile archive, Scripts transport, Registry locator, and database tests
  each retain only the assertions that prove their distinct trust or persistence boundary.
- Verification includes focused Catalog, Workshop, Scripts and Workflow tests, affected typecheck and
  lint, module boundaries, and the Cloudflare build because the change crosses delivery units and
  workerd publication behavior. No deployment, Registry publication, database mutation, R2 write, or
  Scripts release is part of this feature.

## [S6] Out of Scope

- No ReleaseDocument, Submission, Publication, Workflow, Registry Index, or database schema version is
  added; no historical reader, dual-write, migration, or backfill is introduced.
- No compiled size limit is increased, no Authoring capacity is reduced as a shortcut, and no existing
  hostile verifier is relaxed.
- CSS remains signed Registry/package content and is not added to the Tavern installation plan. Regex
  installation behavior is unchanged.
- Existing cover release-root behavior, current image metadata, public/private object URL policy,
  publication retry/recovery, workerd ZIP stream behavior, and historical Registry Index readers remain
  unchanged except where they consume the converged pathname primitive.
- No remote Preview/Production state is changed and no publication retry is triggered by this workflow.

## [S7] Sealed object-plan replay across attempts

- A sealed object plan is the publication-owned immutable inventory. Manual retry must reuse that
  inventory rather than treating a later artifact identity freeze as a different plan.
- Asset descriptors are fully known at planning time and remain exact. The artifact descriptor is
  deliberately planned with `sha256` and `byteLength` unset; artifact construction later refines those
  two fields on the same ledger row without changing its planned ordinal, pathname, kind, or inventory
  hash.
- Object-plan replay compares the persisted ledger through this plan-time projection. It accepts an
  unfrozen or fully frozen artifact identity, rejects partial artifact identity and any candidate plan
  that tries to predeclare artifact bytes, and keeps all pathname, asset metadata, object count, and
  inventory-hash checks fail closed.
- A service-level regression covers a verified artifact followed by a later retryable failure, manual
  retry, sealed-plan replay, and immutable artifact replay. This is current lifecycle correctness, not
  a legacy schema reader or compatibility path.

## Tasks

- [x] T1: Establish failing representation and side-effect regressions — acceptance: production-shaped
  relative README/CSS content demonstrates the ReleaseDocument/artifact mismatch, and source-inside /
  compiled-over-budget content proves the current workflow reaches the failure only after the unsafe
  ordering boundary (covers: S1, S5)
- [x] T2: Make published content a compiler-owned verified projection — acceptance: artifact build,
  ReleaseDocument projection, and Registry compiled README consume one transformation and one signed
  output closure helper; the real transport verifier accepts the valid projected pair and rejects a
  rewritten-content mismatch (covers: S2, S5; depends: T1)
- [x] T3: Separate source budgets and move artifact construction before public publication — acceptance:
  Authoring source guards use their own explicit policy; one production artifact build uses sealed
  planned URLs before public asset work; compile/archive failure causes zero public/private PUTs and no
  Registry work, while successful finalization still requires verified objects (covers: S3, S5;
  depends: T1)
- [x] T4: Converge the public release asset pathname protocol — acceptance: Catalog exposes one V1
  schema/builder/parser used by Publication, Blob, Workshop hostile verification, ReleaseDocument and
  Registry asset locators; Scripts and PostgreSQL retain independent enforcement with parity tests;
  representative UUID/version/hash drift fails at the appropriate boundaries (covers: S4, S5)
- [x] T5: Run fresh cross-delivery verification — acceptance: focused regressions, affected typecheck and
  lint, module boundaries, and the complete Cloudflare build pass from this worktree with command and
  count evidence recorded (covers: S5; depends: T2, T3, T4)
- [x] T6: Complete independent review and delivery record — acceptance: a fresh reviewer separately
  confirms spec compliance, correctness, and codebase consistency with no unresolved critical finding,
  and this document records the reviewed commit range and final evidence (covers: S2, S3, S4, S5;
  depends: T5)
- [x] T7: Make sealed object-plan replay aware of artifact identity refinement — acceptance: after a
  verified artifact and later retryable failure, a manual retry reuses the sealed plan and artifact;
  asset or pathname drift, partial artifact identity, and predeclared artifact bytes still fail closed
  (covers: S7)
- [x] T8: Verify and independently review retry convergence — acceptance: the focused publication
  persistence/service regressions, affected typecheck and lint pass, and a fresh reviewer reports no
  unresolved critical finding (covers: S7; depends: T7)
