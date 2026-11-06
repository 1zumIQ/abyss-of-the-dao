# ADR: Workshop database canonicalization and pre-launch rebaseline

> Status: Implemented. Date: 2026-08-13. The remote cutover was completed before Workshop launched on 2026-08-30.
>
> Amendment (2026-11-03): the `db:rebaseline:*` operators, their `env:run:*` wrapper and the PostgreSQL 17 operator verifier were deleted after use; the commands below are historical. `db:verify-rebaseline` still checks the baseline lineage.
>
> Workshop is released. Rebaseline in this record is a completed pre-launch operation, not the current migration policy. Shipped SQL, journal, and snapshot lineage are immutable; append forward migrations under [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md).
>
> The historical Asset `expiresAt`, multi-hour upload, Raw, and GC policies are superseded by [immediate cleanup](../compose/spec/workshop-immediate-cleanup-rebaseline.md). Current upload intents have an absolute `uploadDeadlineAt` three minutes after creation. The canonicalization decisions remain effective.
>
> Sources of truth: [content platform](../architecture/workshop-content-platform.md), [schema evolution](../architecture/schema-evolution.md), and the [previous pre-launch baseline](./2026-07-27-workshop-prelaunch-database-rebaseline.md).
>
> This record does not authorize remote writes, database deletion, R2/Blob/Redis disposal, Workflow termination, deployment, push, or release. Every destructive operation requires separate authorization for the exact environment.

## Context

The source schema had 46 tables and 672 columns. Its 15 migrations produced 510 constraints, 210 indexes, 86 hardened functions, and 95 triggers. A previous rebaseline had already removed old migration history; the remaining complexity came from duplicated facts and transitive lineage, rather than migration age.

The same immutable facts were copied through `ValidationSnapshot → ValidationRun → Submission → ReviewDecision → ReleasePublication → PublicationBuild → PackageRelease`. JSON envelopes, flat columns, and child tables repeated the same payload and then used wide foreign keys, checks, read-time comparisons, and deferred triggers to prove equality. Workflow dispatch also crossed a normal transaction-to-network gap: database work committed before its external start could succeed.

The accepted pre-launch design allowed a broad refactor, loss of existing Workshop data, and an incompatible stop-the-world cutover. Table count is an outcome, not a target. Keep boundaries that express cardinality, ownership, hot versus cold writes, leases, execution fences, and commit closure.

## Decision drivers

- Each business fact has one canonical owner; other representations are removable read projections.
- Prefer direct parent foreign keys and third normal form. Keep projections required by identity, indexes, uniqueness, typed references, or stable public paths.
- Keep PostgreSQL transactions atomic. Network side effects require explicit, diagnosable failure and retry semantics.
- Zod codecs own complete JSON structure, current-version writers, canonical hashes, and fail-closed readers. Database constraints retain relational identity and bounded payload size.
- A reset must remain stoppable and verifiable, including the treatment of external objects.

## Decision

### Target source ownership amendment, 2026-10-25

The [capability-package specification](../architecture/capability-package-boundaries.md)
assigns the single schema, immutable migration lineage, database clients and
transaction primitives to target `@daoyuan/database`. Editor, Validation,
Review, Publication, Registry, Assets and Workshop Governance own their respective
queries, mutations and repositories, including atomic operations across their
required facts. They share the database transaction instead of duplicating a
schema or introducing per-package databases. Workshop App supplies configured
connections and delivery bindings. This is an ownership target, not a new
rebaseline or evidence that extraction is complete; the canonical facts, lock
order, fencing and historical cutover evidence below remain applicable.

### 1. Remove proven redundant tables

Remove `workshop_configurations`, `workshop_review_feedback`, `workshop_validation_rules`, and `workshop_validation_ruleset_rules`. The initial consolidation result was 42 tables; do not weaken constraints to reduce this further.

`/workshop/api/configurations/**` keeps its retired response. Review feedback is owned by `workshop_review_decisions.details_envelope`; its ordered, bounded array is covered by `detailsHash` and validated before write and after read. Database checks retain version, outcome, length, and total byte limits. Rules are code-owned; `workshop_validation_rulesets.descriptor_envelope` remains the immutable provenance ledger for ordered rule identity, version, definition hash, severity, and target.

Keep these useful table boundaries:

