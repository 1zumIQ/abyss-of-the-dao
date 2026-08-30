---
feature: workshop-publication-strategy-convergence
status: delivered
updated: 2026-08-21
branch: dev-cf
commits:
  - b593486f3a776c5bf0bc7ff758098fb7a9e45762
  - e518ac684
  - a0f39d3e0
  - 0897e35c8
  - e4bac1539
---

# Workshop Publication Strategy Convergence

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

- **Built:** converged the Workshop publication pipeline onto shared owners for image wire identity
  and budgets, complete frozen image metadata, reviewer-visible publication state, Dymod limits, and
  current PackageRelease closure. Provider adapters retain independent byte verification, while
  shared or persisted protocols no longer duplicate the governing policy.
- **Verified:** focused Catalog, Catalog Data, Workshop, Scripts, Workflow, Workers, Validation,
  Review, Publication, PackageRelease, migration, database-lineage, lint, typecheck, and module-boundary
  checks passed. The full pre-commit gate completed all 42 tasks, including Workshop's 489 files / 3741
  tests, Workflow's 8 tests, Workers' 18 tests, Catalog's 187 tests, and the 3412-source module-boundary
  check. Local `build:cloudflare` and `build:vercel` also passed; the first Vercel build attempt hit a
  transient Google Fonts fetch failure and passed unchanged on retry.
- **Reviewed:** independent read-only review of
  `e56180ed78d9c533abebfc348a6b310316d222f2..e4bac1539` found no remaining actionable correctness,
  ownership, or meaningful test gap. Review findings during delivery drove full WebP decode/VP8L
  enforcement, PostgreSQL microsecond-preserving activity projection, removal of duplicate image
  tokens and dead metadata models, caller-injected LQIP policy, and one shared wire-visible LQIP cap.
- **Boundary:** no deployment, push, publication retry, Registry publication or rebuild, Scripts
  release, database rebaseline, R2 mutation, or other remote write was performed. Real Cloudflare
  Images conformance remains a deployment-time operational acceptance boundary; any later remote
  Workshop rebaseline must cut over the complete database/R2/Registry/signed-byte reference closure
  under separate authorization.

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

## [S8] Remaining strategy ownership splits

The current audit found five additional places where one domain policy is represented independently at
multiple publication stages:

1. The image profile token names Sharp even on the Cloudflare provider path, and the semantic profile,
   provider parameters, persisted metadata, and returned-byte checks are not expressed as one current
   contract.
2. Reviewer operations and publication detail project different notions of current publication status.
3. Frozen Validation and Submission image identity omits `blurDataURL`, while Publication later reads the
   current database value and publishes it.
4. Workshop's archive build profile repeats the wire limits already owned by the shared Catalog Dymod
   protocol.
5. Current PackageRelease V3 validates itself by deleting current fields, fabricating a historical public
   artifact, and delegating through obsolete V2 and V1 models.

These are ownership defects. Hostile readers, provider readback, database constraints, and execution
fencing remain independent trust boundaries and must not be replaced with trust in an earlier stage.

## [S9] One current image normalization and metadata identity

- The shared Catalog Dymod protocol owns the cross-delivery-unit profile token, wire-visible image and
  `blurDataURL` limits, and wire schema. The Assets domain aliases that protocol identity and owns the
  provider-neutral Workshop normalization semantics: auto-orientation, scale-down without enlargement,
  static lossless WebP output, metadata removal, bounded dimensions/bytes, and a bounded static WebP
  LQIP. The profile token does not name a provider implementation. Catalog Data retains its independent,
  caller-injected normalization and LQIP profile because it is not part of the Workshop Dymod wire
  protocol.
- Sharp continues to request its native lossless WebP mode. Cloudflare Images continues to request
  WebP `quality: 100`, which Cloudflare's current official Images documentation defines as lossless, and
  `anim: false`. Provider adapters map the shared semantic profile to their own API and independently
  validate the returned bytes; no fictitious Cloudflare `lossless` option is introduced.
- The Cloudflare adapter verifies the actual LQIP bytes before embedding them. The shared publication
  verifier decodes and validates the frozen LQIP as bounded, static WebP rather than accepting only a
  syntactically valid data URL. Main-image hash, length, format, dimensions, staticity, and metadata
  checks remain independent.
- Validation and Submission asset sources use the complete current normalized metadata schema, including
  `blurDataURL`. Private and inherited source projections select it, canonical snapshot and Submission
  hashes bind it, and Review, artifact construction, and Publication planning compare the complete
  metadata identity through one exact helper rather than `Omit<..., 'blurDataURL'>` variants.
- The private-image PostgreSQL update guard includes `blur_data_url` in immutable normalized metadata.
  Current profile literals and generated migration metadata are rebaselined locally as one pre-launch
  schema; no optional field, dual token, historical reader, or compatibility wrapper is added.

## [S10] One reviewer-visible publication state projection

- Aggregate publication state remains the execution/fencing fact and latest attempt state remains the
  attempt lifecycle fact. Neither row is mutated merely to satisfy UI display semantics.
- A pure Publication domain projector owns reviewer-visible `status` and `canRetry` from aggregate
  status, latest attempt identity/status, active attempt identity, and database-clock lease expiry.
  Operations list and publication detail both call it.
