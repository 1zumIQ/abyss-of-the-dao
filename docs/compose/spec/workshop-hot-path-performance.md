# Workshop hot-path performance and integrity

## Owning operations

`applyAuthoringDraftSlices` owns individual and batch overlays, copying each changed entry/style collection once and applying tombstones/order/presets in sequence. Full materialization still verifies base, all slices and aggregate hashes/bytes. Canonical JSON keeps strict JSON/I-JSON and RFC 8785 serialization; removing redundant clones/parses must preserve historical bytes. Use native Unicode well-formedness when available with the existing fallback.

Pure mutations have explicit prepare, lock/revalidate and atomic commit phases. Encode changed slices during preparation and skip unchanged hash/byte values; database-context proposals stay under lock. The actor-profile lock remains: package lock duration is not total request or same-actor serialization time.

Review first load can opt into `include=initial-sections`, projecting section first pages from one verified submission into actor-scoped SWR keys. Ordinary detail/metadata refresh stays small. Metadata/full diff share identity/move/change semantics, but metadata counts deltas without cloning bodies or building discarded details. Private images reuse the same verified/authorized submission and still verify exact bytes before transmission. Reuse owning decoded content/report envelopes and raw-hash-verified plans instead of another encode/clone.

Editor subscription belongs at the selected issue row; build ordering Maps once and hidden JSON only on expansion. Existing deferred/memo Markdown retains its safety policy. Validation renews its lease by elapsed-time notification rather than one transaction per fast rule. Publication advances written/verified ledger under one transaction/lock/fence; asset steps project only their sealed source. Batch private/inherited asset sources through one resolver, using exact `(releaseId, assetId)` pairs and checking environment/package/availability/frozen metadata. At most two source queries replace one per asset.

Opening-directory batches at most four documents and fits pinned-index declared bytes within the existing single-document budget. Renew once per batch, drain on failure and never publish partial output. ELK uses its official Worker protocol and the same build's pinned asset. Reuse only the current topology geometry Promise; identity/endpoints/fixed sizes define geometry while text/state/accessibility always reproject.

## Trusted catalog identity

`workshop_trusted_catalog_identity` replaces repeated full catalog rebuilding. Rebuild frozen catalog only when identity changes. Cache at most two database bindings and 8 MiB canonical content, excluding permissions, transactions, mutable decisions and credentials; no TTL framework.

Six statement triggers cover catalog-relevant columns and insert/delete/truncate of package/release/relation/entry/asset/publication-object sources. Lease/fence/status-only publication updates do not invalidate catalog. A nonrollback sequence supplies revisions while identity writes remain transactional; rollback-observed generations cannot be reused by later commits.

Vercel isolates distinct connection configurations by digest, even for database clones sharing UUIDs. Cloudflare has one fixed `WORKSHOP_DATABASE` per Worker deployment; module/environment lifetime owns caching. Dynamic Hyperdrive connection strings or credentials are not durable identity. Credential rotation does not change catalog identity; retargeting Hyperdrive or changing database clones requires a new Worker deployment and fresh module cache. Modules pin their own CardManifest inputs.

Repeatable Read retains its snapshot. Read Committed checks identity before/after cold reads and bounds retries; never cache mixed generations. Preserve `catalogHash`, `catalog_changed` for queued/running/completed validation and stale reasons. Running status does not bypass freshness.

Append-only migration order is:

1. `20261012190843_expand_trusted_catalog_identity.sql` creates sequence/table/function without invalidation triggers.
2. `20261012190844_backfill_trusted_catalog_identity.sql` initializes the singleton.
3. `20261012190845_contract_trusted_catalog_identity.sql` installs six statement triggers.

The complete compatibility gate requires all three before new application deployment. Old readers work through intermediate phases; new applications fail the gate. Trigger-installation table locks wait for old writers, preventing a trigger-before-singleton window. Shipped SQL and migration metadata remain immutable.

## Review HTTP lifecycle and compatibility

