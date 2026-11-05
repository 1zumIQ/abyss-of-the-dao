# ADR: Workshop post-launch schema and historical compatibility

> Status: Accepted. Date: 2026-08-30.
>
> Stable specification: [schema evolution](../architecture/schema-evolution.md).
>
> Amendment, 2026-11-04: First-party page read responses may require refresh after deployment. Old open pages and short deployment overlap alone do not require historical readers or duplicate endpoints; the stable specification owns this exception. Persisted, independent-client, mutation, and recovery lifecycles retain the rules below.
>
> Supersedes every standing pre-launch/first-release allowance to rewrite a baseline or remove historical readers. Older ADRs remain records of completed pre-launch work, not authorization for new post-launch changes.

## Context

Workshop is released. Shipped state can survive in Neon rows/migrations, R2/Registry/CardManifest/ReleaseDocument/signed `.dymod`, browser/Tavern/Controller durable state, Installation Ledger, old pages, independent Workshop/Scripts/Wiki/iframe/controller releases, caches, immutable URLs, and external downloads.

Changing in-repository producers and consumers together cannot prove old bytes unreachable. Compatibility follows actual producers, storage, references, consumers, and deployment lifecycles.

## Decision

### 1. Shipped shapes become the compatibility baseline

The first shipped baseline is fixed by immutable identities:

- Source revision: `e69328810bc0f6bd0bbd4baa2169b0638166af9a`. It was on `origin/main-cf` at launch; the full commit, not the moving branch, identifies compatibility.
- Production Scripts release: `20260829181215-e693288`; its [immutable manifest](https://cdn.daoyuan.mayuworld.com/scripts/prod/releases/20260829181215-e693288/manifest.json) records that Git SHA and the bootstrap/controller asset closure.
- Source database journal `apps/workshop/drizzle/meta/_journal.json` SHA-256: `bd896ce3cc1300ecc88a267c788fc3cc398007a54076c771f84fd1fe2a25ac0d`.
- Complete shipped migration lineage: `20260813170247_workshop_database_baseline`, SHA-256 `f25a102313f1d4d6cc8c8fbe4181a42c7952c490943a9024856c6c3f6158dca0`; and `20260813170249_workshop_database_integrity`, SHA-256 `4256a6d2582f9347ef6c320a0562b69ada9f63cbb8939daaf18e0c64122e6635`.
- Raw catalog: `ddc62e0290408242da7add14933967c4dc68ba29b1fa39a93a035ffa3ddd37c9`; provider-neutral runtime catalog: `b5e0622633201d70107bfb5f66c633e6ce1aeba37887a3bfc3181cbcbf3910e0`; Worker compatibility tag: `workshop-db-ddc62e0290408242da7add14933967c4d`.

The repository has not assembled the launch-time active Worker version/deployment UUID, Production journal readback, Registry descriptor/generation, and object inventory into one immutable completion record. Complete this through control-plane/read-only evidence; do not guess. Missing evidence means reachability has not been disproved and cannot justify reader deletion, migration rewrite, or current-only reclassification.

Earlier development shapes never shipped do not automatically gain support. Shipped formats/semantics cannot reuse the same version for a breaking change. New writers emit only current bytes. Before new bytes begin, every supported reader that can receive them must have explicit old verification/normalization and new reading capability; increment version for breaking changes.

### 2. Reachability determines compatibility

Keep each historical reader while supported new readers may receive its bytes through database, R2, Registry history/references, immutable URL/signed artifact/mutable key, browser storage/IndexedDB/live session, Tavern/Controller, cache/CDN, rollout/rollback, independent delivery, public API, or downloads.

Verify signed/content-bound historical artifacts completely under their original strict schema and cryptographic identity before normalization. Never strip fields through the current schema before verifying historical signatures.

### 3. Expand, migrate, then contract

1. Expand readers to support old/new before writer change; append compatible database columns/tables/indexes/constraints as needed.
2. Switch writers and use the owning mechanism: lazy normalization, observable/retryable backfill, explicit artifact rebuild, or reauthentication. Do not guess damaged data.
3. Contract only after readback/inventory, TTL/retention, deployment versions, and complete references prove old bytes unreachable.

Use the smallest sufficient existing owner mechanism. Generic migration platforms, perpetual compatibility, or dual writing are not defaults. A real rollout may need bounded dual writing with an explicit removal condition.

### 4. Database migrations are append-only

Production-applied SQL, Drizzle journal/snapshots, and migration identities must not be rewritten, removed, reordered, or squashed. Append through the existing system, including required backfill/constraint verification and old-app compatibility windows.

Destructive database/R2 reset is separately authorized incident recovery, confirmed disposable-environment rebuild, or retirement; it is not normal schema evolution or an escape from Production compatibility.

### 5. Independent delivery units tolerate deployment skew

Workshop pages, Scripts bootstrap/controller, codecs, and durable Tavern state are not one atomic release. Protocol changes specify supported old/new combinations, ordering, capability/failure behavior, rollback window, and fixtures/E2E evidence. A content hash proves one asset immutable, not that host/iframe/controller/storage/channel cannot mix versions.

### 6. Current-only requires complete proof

Current-only may apply to fully regenerated same-checkout artifacts whose complete byte/reference closure switches atomically; transient messages destroyed with the page whose producer/reader are bound to an indivisible asset identity and never restored across release; or derived projections safely regenerated without destroying shipped user data.

Every registration records the complete byte set, reference closure, atomic switch proof, regeneration, and why supported mixed versions cannot occur. Workshop-owned, session-scoped, same-repository, or same-build labels alone are not proof.

### 7. Historical support can end with evidence

The owning document must record the oldest supported version and last writer release, every storage/reference location and retention/TTL, public immutable history, cleanup/backfill/rebuild/withdrawal/reauthentication/upgrade path, inventory/readback evidence, post-removal failure behavior, and Workshop/Scripts/Wiki/CDN/rollback deployment evidence past the window.

Until then retain the smallest strict historical decoder/normalizer. Never disguise unknown old values with aliases, silent defaults, or loose schemas.

## Consequences

Completed pre-launch resets remain valid history without authorizing new Production changes. A first shipped v1 needs no invented unshipped v0 reader, but v1 must be considered in its next evolution. Design/review records writer, supported reader versions, reachability, migration/retention, and retirement evidence. Compatibility belongs at the real codec/repository/deployment boundary; normalized domain logic handles only current models.

## Rejected alternatives

A global pre-launch exception ignores live independent state; permanent support for every version ignores proved retirement; mandatory dual writing or a generic migration platform adds unnecessary ownership. Use evidence and the smallest cohesive expand/migrate/contract process.
