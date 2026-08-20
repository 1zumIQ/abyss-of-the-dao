---
feature: workshop-publication-atomic-build-sealing
status: in-progress
updated: 2026-08-20
branch: dev-cf
commits:
---

# Workshop Publication Atomic Build Sealing

## Report

## [S1] Problem

Workshop currently persists an artifact object before its content identity exists. The object planner
stores an artifact descriptor whose SHA-256 and byte length are null, artifact construction later mutates
those identity fields in place, and a new manual attempt recreates the original placeholder. Sealed-plan
replay therefore needs a special comparison rule that treats the placeholder and the fully frozen artifact
as the same plan. This fixes the observed retry failure but makes every plan, ledger, persistence, cleanup,
and retry consumer understand a transitional artifact identity that should not exist.

Workshop has not launched, so this Workshop-owned database and execution model has no legitimate
historical readers or persisted rows that must survive the next baseline. The final model must not retain
the nullable artifact descriptor, the placeholder replay rule, a compatibility codec, a migration reader,
or an old-row backfill.

## [S2] Complete immutable object identity

- Every persisted publication object has a complete immutable content descriptor from its first insert.
  Artifact SHA-256 and byte length are required positive values; partial and absent artifact identities are
  invalid in the domain schema and PostgreSQL constraints.
- A canonical object-plan entry contains ordinal, pathname, and the complete object descriptor. Database
  object IDs and delivery lifecycle fields are ledger identity and execution state, not inputs to the
  canonical inventory hash.
- Asset and artifact pathnames are derived from frozen publication ownership and content identity by the
  existing shared pathname policies. Object descriptor, pathname, owner, store identity, build-plan hash,
  and inventory hash never change after insertion.
- Only delivery state may advance after sealing: planned to written to verified, together with destination,
  provider identity, timestamps, and the attempt fence that performed the transition.
- The Workshop-only object-ledger contract is replaced in place with one current schema and current type.
  Obsolete V1/V2 object-ledger schemas, nullable artifact aliases, and compatibility codec behavior are
  removed rather than migrated.

## [S3] Build first, then atomically seal

- A pure planning stage reads the frozen build plan, Submission, trusted catalog, and asset sources, then
  derives deterministic asset descriptors, pathnames, and public URLs without inserting object rows or
  performing Blob I/O.
- The production compiler, signer, archive builder, and hostile reader build and verify the artifact from
  those planned asset identities. Compilation does not depend on an object inventory hash or a persisted
  ledger, so the artifact SHA-256 and byte length are available before persistence.
- After a successful build, the final artifact descriptor is appended, and the canonical inventory hash is
  computed over the complete object-plan entries. No placeholder object or mutable identity refinement is
  produced.
- One fenced database transaction seals the complete object inventory and publication build together. On
  first execution it inserts all object rows, the build row, and the publication plan count/hash/sealed
  timestamp. On replay it verifies the complete canonical plan and build and returns the existing database
  identities; any pathname, descriptor, build, count, or hash drift fails closed as an object conflict.
- The build is owned by the publication. Attempt, generation, and Workflow run identify the execution that
  first sealed it and remain audit/fence facts rather than canonical build identity. A later attempt cannot
  redefine the build.
- The Workflow becomes claim, build and atomically seal, write/read-back the private artifact, publish public
  assets, then publish Registry. Compiler, archive, or sealing failure performs zero public or private Blob
  PUTs and never enters Registry preparation.

## [S4] Retry and recovery

- If no build is sealed, an attempt deterministically builds and seals one complete publication.
- If a build is already sealed, a later manual attempt reuses its persisted object IDs, inventory, and build.
  It may deterministically reconstruct bytes needed to complete an interrupted private-artifact write, but
  the reconstructed artifact and signed manifest must exactly equal the frozen build before any PUT.
- Retry resumes only incomplete delivery transitions. Verified objects are not re-read or rewritten, and a
  new attempt does not insert, mutate, or replace the sealed plan or build.
- Attempt lifecycle, reviewer-visible failure history, retry eligibility, cleanup ownership, Registry
  recovery, and lease fencing retain their existing observable behavior. Error classification continues to
  distinguish content/build failures, object conflicts, provider failures, and Registry failures.