Producer is Workshop review detail; storage is HTTP, old/in-flight pages and actor-scoped browser cache, not a new database format. Response V2 adds optional `initialSections`; historical V1 remains immutable. Emit it only for the explicit new query, so old default URLs retain their old shape. New clients accept V1/V2 without initial sections and use existing section reads. Only old-server `400 INVALID_REQUEST` for the new query falls back to the default URL; authentication/403/decode errors do not retry. Existing section projectors/decoders remain the owners.

## Dashboard and section selective reads

`content/server/draft-read-projection.ts` selects consumed fields from immutable base and owning slices. Dashboard is one batch with three SELECTs; single sections retain two. SQL projects entry identity/name and CSS UTF-8 length without unused bodies. A target slice row is authoritative, including corrupt rows/tombstones; never fall back to base. Complete selected slices retain schema/hash/bytes/revision verification, and SQL CASE avoids transmitting an overridden base target.

From `unknown`, decode consumed fields and shipped base/slice V1/V2; normalize V1 presets to empty and reject future versions. Lists do not read bodies merely to rehash them; projections do not prove the full base/aggregate hash. Safety depends on the verified full writer, immutable base/frozen values, parent CAS, slice revisions and freeze constraints. Full save/snapshot/submit/diff/review/artifact execution retains complete materialization and validation. Unrelated bad bodies do not block healthy sections; selected corrupt targets and full reads still reject.

Shared domain rules own unique asset paths, source blob/key alignment and exact preset collection/order permutation. Frozen card thumbnails project immutable Submission V1/V2 package/assets, checking package ID/type/version and draft/revision lineage; bad targets yield no thumbnail instead of mutable-draft fallback. This projection does not claim a full Submission hash check; protected images and execution preserve it.

RSC layout reads a narrow shell; leaves combine permissions, their section and necessary assets in their own read snapshot. They do not reread full catalog/report/decision/publication evidence. Existing layout survives navigation. An old section cannot write under a newer shell revision: the coordinator's conflict/blocked path prevents overwrite. Share focus/online/poll in-flight reads only within the same lifecycle generation. Structural mutations, reconciliation and cross-section WebMCP submission explicitly request fresh data even if draft revision is unchanged, so no pre-mutation response can be reused. Findings append does not reload page one unless run identity changes. Publication UI consumes latest lifecycle state without overwriting polling updates with an older section snapshot.

## Validation report projection

Full ValidationExecutionReport V1 decoding validates raw hash, normalizes once and freezes only its Zod-owned tree. Preserve normalized hash, same-version extension stripping and future rejection. Encoding freezes its owned output without freezing callers.

Shell/release SQL projects only source version, status, run/snapshot/draft/source hashes, ruleset identity, summary or failure. Producer/storage is still the complete verified terminal immutable ValidationRun V1; projection is request-local and does not change persisted or HTTP formats. Reuse owning field schemas from `unknown`; check relational lineage/counts/gate and failed-start/code. On this path reportHash is lineage, not proof of full findings or findings-summary agreement. UI `canSubmit` is not submission authorization. Findings API, submission/replay, review, publication and execution retain full raw hash/schema checks. Large-report regression proves equivalent DTOs with under 4 KiB total shell SQL rows; unrelated bad findings are ignored by metadata but rejected by full readers, while bad consumed identity/count/gate still rejects.

## Reproducible measurements

All values below are local fixed-fixture scopes, excluding remote I/O. They are not production SLOs, whole-page latency or PostgreSQL wire byte counts. SQL sizes mean UTF-8 JSON row-array bytes. JSONB projections can still decompress TOAST; less response data does not prove no internal large-object reads.

A 7866098-byte PGlite draft, two warmups and eight samples measured initial README/entry request P50 131.93/138.26 ms versus 46.41/46.05 ms. Individual application of 4096 entries measured 1088.271 ms versus batch overlay 0.234 ms, with identical output; complete validated materialization was 151.989 ms. Reproduce with `profile:authoring-autosave` and `profile:draft-materialization` under `pnpm --filter @daoyuan/workshop`.

