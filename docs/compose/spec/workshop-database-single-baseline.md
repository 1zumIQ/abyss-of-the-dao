# Workshop database baseline ownership

Target source owner: `@daoyuan/database` owns the complete shared schema, migrations, clients and transaction/fencing mechanisms. Editor, Validation, Review, Publication, Registry, Assets and Workshop Governance own their business repositories and repository tests against that single database. Cross-capability operations receive the same transaction; package boundaries must not split atomic invariants or create per-capability schemas/migration lineages. The App supplies configured bindings and route/runtime entrypoints. This [target ownership](../../architecture/capability-package-boundaries.md) does not move or rewrite any shipped SQL or claim that extraction is complete.

## Shipped lineage

The database lineage begins with `20260813170247_workshop_database_baseline` and `20260813170249_workshop_database_integrity`. Baseline owns structure, enums, tables, checks, keys, indexes, FKs and views; only immutable helpers required by table checks precede table creation. Integrity owns hardened invoker functions, triggers and deferred cross-row invariants.

This baseline was consolidated before launch. Workshop is now released: preserve all shipped SQL, hashes, snapshots and metadata and append forward migrations. The pair is the lineage origin, not a permanent migration-count cap or permission to squash production. Use the complete checked-in journal for every runner/verifier. See [schema evolution](../../architecture/schema-evolution.md).

## Integrity and identity

Fresh application creates the final schema and guards without runtime legacy staging. Upload intent deadlines and final private-object states, successful-publication private-owner release and exact PackageRelease/public-object/Registry closure remain database invariants. Drizzle-generated snapshots maintain continuous id/prevId identity; never hand-edit or reuse unrelated snapshots.

Catalog manifests and runtime-normalized hashes derive from the actual complete lineage, with object-level constraints/indexes/triggers and provenance checked. Deployment compatibility tags derive from that catalog identity and reject mismatched Workers/databases. Verify fresh apply of the full plan, zero second-apply entries, invoker/fixed-search-path functions, valid enabled constraints/triggers and PGlite/PostgreSQL parity. Keep behavior tests for asset, publication, GC, quota and creation-intent invariants.

## Operational boundary

Destructive rebaseline is exceptional recovery requiring exact-target evidence and explicit environment authorization, write fence, object inventory/readback, database reset/current-journal verification, compatible Worker checkpoint and Registry smoke before unfreezing. It is not normal schema evolution or a fallback for migration failure. No old `asset-in-place`, dual lineage, generic squash framework or speculative source matrix is supported. Ordinary changes use the existing migration system and preserve reachable readers/data.