## [S5] Current-only database baseline

- Drizzle schema, generated migration/baseline artifacts, PostgreSQL parity tests, domain decoders, writers,
  and every Workshop consumer move atomically to the final contract. Artifact identity columns are non-null
  for every object row, with kind-specific descriptor checks.
- No compatibility reader, dual write, staged migration, old placeholder acceptance, or data backfill is
  introduced. Existing local or Preview Workshop rows are deliberately outside the supported contract and
  require the existing fixed-target database rebaseline after the code is deployed to that environment.
- This feature performs no local or remote database rebaseline, deployment, publication retry, Registry
  publication, R2 mutation, or orphan cleanup. Those operations require separate authorization.
- R2 does not require wholesale rebaseline for this model change. Any obsolete immutable objects remain
  subject to the existing bounded cleanup ownership and are not expanded into this feature.

## [S6] Verification boundaries

- A failing-first persistence/service regression reproduces the architectural defect: build an artifact,
  fail later, register a new manual attempt, and replay publication preparation. The delivered behavior
  reuses the exact complete plan/build and contains no nullable artifact state.
- Domain and PostgreSQL tests reject absent or partial artifact identity and enforce immutable complete
  descriptors. Drift tests cover asset metadata, artifact identity, pathname, inventory count/hash, and
  signed build output.
- A production service regression proves compiler/archive/sealing failure causes zero public/private Blob
  PUTs and no Registry preparation. Workflow tests prove the new phase order and reviewer-visible failure
  classification without asserting incidental internal choreography.
- Verification includes focused Workshop unit/integration and Workflow/Worker suites, Workshop typecheck and
  lint, module boundaries, database schema parity, and the Cloudflare build because the change affects
  persisted Worker and Durable Workflow behavior.

## [S7] Out of scope

- No publication content, compiler rewrite, archive format, shared release pathname protocol,
  ReleaseDocument, Registry public protocol, signing policy, image normalization policy, or size limit is
  changed.
- No generic event-sourcing framework, resumable phase engine, second planner/compiler, provider abstraction,
  or compatibility layer is introduced.
- Public asset publication remains after a successfully built and hostile-verified private artifact. Tavern
  installation behavior and Wiki remain unchanged.

## Tasks

- [ ] T1: Establish current-only failing regressions — acceptance: focused domain/persistence tests expose
  nullable artifact identity and the separate plan/freeze lifecycle, while the real manual-retry journey is
  captured at the service boundary without weakening drift failures (covers: S1, S2, S6)
- [ ] T2: Replace placeholder planning with complete build input and object identity — acceptance: the pure
  planner derives assets/pathnames for the production builder, the final inventory is created only after
  artifact construction, and no current domain type/schema/codec accepts a missing artifact hash or length
  (covers: S2, S3; depends: T1)
- [ ] T3: Atomically seal the complete inventory and build — acceptance: one fenced persistence operation
  inserts or exactly replays the complete plan/build, never updates content identity in place, and rejects
  descriptor, pathname, count, inventory, or signed-build drift (covers: S2, S3, S4, S5; depends: T2)
- [ ] T4: Converge Workflow, retry, cleanup, and database consumers — acceptance: Workflow uses the
  build-and-seal result before any Blob PUT, later attempts reuse persisted identities and resume incomplete
  delivery, all Workshop consumers use the current contract, and database constraints admit no placeholder
  artifact rows (covers: S3, S4, S5; depends: T3)
- [ ] T5: Run fresh cross-boundary verification — acceptance: focused regressions, Workshop unit/integration,
  Workflow/Worker checks, typecheck, lint, module boundaries, schema parity, and Cloudflare build pass with
  observed command evidence, with any unrelated baseline failure explicitly identified (covers: S6;
  depends: T4)
- [ ] T6: Complete independent review and delivery record — acceptance: a fresh reviewer separately confirms
  spec compliance, correctness, and codebase consistency with no unresolved critical finding, and this
  document records the reviewed range and final evidence (covers: S2, S3, S4, S5, S6; depends: T5)