Selective-read fixture: 8323072 bytes, 4096 entries, seven styles, 1 MiB README, full base at revision zero, real migrations/guards, two warmups/eight serial samples. Thirteen original output hashes/lengths were equal. Before section SQL returned 8323679 bytes and Dashboard 8323878 bytes.

| Read | Previous P50 ms | Selective P50 ms | SQL JSON bytes |
| --- | ---: | ---: | ---: |
| Dashboard | 128.373 | 14.455 | 1156 |
| Basic | 136.817 | 10.832 | 784 |
| Relations | 125.878 | 6.860 | 704 |
| Entry list | 124.307 | 48.362 | 912157 |
| Entry | 119.825 | 5.555 | 1676 |
| Style list | 120.204 | 12.302 | 186281 |
| Style | 118.244 | 5.953 | 710 |
| README | 120.351 | 7.749 | 1049245 |
| Assets | 121.848 | 4.929 | 669 |
| Opening presets | 122.211 | 8.000 | 721 |
| Shell | 124.824 | 31.767 | 1012 |

README still transfers actual text. Style list also validates ordering entry IDs, not just seven lengths. Basic/entry leaves were 11.554/47.691 ms and two SELECTs; serial layout-shell plus leaf was 42.102/78.133 ms, P95 50.792/84.213 ms and five SELECTs. RSC can overlap the two read-only transactions. Reproduce `pnpm --filter @daoyuan/workshop profile:authoring-reads`, optionally preserving the fixture with `WORKSHOP_AUTHORING_READ_PROFILE_FIXTURE`.

Full report fixture: 4096 findings with 1000 characters/32 related locators each, 23532110 bytes. Nearest-rank decode P50 changed 792.521 to 584.028 ms; 1.6/5.3 MB cases changed 48.942 to 35.759 and 60.951 to 41.313 ms. Real stored JSONB metadata projection returned 605 bytes and P50 0.408/1.287/5.077 ms for those three sizes. This is local database projection/decoding, not full shell/HTTP/network; subtracting it from full decode CPU is not an end-to-end claim. Reproduce `profile:validation-report`.

Further fixed-fixture evidence: one visible draft among 1000 unrelated authors reduced workflow-ranking input from 1001 rows to one. Local single query 1.691 to 0.154 ms; Repeatable Read Dashboard P50 4.515 to 3.940 ms with equal 912-byte/hash output. Review codec phase with 4096 entries/warnings was 102.270 to 82.626 ms, deep-equal output. Autosave package-lock P50 README 2.47 to 2.24 ms and 300 KB entry 4.82 to 4.13 ms; request totals varied too, so do not attribute every difference to moving slice preparation. Asset steps changed four transactions/38 explicit SQL statements to three/22, excluding transaction commands/trigger SQL. Synthetic ELK 100-node/188-edge repeated geometry P50 changed 536.38 to 0.358 ms; first layout still computes, and this is not browser INP or a production-size claim.

## Migration compatibility evidence

A verified Preview application of the trusted-catalog trio advanced the complete journal from 12 to 15; repeat apply added zero. PostgreSQL 17.11 catalog difference count was zero, with ownership/grants/constraints/indexes/trigger policy valid and zero disabled triggers. The normalized manifest was `fbb971663192d5dd1d1eaca54778bfab894582e6a0295170d4bc98f85aef64ad`. Existing 43 business-table row counts and Workflow status counts were unchanged, including nine drafts, 215 slices, eight submissions and 11 validation runs; the identity singleton added one row. Equal counts are not a key-set or byte-level data audit. This proves that migration instance, not a future deployment or Production state.

## Verification boundary

Use real database/history regressions for CAS/no-op/quota, exact release/asset pairing, catalog rollback/invalidation, partial/full read parity, actor/admin access, lease/fence replay, atomic ledger rollback and same-revision refresh races. Graph checks prove narrow editor/status dependencies. Local profiling, navigation/browser fixtures and provider builds do not replace live deployment acceptance. Keep full-content O(total bytes) work where complete validation is required; add no second read implementation or universal cache/service layer.