- A succeeded aggregate with its terminal attempt projects `succeeded` and cannot retry. An exactly
  fenced running aggregate projects `running` and can retry only after lease expiry. Other legal
  non-terminal windows project the latest pending or failed attempt and remain retryable. Impossible
  aggregate/attempt/fence combinations fail closed as data-integrity errors.
- Reviewer-visible `updatedAt` is the maximum of publication and latest-attempt activity timestamps in
  both reads. Attempt history keeps its chronological presentation, and failure evidence is decoded only
  from the latest failed attempt. HTTP/browser schemas and UI components remain unchanged.

## [S11] Shared Dymod wire limits

- `@daoyuan/catalog`'s Workshop Dymod protocol remains the sole numeric owner of artifact, archive entry,
  manifest, entry document, README, CSS, payload, total uncompressed, path byte, and public release-image
  count/byte/edge/`blurDataURL` limits used across delivery units.
- Workshop build-profile and normalized release-image exports become direct aliases of the shared
  protocol values so existing owning modules retain clear names without retaining a second literal
  policy. Workshop continues to own ZIP construction metadata, build-profile validation, image
  normalization implementation, and entry-path classification.
- Compiler, archive builder/reader, Registry projection, and Scripts transport verification continue to
  enforce the limits at their distinct trusted or hostile boundaries. The change does not generalize
  unrelated Catalog limits or move Workshop runtime implementation into the shared package.

## [S12] Direct current PackageRelease closure

- PackageRelease remains a Workshop-only pre-launch, current-only Envelope V3. Its data schema directly
  declares the current private artifact, complete current asset metadata, build, authoring snapshot,
  relations, entries, and publication fields, then runs one current closure refinement.
- The refinement checks the real private artifact against its build and environment and checks public
  image destinations against the frozen plan, manifest, authoring identity, and object inventory. It
  does not synthesize a public artifact URL or remove `blurDataURL` to satisfy historical schemas.
- Dead PackageRelease V1 public-data and V2 private-data models, their issue-forwarding adapters, and
  unused exported types are removed after whole-repository consumer proof. This does not remove signed
  Dymod Manifest V1, ReleaseDocument V2, or shared Scripts/Tavern readers, which have independent
  lifecycles.
- Current tests must enter the V3 refinement rather than fail earlier on a stale Envelope version, and
  prove relation, source binding, asset uniqueness/current metadata, and private artifact drift are all
  rejected at the current model.

## [S13] Amendment verification and operational boundary

- Failing-first evidence covers the two legal reviewer-status disagreement windows and `blurDataURL`
  identity drift. Current PackageRelease tests are corrected so they exercise the intended V3 closure.
- Focused verification covers Catalog protocol behavior, Workshop Dymod/Publication/Validation/Review
  behavior, Cloudflare Images binding behavior, database rebaseline/current-lineage checks, affected
  typecheck and lint, module boundaries, and both local Cloudflare and Vercel builds because the change
  crosses provider and delivery-unit boundaries.
- This workflow performs no Preview or Production database rebaseline, R2 mutation, Registry rebuild or
  publication, publication retry, deployment, Scripts release, push, or other remote write. Those actions
  require separate authorization and must preserve the complete old-byte reference closure during any
  later operational cutover.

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
- [x] T9: Establish amendment regressions — acceptance: lifecycle tests reproduce start-failure and
  manual-retry list/detail disagreement; frozen image tests prove a changed `blurDataURL` changes
  Submission identity or fails later source matching; current PackageRelease drift cases reach V3
  closure checks (covers: S8, S9, S10, S12)
- [x] T10: Converge the current image profile and complete metadata identity — acceptance: both providers
  consume one provider-neutral profile, returned main/LQIP bytes meet its verified contract, Validation
  and Submission freeze complete metadata, all later source matches use one exact identity, and the
  private-image database guard rejects blur drift (covers: S9; depends: T9)
- [x] T11: Converge reviewer-visible publication state — acceptance: list and detail use one pure state
  projector and agree on status, retryability, and activity time after start failure, retry registration,
  live/expired running, and terminal success while illegal fence combinations fail closed (covers: S10;
  depends: T9)
- [x] T12: Make Catalog the sole Dymod wire-limit owner — acceptance: Workshop build-profile and public
  release-image values are direct aliases of the shared Catalog protocol limits and existing producer
  and hostile-consumer boundary behavior remains passing without a duplicate numeric policy (covers: S11)
- [x] T13: Replace historical PackageRelease validation adapters with one current closure — acceptance:
  V3 directly validates private artifact and complete current assets, obsolete V1/V2 PackageRelease
  models have no remaining consumers, and real current drift regressions fail for their intended
  invariant (covers: S12; depends: T9, T10, T12)
- [x] T14: Run fresh local cross-boundary verification — acceptance: focused tests, database contract
  checks, Catalog/Workshop/Scripts affected typecheck and lint, module boundaries, and local Cloudflare
  and Vercel builds complete with recorded results and no remote write (covers: S13; depends: T10, T11,
  T12, T13)
- [x] T15: Complete independent review and amendment delivery record — acceptance: a fresh reviewer
  separately confirms spec compliance, correctness, and codebase consistency with no unresolved critical
  finding, and this document records the reviewed range and final evidence (covers: S9, S10, S11, S12,
  S13; depends: T14)
