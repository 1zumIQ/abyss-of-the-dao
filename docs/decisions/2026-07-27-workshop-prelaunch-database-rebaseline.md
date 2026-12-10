# ADR: Rebuild the Workshop database baseline before its first public release

> Release amendment (2026-08-30): Workshop is released. This is a historical record of pre-launch consolidation. Shipped SQL, journals, snapshots, and migration identities must remain immutable. Follow [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md).
>
> Status: Implemented; Preview and Production remotely verified.
>
> Date: 2026-07-27; implementation closed 2026-07-28.
>
> Specifications: [Workshop quality hardening](../architecture/workshop-quality-hardening.md) and [content platform](../architecture/workshop-content-platform.md).
>
> Baseline amendment (2026-08-14): This 15-migration lineage was superseded by [database consolidation](./2026-08-13-workshop-database-consolidation-rebaseline.md). At that amendment, local consolidation artifacts were complete but remote cutover was pending, so remote databases retained the old lineage until cutover.

## Context

Eight days of internal development produced 25 migrations totaling about 744 KiB. The remediation authorization permitted discarding only the freshly identified Workshop Preview and Production databases; it did not cover Blob, Redis, or other resources. Read-only Preview preflight at `2026-07-27 09:41:06 UTC` found PostgreSQL 17.10 (`170010`), a 25-entry journal ending at `2026-07-26T03:10:29.698Z`, and 38 rows across 43 tables, 19 nonempty. No row contents were read; the database could not be assumed empty.

On 2026-07-28 the user explicitly removed the Preview credential-rotation/old-value-invalidation prerequisite, accepted the remaining credential risk, and separately authorized the required GitHub writes, Workshop deployments, and exact database rebuilds. Automatic GitHub Quality remained disabled; `pnpm verify:local` and pre-push owned the external-action gate. This historical authorization is not reusable authority for future destruction.

Execution froze writers, Cron, Workflow, maintenance, and deployment; repeated identity/version/journal/role/locale/connection/count preflight; rebuilt and accepted Preview, then Production; and restored ingress. Both environments used PostgreSQL 17.10, journal 15, and catalog difference 0. Registry adoption left one head/object/request/snapshot row each with request `succeeded`; Production authoring/downloads/registry readiness returned `204`. Exact remote evidence belongs to `E-REMOTE-001` and `E-REMOTE-002` in the living specification.

`20260725214403_broken_sister_grimm.sql` added a `NOT NULL` column without a default to an existing table. It was present in Preview's journal but would fail on an earlier database containing image rows. Drizzle also applies all pending migrations in one transaction, making historical backfills, indexes, trigger replacements, and strong locks a costly fresh-install path. Drizzle cannot fully represent the PostgreSQL functions, triggers, and deferred invariants, so regeneration alone is insufficient.

## Decision drivers

Remove known faulty pre-launch history before Production data must be retained; create the final structure directly; preserve database invariants and least privilege; restore immutable forward-only migration history afterward. Destruction must remain explicit, environment-specific, and stoppable, never automatic in build/deploy. No permanent squash framework is needed.

## Considered options

### 1. Retain history and add preflight

Rejected: the faulty migration and long intermediate transactions remain.

### 2. Rewrite already applied migrations in place

Rejected: databases that applied the old journal would diverge silently from repository history.

### 3. Create a relational baseline and final integrity migration, then rebuild each environment under prerequisites

Accepted: separate declarative structure from handwritten invariants while preserving runtime behavior. Recheck target identity and credentials immediately before each external action.

## Decision

1. Replace the 25 SQL migrations, snapshots, and journal with a relational baseline generated from the current TypeScript schema.
2. The baseline owns enums, tables, columns, keys, indexes, and representable checks. It bootstraps `workshop_utf16_length` and `workshop_try_public_display_name` for fresh-table checks. The explicitly tested structural exception `workshop_release_publication_objects_asset_fk` remains `DEFERRABLE INITIALLY DEFERRED`, which Drizzle snapshots cannot represent.
3. The following integrity migration owns the other 75 final PostgreSQL functions, regular/constraint triggers, deferred cross-row/transaction invariants, and objects not faithfully expressible in Drizzle. Neither old nor new SQL contains `GRANT`, `REVOKE`, or `ALTER DEFAULT PRIVILEGES`; inventory actual owner/ACL/default privileges without inventing runtime/operator grants.
4. Extract final definitions from the fully replayed old catalog; do not concatenate intermediate functions, temporary backfills, trigger disable/enable steps, or superseded constraints.
5. Verify fresh execution in PostgreSQL 17 and PGlite and catalog parity for columns/types/nullability/defaults, keys/checks/indexes/FKs, functions/triggers/deferrability/enabled state, ACL/default privileges, and schema/snapshot agreement. Exclude PostgreSQL 18's representation-only `pg_constraint.contype = 'n'`; compare `columns.not_null` semantics. All 77 final functions remain `SECURITY INVOKER` with `search_path = pg_catalog, public, pg_temp`. Normalize only exact allowlisted search-path headers and independently reject unhardened or `SECURITY DEFINER` functions.
6. Replace tests of removed filenames/intermediate states with fresh creation, catalog contracts, transactional invariants, and real later expand/contract upgrades. Preserve surviving business-invariant integration tests.
7. Require `db:check`, `db:verify-rebaseline`, `db:verify-current-lineage`, `db:verify:pg17`, Workshop unit/integration, module boundaries, and Production build before external action. Passing tests does not waive writer freeze, fresh preflight, or authorization.
8. External order: freeze all writing ingress/Cron/Workflow/maintenance/deployment; record per-environment identity, PostgreSQL major, UTC observation, journal waterline, query/version, table counts, `current_schema() = public`, and controlled session search path; obtain a data-disposition decision for nonempty data; rebuild Preview and verify schema/readiness/flows; rebuild Production with the same journal and verify; restore ingress. Empty observations apply only to the immediately following action in that freeze window.
9. The exact historical conditional authorization covered only the two identified Workshop databases. It excluded Blob, Redis, other databases, and copying application credentials to bypass Sensitive Environment Variable controls. Local gates/deployment gates preceded Preview-to-Production execution; no other resources were deleted.
10. The rebaseline exception ended after both rebuilds. The new baseline and all later migrations are immutable; subsequent changes use short expand/backfill/validate/contract migrations.

