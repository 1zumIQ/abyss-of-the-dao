---
feature: workshop-publication-atomic-build-sealing
status: delivered
updated: 2026-08-20
branch: dev-cf
commits:
  - 999d717ac83a5635415925c1956fa0237110db70
  - bbdb579a6a7db79e878ce3b0c26df2a8a326e770
  - 9b3f74126ec32e9eb8ac6e047d6487e33b762fd7
---

# Workshop Publication Atomic Build Sealing

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

Delivered a current-only publication model in which the production artifact is built and hostile-reader
verified before the complete object inventory and build are sealed in one fenced transaction. Artifact
objects now enter persistence with a complete SHA-256/byte-length identity and always use the private
store; the old nullable placeholder, identity-refinement lifecycle, legacy planning phase, public-artifact
branch, and associated compatibility semantics have been removed from domain, cleanup, persistence,
database, and test fixtures.

Manual retry now reads the sealed build first. A verified artifact returns its durable identity before
planning, signing-key resolution, compilation, or private Blob access; an incomplete artifact delivery may
reconstruct bytes only when the complete manifest/artifact replay exactly matches the frozen build. The
shared sealed-build closure validates publication/build/object hashes, artifact identity, asset object IDs,
and every ledger row. PostgreSQL immediate and deferred constraints independently reject objects-only,
objects-plus-build-without-seal, and objects-plus-seal-without-build transactions. Planning inconsistency is
reported as a stable non-retryable content-build failure rather than retryable infrastructure failure.

Verification evidence:

- Failing-first domain regression: the former schema accepted a nullable artifact descriptor; the current
  contract rejects it.
- Focused publication/Registry verification: 6 files, 62 tests passed before final convergence; the final
  publication persistence suite passed 17/17 including manual retry, six independent replay-drift
  dimensions, corrupted sealed-build readback, and three partial-transaction failures.
- Workshop unit suite: 489 files, 3,727 tests passed.
- Durable Workflow suite: 8 files, 8 tests passed; Cloudflare Worker suite: 6 files, 16 tests passed.
- Workshop typecheck passed all four TypeScript configurations; Workshop lint passed with zero warnings.
- Database generation reported no schema changes, migration contract remained exactly two migrations, and
  PostgreSQL 17 current/replica/PGlite parity passed with zero differences and idempotent second apply.
- Module boundaries passed for 3,410 production sources. The affected monorepo pre-commit suite passed all
  42 tasks. The Cloudflare build passed its five stages during implementation verification.
- Independent review examined the effective implementation range
  `e4f3ece689e6143cbb8485dd6ed76cea51476d45..9b3f74126ec32e9eb8ac6e047d6487e33b762fd7`.
  Three review rounds drove closure of retry, database, store-policy, classification, and verification gaps;
  the final round reported no remaining Critical, High, Medium, or Low finding.

No deployment, remote database/R2 mutation, rebaseline, Registry publication, or publication retry was
performed. Because the Workshop-only baseline changed in place, each environment must deploy this code and
then use its separately authorized fixed-target database rebaseline before serving Workshop traffic. R2
does not require wholesale rebaseline.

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

- [x] T1: Establish current-only failing regressions — acceptance: focused domain/persistence tests expose
  nullable artifact identity and the separate plan/freeze lifecycle, while the real manual-retry journey is
  captured at the service boundary without weakening drift failures (covers: S1, S2, S6)
- [x] T2: Replace placeholder planning with complete build input and object identity — acceptance: the pure
  planner derives assets/pathnames for the production builder, the final inventory is created only after
  artifact construction, and no current domain type/schema/codec accepts a missing artifact hash or length
  (covers: S2, S3; depends: T1)
- [x] T3: Atomically seal the complete inventory and build — acceptance: one fenced persistence operation
  inserts or exactly replays the complete plan/build, never updates content identity in place, and rejects
  descriptor, pathname, count, inventory, or signed-build drift (covers: S2, S3, S4, S5; depends: T2)
- [x] T4: Converge Workflow, retry, cleanup, and database consumers — acceptance: Workflow uses the
  build-and-seal result before any Blob PUT, later attempts reuse persisted identities and resume incomplete
  delivery, all Workshop consumers use the current contract, and database constraints admit no placeholder
  artifact rows (covers: S3, S4, S5; depends: T3)
- [x] T5: Run fresh cross-boundary verification — acceptance: focused regressions, Workshop unit/integration,
  Workflow/Worker checks, typecheck, lint, module boundaries, schema parity, and Cloudflare build pass with
  observed command evidence, with any unrelated baseline failure explicitly identified (covers: S6;
  depends: T4)
- [x] T6: Complete independent review and delivery record — acceptance: a fresh reviewer separately confirms
  spec compliance, correctness, and codebase consistency with no unresolved critical finding, and this
  document records the reviewed range and final evidence (covers: S2, S3, S4, S5, S6; depends: T5)