| Boundary | Reason |
| --- | --- |
| publisher profile / profile usage | Low-frequency identity and security facts must not share the hot quota counter and lock row. |
| validation admission windows | Short-lived rate limits have a distinct lifecycle and write frequency. |
| entry / asset identities | Typed foreign keys are stronger and simpler than a polymorphic discriminator table. |
| security / package audits | Different subject foreign keys, cascade rules, access rules, and query consumers; use a read-only `UNION ALL` if a combined view is needed. |
| package release / authoring snapshot | Public availability rows stay small; private, large, immutable authoring content is cold data. |
| Registry head / snapshots | A single hot CAS pointer references immutable history. |
| cleanup sources / batches | Real relational membership and references must not become JSON arrays plus hand-written referential integrity. |

### 2. Assign one owner to each immutable fact

| Fact | Canonical owner |
| --- | --- |
| Validated candidate envelope, content hash, and bytes | Validation run |
| Frozen publication/build plan | `workshop_release_publications.input_envelope` and `input_hash` |
| Fenced execution result | `workshop_publication_builds.build_envelope` and `build_hash`, bound by `buildPlanHash`, `buildProfileHash`, and `objectInventoryHash` |
| Public release identity, manifest, artifact reference, availability | Package release |
| Verified physical object descriptor | Release publication object |
| Review reason and feedback | Review decision |

Package releases remove `buildPlanEnvelope`, `buildPlanHash`, `buildEnvelope`, `buildHash`, and `buildProfileHash` copies, and join by `releasePublicationId`/`buildId`. Submissions join their validated candidate through the run. Review audit events keep event metadata and join the decision through unique `auditEventId`; audit kinds without another domain owner keep their own details.

Detached cleanup instructions are an exception: they must remain executable after source aggregates are deleted and therefore retain destination and identity copies.

### 3. Keep direct lineage and required projections

| Table | Retained relationship and facts | Removed transitive copies |
| --- | --- | --- |
| validation runs | `snapshotId`, `rulesetVersion`, report/candidate, execution and dispatch metadata; reusable partial unique `(snapshotId, rulesetVersion)` for queued/running/completed | package/work-item/draft/revision/snapshot hash/ruleset manifest hash |
| submissions | `validationRunId`, package/work-item/package ID/version, `contentHash`, bounded review queue summary; narrow `(validationRunId, contentHash)` binding | candidate envelope/bytes, draft/snapshot/ruleset/report lineage |
| review decisions | submission, package audit/index projection, outcome/reviewer/details/audit/time | work-item/snapshot/validation/ruleset/report/content/package-version lineage |
| review claims | submission and claim/lease facts | other package/work-item/snapshot/version projections |
| release publications | approval decision, submission, package record/version, planned release ID, `objectPlanCount/objectPlanHash/objectPlanSealedAt`, input/state/lease | work-item/snapshot/validation/ruleset/report/content/package ID lineage |
| package releases | publication/build, package record/version, public content hash, summary/manifest, artifact object, availability | upstream approval/validation lineage, authoring snapshot hash, plan/build copies, physical descriptor |
| authoring snapshots | release, source submission/content hash, immutable snapshot envelope/hash | package record projection |
| publication objects | publication, pathname identity projections, object/attempt fence; three-column publication binding | package ID |
| release assets | release/package/asset/object identity, `label`, `virtualPath` | physical Blob/hash/normalizer/MIME/dimension/byte/blur/store/path/URL/ETag copies |
| private image references | typed identity and object-content binding; submission directly references its parent | submission package/snapshot transitive columns and five-column snapshot-source FK |

Preserve `(releasePublicationId, attemptId, workflowRunId, generation)` as an execution fence. Ordinary lineage references should be one to three columns; explicitly allowlist wider typed or fencing constraints. Every retained projection needs a real index, uniqueness, FK, or public path consumer. Bind it to its immutable parent with a narrow composite FK; use a deferred commit constraint only when a cross-layer immutable chain makes copied columns worse.

Cascade only root-owned children with the same aggregate lifecycle. Promotion, provenance, audit, and published objects default to `NO ACTION/RESTRICT`. Referenced keys must have exactly matching unique constraints. Repeated joins with at least three consumers may share a non-materialized read projection or typed Drizzle query builder; do not create another lineage table.

`reviewQueueSummaryEnvelope` is a bounded keyset/list projection generated from and bound to `contentHash`. Other consumers join the full candidate. Completed/failed run reports, candidate, counts, and completion timestamps are immutable. Dispatch/claim fields change only while queued/running under their fence. Authoring snapshots are immutable after insertion. Promotion retains a deferred invariant proving immutable image-reference sets match.

### 4. Physical objects have one ledger

