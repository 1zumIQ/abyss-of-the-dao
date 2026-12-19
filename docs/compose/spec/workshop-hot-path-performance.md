---
feature: workshop-hot-path-performance
status: delivered
updated: 2026-10-16
branch: codex/workshop-hot-path-performance
---

# Workshop Editing, Read, and Workflow Hot-Path Consolidation

This delivered record preserves dated paths and migration order; it does not define permanent App source ownership. The [capability-package specification](../../architecture/capability-package-boundaries.md) now assigns complete authoring, validation, review, publication, Registry, preview and Host behaviors plus their repositories/UI/tests to their capability packages. Database owns the single schema/migration/transaction mechanisms. App pages/routes/configured entrypoints bind those operations.

## Problem and scope

Prioritize removing repeated full-content work that can take hundreds of milliseconds or seconds
on valid large inputs. Do not introduce caches, state machines, or service layers for negligible
costs. Actual hotspots include quadratic map copying in Draft slices, repeated full-tree cloning
in the shared canonical serializer, repeated full-submission reads on the initial review screen,
full-site catalog rebuilding during status polling, repeated acquisition of the same lock for
each Publication object, and repeated ELK computation of the same topology on the main thread.

Preserve public URLs, existing default APIs, identity and permissions, global revision/CAS,
quotas, historical JSON readers, signatures, and immutable object identity. Database migrations
must complete through the existing process before the corresponding application release.

## Implementation

- `applyAuthoringDraftSlices` is the sole implementation owner for individual and batch slices.
  Each batch copies only the changed entries/styles collections once, then applies tombstones,
  ordering, and opening presets in sequence. The materializer still verifies the base, every
  slice, and the complete aggregate hash/bytes.
- Canonical JSON retains strict JSON/I-JSON input checks and the existing RFC 8785 serializer,
  removing two `z.json()` clones, output `JSON.parse()`, and duplicate output checks. Unicode
  checks prefer native `isWellFormed()` and retain the existing implementation when it is
  unavailable. Valid inputs retain identical bytes and historical hashes.
- Pure Draft mutations explicitly pass through read/compute, lock/identity recheck, and shared
  atomic commit phases. Database context proposals still execute under the lock. The entry
  actor profile lock remains; the new authoring `lock-held` metric must not be presented as
  the entire transaction duration or the serialization time for requests from the same actor.
- The initial opt-in request on new review pages uses `include=initial-sections` to project the
  existing first page of each section from one verified submission and seed the existing
  actor-scoped SWR keys. Ordinary detail GETs and subsequent metadata refreshes retain small
  responses. Full text diffs are generated only when expanded. Metadata and full diffs share
  identity, movement, and content-change semantics, but metadata does not copy bodies, map
  field details, or generate line diffs.
- Review images directly reuse the submission already verified and authorized in the same
  request, then read the storage binding. Full image SHA-256/length verification before sending
  bytes remains.
- On the input side, full-entry subscriptions move down to issue hints for the selected row;
  ordering positions use one Map construction, and hidden JSON is generated only when expanded.
  Existing Markdown components use React deferred/memo boundaries and retain safe resource policies.
- Validation uses the existing completion hook and renews leases based on conservatively measured
  elapsed time, without starting a transaction for each fast rule. Publication advances the
  existing written/verified ledger in one transaction, reusing the same lock and fence. Each
  image step projects only that asset's source from the sealed immutable submission, retaining
  every lineage and actual-byte check. The already-planned single-asset path drops from 4
  transactions/38 explicit SQL statements to 3 transactions/22 explicit SQL statements; counts
  exclude BEGIN/COMMIT and SQL inside triggers. A normal run of nine fast validation rules no
  longer always produces nine lease-renewal transactions. Long tasks still renew based on
  actual elapsed time and remain protected by the final fence.
- OpeningDirectory processes at most four documents concurrently per batch and uses the pinned
  Index byteLength to keep the batch input within the existing single-document budget. Renew
  the lease once per batch; on failure, drain first and then propagate the original error.
  Never publish partial results.
- Browser ELK uses the existing dual-Provider Worker asset pipeline and the library's own
  protocol, with no new application message protocol. Reuse only the geometry Promise for the
  current topology. Node IDs, edge IDs/endpoints, and fixed dimensions determine geometry;
  display state, titles, and accessibility text are always reprojected. Application code and
  the library Worker come from the same build and do not depend on a mutable external Worker URL.

## Trusted catalog identity

`workshop_trusted_catalog_identity` replaces repeated full catalog rebuilding. Rebuild frozen catalog only when identity changes. Cache at most two database bindings and 8 MiB canonical content, excluding permissions, transactions, mutable decisions and credentials; no TTL framework.

A changed identity rebuilds incrementally from the previous catalog of the same binding. Release facts (version, artifact, publication time, relations, entries and asset Blob IDs) commit with their release in release finalization, and their guards reject later updates and deletes, so a release ID names them for good. The rebuild reads package rows and each release's availability, then the facts of only the releases the cache lacks, in a second statement that rereads the identity; a different identity, or more than 1,000 unknown releases, falls back to the single complete statement. Packages whose rows and release availability are unchanged keep their parsed, frozen value and its canonical text, so only changed packages are parsed and serialized. Hashing the composed catalog text and reading package and release state stay proportional to the catalog. Should reused facts ever disagree with the current rows, the complete statement decides. Catalogs above the 8 MiB cache budget, for example 2,000 packages of three releases with eight entries and four images each, are not cached and so rebuild completely on every read. The draft resolution preview reads the same cached catalog.