### Post-baseline phase ownership

Review-queue projections, validation execution limits, image normalization permits, and authoring Draft slices introduced after the initial pair remain forward migrations. Image permits are an additive expand. Changes tightening historical rows must separate `expand -> backfill -> validate -> contract`; do not mix full-table mutations, validation, `SET NOT NULL`, and trigger replacements into expand. Keep old constraints until contract; backfill only `NULL` and never overwrite newer writer values.

Draft's insert initializer accepts older writers without base identity during expand. After contract, it still supplies defaults and enforces initial base-identity equality. The authorized freeze/rebuild could run phases consecutively, but each phase retains its transaction, timeout, exact failure journal prefix, and old/new writer compatibility.

Snapshots record representable phase structure, nullable columns, coexistence, and final renames. They cannot record `convalidated`; migration SQL, phase upgrade tests, and final catalog policy own `NOT VALID -> VALIDATE`. Reject unvalidated constraints, disabled triggers, and invalid/unready indexes.

Draft cross-row ownership uses PostgreSQL 17 transaction fencing: the slice guard requires `parent.xmin = pg_current_xact_id()::xid`, and the deferred current-revision trigger compares parent/slice `xmin` for commit closure. Validation snapshots materialize fixed/entry/style slices from immutable base and owning addresses, interpreting entry/style tombstones. Base JSON or source hashes alone cannot represent the current Draft.

## Integrity SQL ownership

`src/platform/database/schema/*` owns Drizzle-representable tables, columns, enums, relations, indexes, and constraints. The two prerequisite helpers and deferred FK are tested baseline exceptions; integrity owns the remaining functions/triggers/cross-row checks. Preserve invoker/search-path hardening and the old owners/ACL/default privileges, including default PostgreSQL function `PUBLIC EXECUTE`. Read-only preflight must verify runtime roles, schema CREATE privileges, ACL, and defaults before external action; do not guess grants from unknown topology.

Catalog inventory plus behavioral tests prove the combined final schema. At least 16 old files contained custom functions/triggers. The verifier replays the frozen commit in an independent temporary directory and reports stable object-key differences without maintaining another runtime schema.

## Consequences

### Positive

Fresh databases avoid faulty historical upgrades and unnecessary transactions. Declarative structure and handwritten integrity have clear ownership. Upgrade tests cover reachable boundaries without a permanent squash framework.

### Costs

Final functions/triggers require extraction and review, historical-specific tests require migration, each environment needs a stoppable rebuild with fresh preflight, and catalog checks must cover facts Drizzle snapshots omit.

### Guardrails

Do not substitute `drizzle-kit push`, use unreviewed full `pg_dump` as migration, omit deferred triggers/owner/search path/ACL/default privileges, change grants under unknown role topology, copy superseded functions, rebuild before freeze/fresh identity, or run rebuilding from build/startup/Cron/requests. This pre-launch exception is not a recurring squash policy.

## Decision log

| ID | Question | Status | Outcome |
| --- | --- | --- | --- |
| D-001 | Must either environment retain internal data? | Accepted | Both exact databases could be discarded; fresh frozen preflight still required |
| D-002 | Retain 25 internal migrations? | Rejected | Current-state baseline |
| D-003 | Drizzle-generated SQL alone? | Rejected | Separate final integrity migration |
| D-004 | Rewrite applied migrations in place? | Rejected | Rebuild to switch journals |
| D-005 | Was external rebuilding authorized? | Accepted/executed | Separate user authorization after local gates; freeze/preflight/Preview-to-Production/readiness completed; no other resource scope |