Publication objects own planned → written → verified state, provider identity, and attempt fencing. Releases retain `artifactObjectId`; release assets retain `objectId + label + virtualPath`. Read store/path/URL/download URL/ETag/SHA-256/bytes/content type/normalizer/dimensions/blur from the object ledger.

Finalization must prove that every referenced object belongs to the same publication, has the correct type, and is verified. Referenced object rows become immutable after successful release. Registry objects retain their separate signed snapshot lineage.

ManifestEnvelope, ReleaseDocument, and Registry Index keep hash/length/path/locator fields required by their signed wire contracts. They are immutable publication snapshots generated and checked from verified objects, not writable operational object ledgers.

### 5. Registry head is the sole current pointer

The head contains `trustDomain + snapshotId + revision + updatedAt`; snapshot/revision owns database CAS. Remove copied environment/generation/index/descriptor/ETag fields and narrow the FK to `(trustDomain, snapshotId)`.

Snapshots retain immutable `published` history, replacing `current/superseded`. Publishing marks a ready snapshot published and atomically advances the head; old published rows remain untouched. Determine currentness by joining the head; remove the `status = 'current'` partial unique and `supersededAt`.

Rename snapshot `currentEtag` to `publishedPointerEtag`, and merge `pointerSwitchedAt` into `publishedAt`. These are external pointer CAS evidence. Read the next expected ETag through the head and verify it with head revision.

### 6. Envelopes retain minimal relational binding

Frozen source/input envelopes remain canonical content. Flat columns exist only for queue selection, FK/unique, query, and CAS. Remove checks that duplicate full lineage, while retaining schema version/kind, row and direct-parent ID, idempotency/planned release identity, and codec-compatible byte limits.

Domain codecs validate every union branch, canonical hash, and unknown future version before write and after read. This does not permit flat columns and JSON content to contradict each other.

### 7. Retire only unreachable internal database readers

The completed reset removed old database-only publication execution v1/`legacy_unconfigured`, source envelope v1/v2, and constant retention/execution version columns. Draft base-only storage remains a live path.

A usage audit must prove an internal reader does not also read public or externally retained bytes. Registry Index v1/v2, signed RegistrySnapshot, ReleaseDocument, `.dymod`, and retained R2/Blob formats were outside this removal scope. Current upload lifecycle is governed by the superseding immediate-cleanup specification.

### 8. Preserve bounded PostgreSQL transactions

Keep profile/usage initialization with its mutation; draft CAS/slices/quota/private refs; validation preparation/admission; submission promotion; review decision/audit/claim/workflow/publication attempt; release/object closure/work-item state; and RBAC/security revision/audit atomic.

Pass the same `WorkshopDatabaseTransaction` through the closure. Nested top-level transactions are forbidden; local rollback uses a savepoint. Do not call Workflow, R2/Blob, HTTP, or other network providers while holding the transaction.

Authenticated mutations first lock the actor profile at the identity boundary, then use `package root → profile_usage (sorted profile IDs) → work item → draft/submission/publication → attempt/object/child`. Maintenance begins at package root. Identity-only operations use their own profile/role/audit order. Sort multiple IDs canonically; never acquire a package/usage lock after a business child. Idempotency unique, state reread, CAS, and audit insert belong to one transaction. Retry only database closures without external effects.

### 9. Dispatch immediately after commit and retry explicitly

Validation queued rows and Publication pending attempts are the work authority; there is no generic Workflow outbox or automatic dispatch consumer. Commit database work first, then dispatch the exact business ID outside the transaction. Record acknowledgement/run ID without pretending a committed command rolled back when provider start fails.

A dispatcher claims in a short transaction, invokes the provider outside it, and settles under the lease/fence. Only one database winner may execute. A valid-lease Validation start failure terminates the same queued run with canonical `workflow_start_failed`, `startedAt = null`, and released active quota. A late failure cannot overwrite a running first-step winner. Exact queued replay explicitly dispatches again; the author creates a new run for a failed current snapshot/ruleset. Reviewers retry Publication through `POST /workshop/api/review/publications/:releasePublicationId/attempts`.

There is no automatic scan, reconciliation, Workflow dispatch Cron, backlog readiness gate, or monitor-triggered start. The three heavy maintenance Crons remain `10 */2 * * *`; Neon-touching Better Stack monitors remain every 30 minutes. The three-minute Validation deadline bounds an execution and is not a recovery SLA.