Six statement triggers cover catalog-relevant columns and insert/delete/truncate of package/release/relation/entry/asset/publication-object sources. Lease/fence/status-only publication updates do not invalidate catalog. A nonrollback sequence supplies revisions while identity writes remain transactional; rollback-observed generations cannot be reused by later commits.

Cloudflare has one fixed `WORKSHOP_DATABASE` per Worker deployment; module/environment lifetime owns caching. Dynamic Hyperdrive connection strings or credentials are not durable identity. Credential rotation does not change catalog identity; retargeting Hyperdrive or changing database clones requires a new Worker deployment and fresh module cache. Modules pin their own CardManifest inputs.

Repeatable Read retains its snapshot. Read Committed checks identity before/after cold reads and bounds retries; never cache mixed generations. Preserve `catalogHash`, `catalog_changed` for queued/running/completed validation and stale reasons. Running status does not bypass freshness.

Append-only migration order is:

1. `20261012190843_expand_trusted_catalog_identity.sql` creates sequence/table/function without invalidation triggers.
2. `20261012190844_backfill_trusted_catalog_identity.sql` initializes the singleton.
3. `20261012190845_contract_trusted_catalog_identity.sql` installs six statement triggers.

The complete compatibility gate requires all three before new application deployment. Old readers work through intermediate phases; new applications fail the gate. Trigger-installation table locks wait for old writers, preventing a trigger-before-singleton window. Shipped SQL and migration metadata remain immutable.

## Review HTTP lifecycle and compatibility

Producer is Workshop review detail; storage is HTTP and actor-scoped browser cache, not a new database format. The current response emits optional `initialSections` only for the explicit query; ordinary metadata refreshes omit the bundle and use existing section reads. A rejected bundle query surfaces its error without retrying a legacy URL. Already-open pages refresh after a deployment instead of negotiating older server behavior. Existing section projectors/decoders remain the owners.

## Dashboard and section selective reads

`packages/editor/src/drafts/draft-read-projection.ts` selects consumed fields from immutable base and owning slices. Dashboard is one batch with three SELECTs; single sections retain two. SQL projects entry identity/name and CSS UTF-8 length without unused bodies. A target slice row is authoritative, including corrupt rows/tombstones; never fall back to base. Complete selected slices retain schema/hash/bytes/revision verification, and SQL CASE avoids transmitting an overridden base target.

From `unknown`, decode consumed fields and shipped base/slice V1/V2; normalize V1 presets to empty and reject future versions. Lists do not read bodies merely to rehash them; projections do not prove the full base/aggregate hash. Safety depends on the verified full writer, immutable base/frozen values, parent CAS, slice revisions and freeze constraints. Full save/snapshot/submit/diff/review/artifact execution retains complete materialization and validation. Unrelated bad bodies do not block healthy sections; selected corrupt targets and full reads still reject.

Shared domain rules own unique asset paths, source blob/key alignment and exact preset collection/order permutation. Frozen card thumbnails project immutable Submission V1/V2 package/assets, checking package ID/type/version and draft/revision lineage; bad targets yield no thumbnail instead of mutable-draft fallback. This projection does not claim a full Submission hash check; protected images and execution preserve it. An editable card whose Draft assets section cannot be decoded also shows no thumbnail: only then are its page's editable cards read again, names together and assets one Draft at a time, and its name, actions, usage and counts still render. An undecodable card name, broken card lineage or rejection evidence, or a missing usage ledger still fails the page, because those carry identity, actions or quota.

RSC layout reads a narrow shell; leaves combine permissions, their section and necessary assets in their own read snapshot. They do not reread full catalog/report/decision/publication evidence. Existing layout survives navigation. An old section cannot write under a newer shell revision: the coordinator's conflict/blocked path prevents overwrite. Share focus/online/poll in-flight reads only within the same lifecycle generation. Structural mutations, reconciliation and cross-section WebMCP submission explicitly request fresh data even if draft revision is unchanged, so no pre-mutation response can be reused. Findings append does not reload page one unless run identity changes. Publication UI consumes latest lifecycle state without overwriting polling updates with an older section snapshot.

## Validation report projection

Full ValidationExecutionReport V1 decoding validates raw hash, normalizes once and freezes only its Zod-owned tree. Preserve normalized hash, same-version extension stripping and future rejection. Encoding freezes its owned output without freezing callers.

Shell/release SQL projects only source version, status, run/snapshot/draft/source hashes, ruleset identity, summary or failure. Producer/storage is still the complete verified terminal immutable ValidationRun V1; projection is request-local and does not change persisted or HTTP formats. Reuse owning field schemas from `unknown`; check relational lineage/counts/gate and failed-start/code. On this path reportHash is lineage, not proof of full findings or findings-summary agreement. UI `canSubmit` is not submission authorization. Findings API, submission/replay, review, publication and execution retain full raw hash/schema checks. Large-report regression proves equivalent DTOs with under 4 KiB total shell SQL rows; unrelated bad findings are ignored by metadata but rejected by full readers, while bad consumed identity/count/gate still rejects.