Cloudflare uses a business-ID-derived deterministic instance ID. Vercel may create duplicate provider runs, but Validation claim and Publication attempt/generation fencing admit only one winner before R2/Blob/Registry effects. Failures persist only stable classification/code and browser-safe messages, never tokens, provider payloads, or arbitrary exception text. Retries never rewrite completed reports, approvals, or published releases.

### 10. Keep minimally sufficient integrity

Retain relational PK/unique/FK/check, immutable guards, leases/generation/workflow fences, and cross-row transaction closure. Deferred SQL covers only what Drizzle cannot express. Remove duplicate-lineage equality triggers, duplicate-payload checks, dead objects, and trigger logic expressible as ordinary constraints.

Each retained custom function/trigger is registered with its owning invariant and call relationships. Test each distinct invariant at the narrowest meaningful behavioral layer; function count is not a test quota.

## Rebaseline contract

This was an incompatible stop-the-world cutover, not cross-system atomic deployment. Code, schema, baseline/integrity, tests, and tooling formed one indivisible artifact. The runner rejected the old 15-entry lineage as `legacy-lineage-rebuild-required`. Preview and Production were independent, stoppable operations, with Preview first.

The initial pair assigned Drizzle-expressible enum/table/key/check/index/FK structures to baseline and final hardened/deferred SQL to integrity. Forward-only evolution resumed after launch.

Verification has four layers: immutable source provenance; a reviewed per-object source→target diff; PGlite/official PostgreSQL 17 target parity, schema/snapshot ownership, and second apply zero; and behavior for URL/API/Auth, winners/fences, rollback, start failure/explicit retry, and authenticated Registry adoption. Old and new schemas intentionally differ. Do not overwrite the historical `workshopPrelaunchCatalogReference` or refresh unknown differences into success.

Relevant commands are `db:check`, `db:verify-rebaseline`, `db:verify-current-lineage`, `db:verify:pg17`, Workshop tests, root `pnpm check`, and both platform builds. Security verification covers enabled triggers, validated constraints, valid/ready indexes, invoker functions with fixed `search_path`, object owner/ACL/default privileges, and no accidental expansion of EXECUTE grants.

## External cutover

### 1. Fresh preflight and go/no-go

Immediately before each environment operation, independently prove exact Neon database/role/session/journal identity, deployment and Workflow freeze, zero active writers/transactions/non-terminal work, full object inventories, and exact old/new artifact identities. Reauthenticate public Registry pointer/descriptor/Index/object ETag/hash/length and establish an actual reconstruction path. Preserve cleanup ledgers until external object disposal is complete. Verify author Validation and reviewer Publication retry entry points, permissions, and fences in the target environment, and have exact rollback commands and their operator ready before go/no-go.

Empty-history adoption is not a backup for a business Registry: it cannot reconstruct publisher ownership, authoring snapshots, artifact ledger, and later generation facts. A nonempty Registry is no-go unless a separate canonical export/transform/import is designed and verified, or its exact destructive reset is separately authorized. Preview's 2026-08-14 preflight proved an empty package Index and environment-dedicated buckets; its exact R2 reset was separately authorized.

Any uncertain writer freeze, identity/journal/catalog/role mismatch, unverified Registry reconstruction, or orphan-producing object disposal blocks reset.

### 2. Fixed environment operator contract

```sh
# Read-only evidence and go/no-go for the explicit historical reset operation.
pnpm workshop:db:rebaseline:preview --destructive-reset
pnpm workshop:db:rebaseline:production --destructive-reset

# Requires separate authorization for the exact environment.
pnpm workshop:db:rebaseline:preview --destructive-reset --apply
pnpm workshop:db:rebaseline:production --destructive-reset --apply
```

The thin entries fix their own Neon, Worker, Hyperdrive, Workflow, and R2 identities. Shared internal code is environment-neutral; there is no arbitrary destructive target CLI. Missing operation, old `--asset-in-place`, `--force`, dynamic resource names, glob buckets, or cross-environment overrides fail closed. Dry-run writes nothing and emits no credentials or full object-path inventory.

Each run freshly checks the complete current journal/hash/waterline, catalog, target commit/tree/journal/manifest, live bindings/deployment/Workflow activity, connection/transaction activity, all table and external ledger counts/fingerprints, and complete cursor-paginated dedicated public/private bucket inventories. `quarantine/` is a logical private-bucket namespace. Exact current targets receive idempotent verification; other provisioned lineages require the full reset gates, without a guessed historical source matrix.

Apply uses a versioned persisted control record, environment-unique session advisory lock, default read-only fence, and fresh-connection readback. Reject role-level read-only overrides. Its order is fixed:

1. Rerun preflight immediately before action; acquire lock/control and persistent fence.
2. Read `workshop_image_upload_intents.upload_deadline_at` from the actual provisioned schema; require an ordinary non-null `timestamptz` and wait through its maximum plus five seconds. Ten minutes is an abnormal-deadline rejection bound, not a fixed delay.
3. Recheck zero active Workflows, non-idle connections, open transactions, and non-terminal work; fully inventory both fixed buckets and retain database ledger evidence.
4. Delete exact external objects and read back both buckets empty. Only then reset database catalog/journal.
5. Apply the complete target journal; verify security, target catalog, PostgreSQL 17 parity, and second apply zero.
6. Require 100% live Worker traffic on the matching raw-catalog compatibility tag. If absent, retain the fence at the database-baselined checkpoint, explicitly deploy the same artifact, and resume the same `--apply` without repeated purge/reset.
7. Open only a restricted Registry write window, guarding other Workshop tables against DML/TRUNCATE. Reuse the single publisher to build authenticated empty Registry; restore read-only immediately.
8. Verify database, Registry pointer/descriptor/Index/object ledger, R2, health, environment-specific readiness, and public Registry API.
9. Remove temporary controls/guards and restore default writes only after all gates pass. Run separate normal acceptance/log observation before restoring entry points.

The completed pre-launch rebuild used Preview evidence before a separately authorized Production rebuild. That operation-specific sequence is historical, not a prerequisite for current Production migrations or releases. Authentication-dependent business smoke tests were separate acceptance work, not an implicit fence-release gate.

### 3. Rollback and irreversible boundaries

Before the first R2 delete, an identity-checked operator can safely remove the fence without lost data. After that delete, retain the environment stopped and the database ledger; complete the operation or restore verified same-environment object backups. Never start database reset after a failed purge.

After reset, continue the fixed target or restore an explicitly verified same-environment database/object backup. Never borrow another environment or Production data. After writers resume, new data prevents lossless automatic rollback; prefer a forward fix. Another destructive rebuild needs separate authorization and accepts subsequent data loss. Database rollback never rolls back R2/Redis. Without verified backups, purge/reset are irreversible.

Failures retain stable redacted `code; stage=...; causes=...`, preserve provider causes at their stage, and aggregate operation/rollback/unlock/release/cleanup failures with `AggregateError`. Never swallow failures or emit provider responses and secrets.

## Completion evidence

The identities below are historical evidence, not permission to repeat an operation or claims about current remote state.

### Source provenance

Source commit: `74b3d179319e103d1fd6102c0906bb4770691eb6`; migration tree: `b3f75dc87705e07ddcd6ed1f80bedeb02d1df9fd`; 15-entry journal SHA-256: `b45c17e00aebf3b1979ceea3854c98a833fa9822e8a0f7e2f7879d06471995c5`; waterline `20260727123247_contract_authoring_draft_slices.sql`: `7251e29c6d4df1fc03914e5a2a9cd8c6c663644148a36a397662b987365affdb`. Source catalog: `e85429dd33137e8a095a6d2fa233a58416abb6b46752cb3f35203d7d8a9a2d1d`.

The journal SHA-256 for the two-entry baseline/integrity pair was `bd896ce3cc1300ecc88a267c788fc3cc398007a54076c771f84fd1fe2a25ac0d`. The 2026-08-26 dispatch amendment had baseline `cee239cec80f2eb802fc86f46ccc5851288b82606a46369025194a0b1834b676`, integrity `9c048a27953bb290d2264263bd34a29d944a5d67ae143d04c96b08c6080a13ea`, raw catalog `d42a53af5bccb038be7a881c6f6aa6597bda79365acc496518a1f550738a8136`, and normalized runtime catalog `29eb7ca5ba3fb5b52bc0d00341b5e85486d8b2bc9771523f365012826557184c`. Its 42 tables/550 columns/465 constraints/198 indexes/83 functions/100 triggers and 741 reviewed differences were verified across PGlite and PostgreSQL 17.10. Diff manifest: `8faf87deae8de8c86bf464f0da33326b65a5f27de8a52d81cb5696d7a040099f`; reference: `c52cbe9bc9098670b261e3008253f97270052a3a0b8552a707e3b3f4d6506434`.

### 2026-08-29 single-baseline amendment

Before launch, event-driven Asset and successful-publication private-owner migrations were absorbed into the final pair. Destructive reset made old Raw/GC staging, terminalization, quota/outbox recalculation, and owner backfill unnecessary. There was no reader alias, dual write, or in-place journal adoption.

| Artifact | SHA-256 |
| --- | --- |
| baseline | `fcb07f8ba07f29c0fef3126313eaba8e21aed68d04e723872d5f9cf5cfbc3e9c` |
| integrity | `3ed48a93f11df1a0bb4c5ff447cab536ce8b0f67a4a8187900499616446be3d1` |
| raw catalog | `c29dd88b59c5bcbe0a367bc1aac5d719a6ce3f5eb3aaf65a0b9052519888797a` |
| normalized runtime catalog | `5b368024424c74f5a660f4c1f7bea36f77e8b4a02f2b80dbbdf25d466b04db13` |
| reviewed 840-object diff | `49db1ca7ea21ff005516b8602d529b6f5ae272c3faf4369c59d0c12c9147b80a` |
| reference | `fcfa2a9075d50324171a885a3caca9cbd383c1abb1933b5e179b9b26009bb69f` |

Compatibility tag: `workshop-db-c29dd88b59c5bcbe0a367bc1aac5d719`. Final catalog: 43 tables, 539 columns, 465 constraints, 196 indexes, 81 invoker functions with fixed search paths, and 99 enabled triggers; constraints/indexes were valid. The fixed 15-entry source provenance did not change. PGlite fresh apply two/second apply zero, catalog/reference/current-lineage parity, PostgreSQL 17.10, root check, and Cloudflare build passed. Two entries were this delivery's result, not a permanent migration count contract. The complete journal remains authoritative.

That amendment itself performed no remote rebuild. Previously provisioned databases could not reach its target via ordinary migrate, journal adoption, or replaying the last migration; the fixed-environment full reset procedure was required. The later pre-launch cutover completed before 2026-08-30.

### Cloudflare Preview completion evidence

The separately authorized 2026-08-14 Preview operation resolved project `polished-frog-76125629`, endpoint `ep-long-resonance-azzgl69w`, database `neondb`, role `neondb_owner`, PostgreSQL `17.10`, Worker `daoyuan-workshop-preview`, dedicated public/private buckets, Hyperdrive, and Workflows. They did not collide with Production. Active Workflows, non-idle connections, open transactions, and non-terminal work were zero.

Initial source was 15 entries, 46 tables, 419 normalized objects. Public inventory was one object/641890 bytes with fingerprint `7922ab3e3481a236916d76ea0e56870163489bb18025081543c0c9d2e5eff9d2`; private was five objects/1093507 bytes with `22a78459d83c4fdbfd681bca1353286504e274ec301fc60fb1a545e647b3916d`.

Operation `938019e5-bcd4-4eb3-894e-f58f7d77671c` purged exact objects, reset the database, applied the pair, and proved second apply zero. Raw catalog was `01da66d04d6e157207cb21e39d67ba2ad36707b80881b603f395a1b83c49194c`; runtime normalization was `59a25f7edaf1f327cec158d52892db583a92d70c69c16673a26dc45bbc6273af`. Provider owner/ACL were separately checked and not hidden by normalization.

The first run stopped at the compatibility checkpoint. Deployment `e8b20381-5598-457c-8f65-a7125da1077f`, version `d48f354c-e6d1-4abf-8b6a-aa59470e48aa`, carried 100% traffic and tag `workshop-db-01da66d04d6e157207cb21e39d67ba2a`. Resume did not repeat purge/reset/migrations.

The sole Registry publisher produced an authenticated empty Registry: one head/snapshot/descriptor/index object/request, succeeded request, verified object, and published snapshot. Public R2 contained only the 641890-byte Index; private R2 only the 593-byte `workshop-static/registry/v1/current.json`; there were no missing-ledger or unledgered objects.

Health returned `204`, Preview readiness its expected `404`, pointer `200`, and packages API `200`. Live tail on that version showed `ok`, no exceptions, and no logs. Final dry-run reported `state=complete`, `disposition=idempotent-verify-only`, and no blockers; controls/guards were removed and default read-only was off. No authenticated create/upload/publish smoke was included. Production was not modified by this Preview operation.

## Consequences

Canonical facts, narrow references, single-owner Registry currentness, and bounded transactions reduce equality machinery without weakening integrity. The cost is more explicit joins and a broad ownership refactor. Workflow start failures require author/reviewer action. Historical cutovers involved downtime and irreversible boundaries; post-launch changes use append-only migration and reachability-based compatibility.
