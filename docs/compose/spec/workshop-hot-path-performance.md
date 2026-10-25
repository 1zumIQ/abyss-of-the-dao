---
feature: workshop-hot-path-performance
status: delivered
updated: 2026-10-16
branch: codex/workshop-hot-path-performance
---

# Workshop Editing, Read, and Workflow Hot-Path Consolidation

This delivered record preserves dated paths, measurements, migration and verification evidence; it does not define permanent App source ownership. The [capability-package specification](../../architecture/capability-package-boundaries.md) now assigns complete authoring, validation, review, publication, Registry, preview and Host behaviors plus their repositories/UI/tests to their capability packages. Database owns the single schema/migration/transaction mechanisms. App pages/routes/configured entrypoints bind those operations. These target source moves do not rerun or extend the historical acceptance evidence below.

## Problem and scope

Prioritize removing repeated full-content work that can take hundreds of milliseconds or seconds
on valid large inputs. Do not introduce caches, state machines, or service layers for negligible
costs. Actual hotspots include quadratic map copying in Draft slices, repeated full-tree cloning
in the shared canonical serializer, repeated full-submission reads on the initial review screen,
full-site catalog rebuilding during status polling, repeated acquisition of the same lock for
each Publication object, and repeated ELK computation of the same topology on the main thread.

Preserve public URLs, existing default APIs, identity and permissions, global revision/CAS,
quotas, historical JSON readers, signatures, and immutable object identity. Implementation was
verified locally; the subsequently authorized Preview migration and remote acceptance evidence
appear at the end of this record. Database migrations must complete through the existing process
before the corresponding application release.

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

Originally, each section returned 8,323,679 B of SQL JSON and Dashboard returned 8,323,878 B.
The sample README is actually 1 MiB, so a README-only read still has to transfer its full text.
The style list also verifies its owning ordering and includes runtime entry IDs; it is not
represented as transferring only seven lengths. The full entry list still requires work
proportional to list size.

Real basic/entries leaves measured P50 11.554/47.691 ms, with two SELECTs each. Serial measurement
of the two RR transactions for layout shell + leaf was 42.102/78.133 ms, with P95 50.792/84.213 ms
and five SELECTs in total. This is a conservative local serial scope; RSC can overlap execution.
To preserve their original output fields, the two old PageBundle comparisons combined shell +
leaf within the same RR transaction and measured P50 46.042/77.339 ms; these are not leaf-only costs.
Reproduce with `pnpm --filter @daoyuan/workshop profile:authoring-reads`; set
`WORKSHOP_AUTHORING_READ_PROFILE_FIXTURE` to save/reread the same synthetic PGlite data directory.

Full ValidationExecutionReport V1 decoding removes two duplicate Schema parses and structuredClone
across decode→encode, parsing once and freezing the Zod tree it owns. Raw-hash verification first,
normalized hash, same-version extension stripping, and future-version rejection remain. Encoding
likewise freezes only its Schema-owned output, without freezing callers. A valid 23,532,110 B
stress sample with 4096 findings, each containing 1000 characters/32 related locators, measured
nearest-rank P50 792.521 → 584.028 ms under a consistent calculation. Smaller 1.6/5.3 MB samples
measured 48.942 → 35.759 and 60.951 → 41.313 ms respectively; these were not routinely CPU hotspots
in the hundreds of milliseconds. This is a bounded simplification for full-report consumers,
with no new cache or report format. Reproduce with
`pnpm --filter @daoyuan/workshop profile:validation-report`.

Shell/release report reads further switch to fixed SQL metadata projections: they generate only
the original V1 source version, status, run/snapshot/Draft/source hashes/ruleset identity, summary,
or failure. The producer and storage remain the verified full-report writer and terminal,
immutable ValidationRun. The projection exists only within the request; it does not create
another persisted Report or change the HTTP shape. Target fields use their original owning
field schemas and retain relational lineage, count, gate, and failed-start/code checks. On this
path, reportHash serves only as lineage; it does not revalidate the complete report or full
findings↔summary agreement. UI canSubmit is not evidence of submission authorization. The Findings
API, submission/replay, review, publication, and execution retain full raw-hash/Schema checks.
A real-report integration regression larger than 1 MiB proves equivalent DTOs with under 4 KiB
of SQL result rows across the entire shell. Unrelated bad findings do not block status, but full
findings readers reject them; bad target identity/count/gate still rejects. The reproducible
profiler stores the same report once in a temporary JSONB table, then times the actual production
SQL projection and metadata decoder without resending the large report as a parameter on every
request. The 1.6/5.3/23.5 MB sources each return only 605 B of SQL JSON, with P50
0.408/1.287/5.077 ms. This scope includes local database JSONB reads, but excludes the complete
shell, authentication, HTTP, and remote networking. The old 792.521 ms measures CPU for the full
report decoder; the difference between these scopes cannot be described as an online end-to-end
gain. Ordinary status no longer performs full-findings work; full-report consumers still have
to process the actual complete text.

Independent code, complexity, and documentation reviews for this phase ended in APPROVE, with
no unresolved findings. Final `pnpm check` exited 0: all Workshop 611 files/5478 tests, Workflow
Local World 9 tests, and Cloudflare 52 tests passed, as did typechecking, lint with zero warnings,
and module boundaries for 4087 production sources. Navigation browser regressions passed 5/5.
Final `pnpm build:cloudflare` and `pnpm build:vercel` both completed with exit 0. At that point,
no remote migration, push, deploy, or release had run. This phase added no migration; it retained
the three catalog migrations appended in the preceding phase of this report. The same 25 Orama
ordering artifacts changed by builds were verified and precisely restored.

PostgreSQL JSONB path projection may still decompress a base stored in TOAST. Transferring less
JSON does not imply that the database never accesses large objects internally. These figures
come from local fixed samples; production slow-query plans, interaction traces, and real network
latency have not been obtained.

## Pre-commit simplification

Before committing, review all uncommitted code again through actual consumers and remove
repeated work and unused state:

- The version page directly uses the layout's `shell` request key, removing the internal
  `release` bundle alias. The existing React request cache shares the same result; the public
  `/release` URL and interface remain unchanged.
- Only the shell reads the Draft summary, so findings pagination no longer traverses unrelated
  entry/style collections. Findings still selects the complete report and verifies its raw
  hash; full-report validation does not become a metadata read.
- Both shipped slice versions use identity migrations. After the first
  persistedSchema/hash/bytes/address verification, enter the owning value schema directly,
  removing the second parse of the same Envelope/data.
- The catalog port solely owns validation, hashing, and freezing of the current catalog.
  Review reads and decisions no longer rehash the entire tree. The baseline port still checks
  the persisted hash/version/release lineage; consumers do not reclone already-decoded bodies.
- Private diff computation consumes only verified projections. Strict input validation at the
  public projection entry and full-diff output validation remain. Metadata no longer performs
  the same input parse for full text that it will discard.
- Catalog capacity reuses the UTF-8 byte count from the first canonical encoding, passing it to
  capacity checks in the server-internal frozen frame. No new storage or HTTP field and no
  repeated stringify are introduced. Sum the capacity of at most two cache entries locally on
  a miss, removing the duplicate byte field and cross-request running total.
- The graph layout hook retains only the active layout, removing the unread graph wrapper
  state. Sticky/cancel semantics remain.
- The old PageBundle comparison figures remain as historical verification evidence. The two
  temporary compatibility composed benchmarks were removed; profilers retain only public
  reads, real leaves, and actual shell + leaf scenarios.

Independent review of the cleanup increment returned APPROVE. Focused regressions passed in
10 files/104 tests and an additional 4 files/48 tests, covering historical slices, bad targets
and unrelated content, catalog capacity, release/baseline, full/metadata diffs, and layout
lifecycle. Final `pnpm check` exited 0 (611 files/5478 Workshop tests and Workflow 9/52 tests).
Both platforms' complete builds, 15 migration contracts, and navigation browser tests at 5/5
passed. The 25 existing search-order drift files generated by builds were precisely restored.
The normal `pnpm check:affected` hook runs when committing; wait for its actual final exit
status without skipping the hook or reporting a running task as successful.

## Preview migration acceptance

On 2026-10-13 UTC (2026-10-12 America/Los_Angeles), the Preview append-only forward migration
completed after explicit authorization. Neon's read-only control plane confirmed project
`polished-frog-76125629` (preview), branch `br-lucky-sea-az2qy70h`, and endpoint
`ep-long-resonance-azzgl69w`. The current `daoyuan-workshop-preview` `WORKSHOP_DATABASE` binding
and the origin of Hyperdrive `6b1b4100c5ed44729f85372639074d42` point to the same endpoint/neondb.
The old project in the original Vercel environment wrapper could not be read. The same repository
migrator therefore ran through the confirmed Preview unpooled connection in an existing ignored
environment file, without relinking, creating resources, or changing the business target.

Release order must be the following three SQL files. Release the new application only after
all three complete and pass the compatibility gate:

1. `20261012190843_expand_trusted_catalog_identity.sql`: create the sequence, identity table,
   and trigger function without installing invalidation triggers yet.
2. `20261012190844_backfill_trusted_catalog_identity.sql`: initialize the sole singleton.
3. `20261012190845_contract_trusted_catalog_identity.sql`: install statement triggers on the
   six catalog-source tables. Installation table locks wait for existing writers; the old
   application can continue operating across the migration window.

The actual sequence was `db:preflight:preview` → `db:migrate:preview` → `db:verify-remote:preview`
→ `db:preflight:preview` → `db:migrate:preview`. Each migration used the existing advisory lock,
separate transaction, and journal-prefix verification. There was no reset, rebaseline, or
manual migration-journal change.

- Remote PostgreSQL was 17.11. The journal advanced from 12 to 15; the first run applied three
  migrations, and the repeated run applied zero.
- The remote catalog had `differenceCount` 0 against the complete 15-migration reference
  lineage. Ownership, grants, constraints, indexes, and trigger policies all passed, with 0
  disabled triggers. The remote ownership-normalized manifest was
  `fbb971663192d5dd1d1eaca54778bfab894582e6a0295170d4bc98f85aef64ad`.
- Row counts for the original 43 business tables and Workflow status counts matched before
  and after; the new identity table contains only one row. The existing 9 drafts, 215 slices,
  8 submissions, and 11 validation runs were retained. No net row-count change was observed in
  existing business tables; this does not replace a primary-key-set or byte-for-byte data audit.

The first full pre-push `pnpm verify:local` run stopped at the resolver generated-artifact drift
gate. Solver source, Cargo.lock, Rust 1.92.0, and wasm-bindgen 0.2.126 were unchanged. Rebuilding
in a temporary workspace at a different absolute path with a fresh target cache and regenerating
again produced six byte-identical artifacts. Only the WASM and its integrity manifest were
therefore refreshed. The existing drift gate remained, with no build compatibility layer added.

## 2026-10-13 follow-up

This round started from merged `128b3048b` on local branch
`codex/workshop-performance-followup`. It focused on repeated work still triggered by real
callers, without new database migrations, dependencies, generic caches, or service frameworks.
This section records local implementation and verification; the preceding Preview release
evidence applies only to the previous round of code.

### Changes

- Dashboard window subqueries for workflow, validation, publication attempts, and releases
  restrict their inputs to complete package partitions accessible under the existing permission
  conditions before sorting. Existing active-first, latest-record, and semver selection rules
  remain; the default behavior of other queries is unchanged.
- Changed slices for pure Draft mutations are encoded during the existing `PreparedDraftUpdate`
  phase; the final commit writes only pre-encoded values. Skip slice encoding when content
  hash/bytes are unchanged. Proposals depending on database lock state are still prepared under
  the lock, preserving the original CAS, quota, and atomic commit rules.
- Publication planning batch-reads private-object and inherited-release sources, using the
  same owning resolver in place of serial per-asset SQL. Source queries drop from N to at most
  two. Inherited sources always match the exact `(releaseId, assetId)` pair, with each source
  retaining environment, package, availability, and frozen-metadata checks. Single-asset
  Workflow steps reuse the same owner.
- The review projector directly reuses the current content/report envelopes returned by the
  decoder, removing subsequent duplicate encode/parse/clone work. The approved decision build
  plan's raw hash is validated only by the strict decoder. Raw byte hash/length, historical
  readers, and all submission/snapshot/run lineage checks remain.
- Metadata diffs count changes only from the existing delta, without copying package/opening
  bodies and constructing field details that will be discarded. Full diffs retain their
  original mapping, and metadata/full summaries remain equivalent.
- Appending completed-validation findings pages no longer rereads the first page. A changed
  run still loads from page one, and every page retains the original run identity and
  permission checks.
- The publication page directly displays the latest lifecycle-store status, removing older
  release-section snapshots that overwrite polling results. The Release section still owns
  recovery after structural mutations and uncertain network outcomes.
- Shell focus/online/poll events share in-flight requests in the same generation of the existing
  lifecycle store. Structural operations and reconciliation explicitly start a new request,
  preventing reuse of pre-mutation responses even when the Draft revision is unchanged. WebMCP
  submission also actively refreshes from other sections, so that path remains; this does not
  promise only one GET per submit. There is no new cross-request cache, extra request
  coordinator, or separate state layer.

### Measurements

All comparisons below have local scopes and cannot be converted into online whole-page or total
Workflow latency:

| Scope and fixed data | Before | After | Measurement scope |
| --- | --- | --- | --- |
| Dashboard: 1 visible Draft, 1000 valid package/workflow/draft records from other authors | workflow rank input: 1001 rows | input: 1 row | Same-database `EXPLAIN (ANALYZE, BUFFERS)` |
| Dashboard SELECT above | 1.691 ms | 0.154 ms | Single local query execution; no network |
| Dashboard read + Repeatable Read above | P50 4.515 ms | P50 3.940 ms | 2 warmups, 8 samples; 912 B output, identical SHA-256 |
| Review: 4096 entries, 4096 warning findings | P50 102.270 ms | P50 82.626 ms | content/report codec phase; 8,322,503 B body, 5,325,389 B report, 2 warmups, 8 alternating measurements, deepEqual output |
| README update in the original autosave fixture | lock-held P50 2.47 ms | 2.24 ms | After acquiring the package lock; 7,866,098 B draft, 2 warmups, 8 samples |
| 300 KB entry update in the same autosave fixture | lock-held P50 4.82 ms | 4.13 ms | Same scope as above |

The Dashboard comparison used current migrations and real guards, comparing the original and
modified queries after `ANALYZE`. Only unrelated workflow inventory was expanded; these figures
do not establish gains for large publication/release inventories. Temporary measurement scripts
were removed and did not become part of tests or build pipelines.

Autosave request-total P50 was README 45.31→43.16 ms and entry 44.52→43.62 ms respectively.
Materialization itself also varies, so the full difference cannot be attributed to moving slice
preparation earlier. The entry actor profile lock still covers draft preparation; `lock-held`
does not imply that the entire request no longer serializes work from the same author.
Reproduce the existing autosave fixture with `pnpm --filter @daoyuan/workshop profile:authoring-autosave`.

This round also read Preview Neon `outliers`, `locks`, and `table-sizes` for
`polished-frog-76125629`/`br-lucky-sea-az2qy70h`/`neondb`. No locks were held at observation time.
Dashboard's 4 calls accumulated 55.879 ms of execution, accounting for 45% of that statistics
result. The sample is too small and excludes application CPU, HTTP, and network waits; it does
not establish an online root cause or need for scaling. No remote writes were performed.

### Verification scope

Existing database and component regressions verify CAS/no-op/quotas, author and administrator
permissions, historical content, exact source binding, metadata/full parity, and visible
publication-stage updates. Extend only actual new behavior or missing data-integrity scenarios;
add no test files, source-text assertions, private-implementation assertions, or permanent
performance tests.

- Authoring persistence: 47 existing tests passed, including CAS/no-op/quota. Dashboard read
  model and publication-timestamp projection: 16 existing tests passed.
- Publication persistence: 40 tests passed; the only addition was one database behavior
  regression covering mixed sources and exact release/asset binding.
- Review persistence and historical baseline: 17 tests passed. Full/metadata diff: 16 tests
  passed. Review persistence and Publication canonical regressions passed after removing
  duplicate plan hashing.
- Four existing editor test files: 44 tests passed. One regression for visible publication
  progress updates was added. Existing race scenarios were migrated to cover slow focus
  refreshes, successful validation at the same revision, fresh reload after an operation, and
  older responses arriving later. The new publication-progress test fails on the old
  implementation; the race scenarios fail when fresh reads are removed.
- All four Workshop typecheck configurations, Workshop-wide lint with zero warnings, and module
  boundaries for 4087 production sources passed. Typechecking and focused lint ran again after
  the final edits.
- Independent review returned APPROVE for correctness, historical compatibility, data integrity,
  and net complexity. Review found and repaired a race where a same-revision mutation reused a
  pre-operation response; no findings remained at the end.

This round did not repeat the previous round's full-repository tests, complete builds for both
platforms, browser verification, or remote Preview acceptance. It changed no workspace, provider,
deployment, or route public-entry boundaries, required no database migration, and performed no
push, deploy, or release.

Ordinary section targeted reads already use the owning SQL projection without a full
materialization fallback; this round did not create another read implementation. Publication
shell summaries still count JSONB entries/styles, and background timers could still refresh
while the page was hidden or offline. Reviewer status-endpoint permissions do not apply to
authors, so this round did not misuse that endpoint to bypass these costs. The potential benefit
of cross-component local-rule caching did not justify another shared mechanism, so it was not
implemented.

## 2026-10-16 single-issue follow-up

This round continued from clean `32e794a19` after the preceding section. It only fixed automatic
editor status reads bypassing existing hidden/offline pause rules, without reopening completed
Draft, catalog-cache, or Workflow optimizations.

### Evidence and change

The actual call chain is `DraftEditorShell` → `DraftEditorProvider` focus/online events and
5-second polling → `getEditorShell` → `GET /workshop/api/drafts/:draftId/editor` →
`getWorkshopAuthoringEditor` → `withReadOnlyActor` → `readAuthoringEditorShell`. It reads
identity/permissions, Draft context, validation/review/publication evidence, and content summaries.
It does not advance publication, start Workflows, or provide background-task recovery. Automatic
requests previously did not check `isWorkshopDataPaused`, unlike the existing
[revalidation policy](../../architecture/workshop-client-data-plane.md) and reads such as
Validation/Dashboard.

`draft-editor-provider.tsx` directly reuses that existing check to skip automatic reads while
hidden or offline. It adds `visibilitychange` to the original focus/online callback so returning
to the page immediately refreshes state. Foreground polling intervals, in-flight request sharing,
generation/revision fences, recovery on the next poll after errors, and terminal-state stopping
remain. Explicit `refreshEditor(true)`, mutation/reconciliation, and autosave are unaffected by
the pause condition. There is no new cache, state, dependency, protocol, public entry, or service
layer. Already-issued requests are not canceled; the original bounded timer still runs and
skips reads on each tick while paused.

### Comparable evidence and limits

The same new HTTP-boundary regression ran once before and once after the production-code change.
It uses the real Provider, typed API client, and response decoder, controlling only fetch
responses and visibility/connectivity state. With a fixed `publishing` response on the same
machine and a 60-second fake-timer logical clock, it records the URLs actually requested:

| Scenario | Requests before | Requests after |
| --- | ---: | ---: |
| Visible and online | 12 | 12 |
| Hidden and online | 12 | 0 |
| Visible and offline | 12 | 0 |

Focus/online/visibility events also issue no requests while paused. Restoring visibility or
connectivity immediately triggers one read, displays `published`, and then stops polling for
another 60 seconds. Explicit hidden-page refresh works, and events no longer trigger requests
after unmounting. Before the change, both pause regressions failed with 12 requests received;
after the change, all four regressions passed. Reproduce with
`pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/authoring/ui/state/draft-editor-refresh.test.tsx`.

This proves only that the client call chain makes fewer unnecessary request attempts. The
logical clock does not simulate browser background-timer throttling, and the offline transport
also uses controlled responses, so these figures are not production requests per minute or
successful request counts. Complete CPU consumption including internal calls, the database,
and background tasks such as Workflow/Queue/scheduled events was not measured. This does not
establish faster individual requests, a project-wide CPU reduction, or billing savings;
background publication tasks were neither canceled nor transferred.

### Verification and next boundary

- Focused Provider, HTTP refresh, mutation coordinator, publication control, Validation polling,
  and WebMCP regressions: 6 files/82 tests passed, including existing slow-request non-overlap,
  late-response, and mutation fresh-read scenarios. New regressions do not depend on private
  helpers or DOM/CSS implementation.
- Existing client-data and Dashboard regressions also ran: 4 files/19 tests passed. One extra
  filter incorrectly targeted a nonexistent `scope.test.tsx`, so no tests ran; it was corrected
  to the actual test paths, and that empty run is not counted as a pass.
- All four Workshop TypeScript configurations passed. ESLint passed with zero warnings for the
  two changed TSX files. `pnpm validate:module-boundaries` passed for 4087 production sources;
  `git diff --check` passed.
- Independent read-only review returned APPROVE with no findings requiring changes. The reviewer
  separately reran the focused 82 tests above and the diff check, all passing.
- Full-repository tests, both platforms' builds, real-browser verification, and remote acceptance
  were not rerun. Workspace, route wiring, provider, and deployment boundaries were unchanged;
  there was no migration, commit, push, deploy, or release.

The comparison branch only received a read-only review of ImportGraph's two-pass AST collection.
Recent records had already tried and reverted a combined traversal; without new bottleneck
evidence, this round did not repeat that refactor. Work stopped here. Any subsequent performance
investigation should first obtain redacted actual foreground/background request distributions
and complete CPU evidence including internal calls/background events, then decide whether a
change is worthwhile. Do not expand this round into a unified polling framework or a new cache.

## 2026-10-16 decoded Tavern command follow-up

The audit began at clean `bf99b9b1e` and continued on top of the concurrent documentation-only
cleanup `04ff64443`, preserving that work. This round fixes only redundant Controller input
validation; it does not reopen Draft reads, catalog caching, Workflow, inactive polling or
ImportGraph traversal.

### Evidence and change

The production chain is `host.ts`'s `MessageEvent<unknown>` →
`workshopTavernFrameMessageCodec.safeDecode` → connection identity/sequencing checks →
`WorkshopTavernController.handle` → the existing action queue. The codec already validates the
complete message with `workshopTavernFrameMessageDataSchemaV1`, including prepare plans and
artifact-transfer constraints. Controller immediately parsed the same decoded data with that
same schema again. The host is the only production caller; both modules are in the same Scripts
bundle, and the host keeps its decoded message private while the queued action consumes it.

`handle` now accepts the existing `WorkshopTavernFrameMessage` type directly. Remove only the
second parse and its unused import. The native-install fixture's untyped `send` seam explicitly
parses its constructed input before calling Controller. No new helper, cache, state or dependency
was added. MessagePort decoding, versions/historical readers, transfer budgets, channel/nonce
checks, action queue/cancellation, mutation latch, signatures, artifact/Registry verification,
source CAS, terminal replay and outbound validation remain unchanged.

The arbitrary-command regression moved from the internal Controller method to the real host
MessagePort boundary. That boundary now also covers future Envelope versions and malformed
nested prepare plans: each displays the existing invalid-frame diagnostic without another
current-character read. All three passed before and after removing the Controller parse.

### Verification scope and limits

- Scripts Controller, host and capture-read-scope regressions: 3 files/236 tests passed.
- The complete Scripts unit suite: 70 files/978 tests passed. Shared Tavern protocol: 26 tests
  passed. Scripts TypeScript/Vue checks and ESLint on all four changed TypeScript files passed.
- `pnpm validate:module-boundaries` passed for 4212 production sources; `git diff --check` passed.
- Independent final review returned APPROVE with no actionable findings, separately rerunning
  the 236 focused Scripts tests, 26 protocol tests, Scripts TypeScript/Vue checks, focused ESLint
  and diff hygiene checks. Its scope included the full five-file change and decoded-data ownership.
- The first boundary-test run matched two diagnostic text nodes and failed at the query, not at
  rejection behavior. The query now selects the exact existing error code; that run is not
  counted as a pass.

This is a validation-ownership simplification, not a demonstrated CPU hotspot or speedup. No
comparable complete command CPU measurement, including internal calls/background work, was
obtained, so there is no claimed local latency, project-wide CPU or billing benefit. No schema,
workspace, route, provider or deployment boundary changed. Full-repository checks/builds,
real-browser/native-host and remote verification were not repeated; no commit, push, deploy or
release was performed by this round.

### Rejected branches and stop boundary

The rule engine's sync editor/import and async Validation consumers already share one ordered
execution core. Cleanup administration's lock-before-recheck audit reads close a replay race
required by its [recovery contract](../../decisions/2026-08-16-workshop-cleanup-queues.md#10-administrator-recovery).
Wiki/Search's title-priority scan and substring supplement have different recall/ranking roles;
substring fallback remains live production behavior. These were not collapsed.

CardManifest canonicalization has another decode/encode repetition, but its published snapshots
are memoized per exact core version. An exploratory in-memory comparison over all seven current
manifests (1,093,047 canonical UTF-8 bytes) preserved every output byte. Four warmup pairs and
eight alternating sample pairs gave nearest-rank P50 wall time 19.875/15.664 ms and sampled
process user+system CPU 23.654/18.382 ms for existing/omit-encode canonicalization. This warmed
synchronous window excludes SHA-256, source loading, database, HTTP and application background
tasks; it is not cold-start or complete pipeline CPU evidence. It did not establish a worthwhile
production hotspot, so that code remains unchanged. The temporary harness was removed rather
than added to tests or builds.

Stop after the single Controller repair. Revisit the rejected paths only with new consumer
evidence or representative complete request/event CPU measurements, including internal calls
and background work, rather than repeating these exploratory refactors.

## 2026-10-16 Review catalog validation ownership follow-up

This round began at clean `20c51b17f` and only removes repeated trusted-catalog parsing in
`review/server/current-publication-policy.ts`. It does not reopen the preceding rejected paths.

### Evidence and change

The approval chain is `decision-operation.ts` → `WorkshopValidationCatalogPort.readCurrent()` →
`isSubmissionCurrentlyPublishable()` → `resolveSubmissionPublicationCandidate()`. The catalog
port already owns schema validation, canonical hashing and freezing, and explicitly requires
callers to borrow its validated value. Approval nevertheless parsed the complete catalog at
both policy functions. The other production caller, `read-operations.ts`, passes the persisted
Validation snapshot's catalog to the same resolver helper. Its persistence owner first decodes
the nested catalog with `decodeValidationSnapshotWithLineage()` and checks raw historical
hash/length, catalog identity and submission/report lineage.

The helper now accepts the existing `TrustedCatalogSnapshotDataV1` type, and both functions use
that validated data directly. Remove only the two redundant catalog parses and their runtime
import. Candidate validation, the resolver's own validation of the catalog with the candidate,
duplicate-version rejection and approval's fail-closed result remain. No boundary decoder,
historical reader, hash/lineage check, transaction, permission, public API or schema changed.
The resolver constructs a fresh catalog projection; it does not mutate the borrowed input.
No cache, state, helper layer, dependency or new test was introduced.

### Verification and limits

- The identical Review service/persistence, Validation catalog-port and pre-publication resolver
  command passed before and after the edit: 4 files/38 tests each time. Existing cases cover
  frozen resolution versus current catalog drift, capturing the exact current approval catalog,
  rejecting an already published version, malformed provider catalogs and poisoned persistence.
- Additional Validation snapshot canonical/contract checks passed: 2 files/18 tests, covering
  historical decoding, identity/lineage checks and malformed data rejection. All four Workshop
  TypeScript configurations passed; focused ESLint passed with zero warnings. Module boundaries
  passed for 4212 production sources, and `git diff --check` passed.
- Independent review returned APPROVE with no actionable findings after tracing both production
  ingress paths, historical normalization, catalog ownership, resolver mutation behavior and
  approval rejection semantics. The reviewer independently reran `git diff --check`, which passed.
- Full-repository checks/builds, real-browser and remote acceptance were not rerun. There was
  no migration, commit, push, deploy or release.

This is a validation-ownership simplification, not a demonstrated production CPU hotspot.
Test-run durations are not a performance comparison. No comparable complete operation/request
CPU measurement was obtained, including internal invocations and background tasks, so no local
latency, project-wide CPU or billing benefit is claimed. A read-only Cloudflare check of existing
Workers telemetry for 2026-10-15 14:50 UTC through 2026-10-16 14:50 UTC failed at both key discovery
and a dry-run aggregate query with API `10000 Authentication error`; ordinary resource reads
succeeded. This is unavailable telemetry access, not evidence of low CPU or absent events.
No observability settings or remote resources were changed.

Stop after this single repair. Further performance work needs comparable invocation CPU by
Worker, deployed version and event type, including internal calls and Workflow/Queue/cron/alarm
work. The bounded Wiki/Notifications survey found no new issue meeting the evidence threshold;
its separate count/list scopes and poll participation reads retain distinct live responsibilities.

## 2026-10-16 unused highlight prediction follow-up

The preceding Review catalog repair was committed locally as `f3495cfdd` after explicit user
authorization. Its pre-commit hook completed successfully: typecheck/lint stage 32/32 tasks,
test stage 19/19 tasks, including Workshop unit tests 621 files/5596 tests, Local World 9 tests
and Cloudflare 52 tests. The working tree was clean before this round's baseline checks.
This round's changes remain uncommitted.

### Evidence and scope

The production chain is the public Term Widget runtime entry → Widget installation →
`createStreamingHighlightController()` → `advanceHighlightState()` → CSS paint or live-DOM
proof/atomic apply. The Controller is the only production caller of `advanceHighlightState()`;
it consumes the returned state and spans, but never reads `needsApply`. Its actual no-write gate
is `rootMatchesCommittedSpans()`, which checks the live Widget terms against the snapshot and
desired spans. CSS-paint success, live-DOM proof or successful atomic apply still precedes every
presentation-state commit.

Remove only the unconsumed `needsApply` prediction and its exclusive dependency closure:
`computeNeedsApply()`, `committedSpansEqual()`, `lastAppliedVersionToken` and
`markHighlightApplied()`. Controller commits save the same next state directly, without the
unused applied-version parameter. The DOM applier and CSS painter also stop returning the
applied-version field that only fed this marker. These exports are local implementation details;
the built Widget entry exposes install/configure/uninstall APIs, not these results or state.
Repository consumer searches include runtime source, tooling, browser fixtures and public entries.

Keep `lastSnapshot.versionToken`, matching spans, unstable-tail/stable-boundary bookkeeping,
diagnostics, CSS painting, snapshot budgets, live-DOM checks, stream activity, atomic apply,
one-shot reconciliation and terminal cleanup. Tests stop setting or asserting the removed
prediction API while retaining their surviving matching and DOM behavior scenarios.

### Verification and limits

- Before the edit, all 8 highlighting test files/116 tests passed. After migrating the removed
  prediction contract, all 8 files/115 tests passed. The two old predictor-focused cases were
  consolidated: duplicate stable-span retention was retired, and the zero-growth streaming
  input moved into the existing retention case. Identical-snapshot final flush checks spans
  and terminal stream state; run splitting starts with a committed term and verifies its removal
  across a semantic boundary. Existing Controller DOM/painter/retry tests remain.
- The complete Scripts unit suite passed: 70 files/977 tests. Scripts TypeScript and Vue checks
  passed, as did focused ESLint on all eight changed source/test files with zero warnings.
  Module boundaries passed for 4212 production sources, and `git diff --check` passed.
- `build:script` completed before and after the change. Each corresponding current-build
  Chromium mobile streaming/fade harness passed 2/2, using the public Widget entry and matching
  term-index artifact closure. The baseline emitted runtime still contained the discarded
  prediction functions. The fixture's generated scratch output is removed after verification.
- Independent review found the two now-unconsumed renderer result fields described above;
  these were removed within the same issue. The full Scripts suite, types, module boundaries,
  build and browser checks all passed again after that repair. Final review returned APPROVE
  with no remaining actionable findings. The reviewer independently reran the final 8 highlighting
  files/115 tests and `git diff --check`, both passing, and verified all presentation commit
  barriers, drift handling, state ownership and surviving DOM/recovery coverage.
- Full-repository checks, application-zone builds, real Tavern host/device and remote acceptance
  were not repeated. No push, deployment or CDN release ran; only the preceding round was
  committed, and this round's edits remain uncommitted.

This is unused prediction/state removal, not a measured production CPU hotspot. The discarded
comparison was bounded by the existing match budget. No comparable full-pipeline CPU measurement
was obtained, including browser background work; no local speedup, project-wide CPU or billing
benefit is claimed. The browser smoke checks behavior and artifact closure, not comparative
performance. The preceding Cloudflare telemetry authentication failure supplies no CPU evidence
for this browser-local path and was not repeatedly queried.

### Rejected branches and stop boundary

Check IP computes its request-local network diagnostic once. WAF readback verifies successful
managed changes and preservation of unmanaged rules; it is not an expendable duplicate read.
The existing optional-Vercel verifier already reads one switch and dispatches once. Local preview
process cleanup has distinct startup, abort and process-group owners. Source import closure and
emitted static-chunk closure enforce different build contracts. None supplied a worthwhile new
change, and ImportGraph traversal, earlier polling, catalog and Tavern work were not reopened.

Stop after this one removal. Revisit the rejected scopes only with a concrete new consumer or
representative bottleneck evidence; do not create a shared highlighting/polling/cache framework.

## 2026-10-16 Preview plan budget ownership follow-up

The preceding highlight cleanup was committed locally as `29c1c622a` after explicit user
authorization. Its pre-commit hook completed successfully: 34/34 check tasks and 20/20 test
tasks, including Scripts 70 files/977 tests. The worktree, index and untracked inventory were
clean before this round. This round's edits remain uncommitted.

### Evidence and change

The production chain is Preview React store → session `#hydrateReleaseDocumentPlan()` →
`createWorkshopPreviewRegistryResourceBytesPort().fetchReleaseDocuments()` → six-worker fetch
plan → `readWorkshopAuthenticatedExactResourceBytes()`. Before any request starts, the port
authenticates all resource URLs/lengths, checks the resource count and each document's limit,
and rejects a declared aggregate above the existing ReleaseDocument byte budget. Authenticated
resource records are copied/frozen. Each scheduler index is assigned once, and the reader
allocates one exact declared-size output buffer and rejects short or long decoded bodies.

The per-item `reservedBytes`/`retainedBytes` check therefore only recomputes a subset of the
already accepted total. It cannot reject another production plan. `highWaterBytes` and
`onMemoryUsage` expose this bookkeeping only to one test, with no production or tooling reader.
Remove that callback, the counters and their exclusive reporting/error bookkeeping. Keep the
complete upfront admission checks, six workers, output ordering, abort checks, exact reader,
session deadline/cancellation and Worker receiving-boundary verification unchanged.

The concurrency regression retains actual fetch concurrency and complete ordered byte results;
only private accounting observations are removed. Existing invalid-plan tests still require
zero fetches, and representation/decoded-length rejection remains at the exact reader.
The [owning architecture](../../architecture/workshop-local-configuration-preview.md) now states
the complete-plan budget proof instead of requiring per-item counters. No wire/schema,
historical reader, public URL, permission, UI or deployment boundary changed.

### Verification and limits

- The identical fetch-port, authenticated-reader and Preview session unit/integration command
  passed before and after the edit: 4 files/67 tests each time. Coverage includes rejecting an
  excessive plan before fetch, six concurrent requests, ordered complete results despite
  reversed completion, exact decoded lengths, invalid HTTP representations and session recovery.
- All four Workshop TypeScript configurations passed. Focused ESLint on both changed TypeScript
  files passed with zero warnings. Module boundaries passed for 4212 production sources, and
  `git diff --check` passed.
- Independent review returned APPROVE with no actionable findings after verifying the admitted
  immutable plan sum, unique scheduler claims, exact output allocation, failed-read bounds,
  callback consumer closure and unchanged cancellation/error/transfer behavior. The reviewer
  independently passed the fetch-port and exact-reader tests: 2 files/21 tests, plus the diff check.
- Full-repository tests/builds, real-browser/native-host and remote acceptance were not repeated.
  No migration, push, deploy or release ran, and this round was not committed.

This simplifies budget ownership; it does not establish a production hotspot or lower memory
use. The accepted declared total bounds document output buffers for one plan, including active
and completed reads. It does not account for browser transport chunks, existing Worker state,
other sessions or garbage collection. No local latency, complete CPU, process-memory,
project-wide CPU or billing gain is claimed. No new telemetry was obtained; the earlier
Cloudflare authentication failure is recorded above. This source-level proof required no
repeated remote query or settings change.

### Rejected branches and stop boundary

Wiki's Fortune response helper does repeat serialization of its factory's canonical body, but
the sole HTTP caller is force-static and its resource is memoized by version. Without a measured
cost or production behavior failure, another cold-path serialization cleanup did not meet this
round's threshold. Auth generations, aborts, fresh-response checks, credential authority and
historical channel readers retain separate live roles. A tiny write-only phase field did not
justify a separate change. Preview protocol lineage and checking-state selection work were not
restructured without new evidence.

Stop after the plan-budget repair. Keep exact-length, aggregate and verified-closure limits;
do not introduce another scheduler, cache, memory observer or session state machine.

## 2026-10-16 download-count timeout diagnosis

### MCP recovery and query scope

The previous Cloudflare MCP authentication failure is historical. After the operator
reconnected with full permissions, `whoami`, telemetry key discovery and an actual
`dry: true` event query all succeeded for the same account. No API token, remote resource,
deployment or application setting was changed by this investigation.

The primary comparison window is 2026-10-15 16:30 UTC through 2026-10-16 16:30 UTC
(October 15 09:30 through October 16 09:30 PDT). Production Worker
`daoyuan-workshop` used version `7ad18113-347d-44d9-abd4-1f5294f25416` for the
correlated failures. Wide seven-day event queries used adaptive sampling and missed rare
events; their empty results are not absence evidence. Directory failure events were
queried in hourly windows with `abr_level: 1`, then each request was correlated in a
four-minute window, also at level 1. These are retained logs, not a synthetic load test.

### Observed failures

Five `get_package_counts` failures returned HTTP 503 in this window. They belong to
the directory's batched `GET /workshop/api/registry/downloads/counts` read path:

| Time (UTC) | Execution | Wall / CPU (ms) | Failure ID |
| --- | --- | --- | --- |
| October 15 21:16:10.910 | Response Store revalidation RPC | 10691 / 1114 | `891ad708-e630-413a-b5e8-54b435846601` |
| October 16 01:35:01.671 | Counts GET | 10567 / 849 | `f1422e72-4a25-4cfc-8426-16285f5d6cc4` |
| October 16 01:35:22.870 | Counts GET | 10218 / 12 | `64217d11-9ad9-4b7c-93da-c67fd278de9f` |
| October 16 07:41:52.188 | Response Store revalidation RPC | 74 / 26 | `cd6252d4-9fbd-44a1-915c-68c06fd30a42` |
| October 16 14:41:29.214 | Response Store revalidation RPC | 20148 / 7 | `97d9dd37-6d6c-4486-a84f-36632323d1bb` |

Three failures occurred inside `ResponseStoreRevalidator.jsrpc`; they must not be omitted
by a browser-request-only view. Its `outcome: ok` means the invocation completed, even
when the route reported 503. All five application errors have `kind: UnknownFailure`.
The current sanitizer intentionally projects unknown errors to that value, and the counts
handler supplies no owner-defined error projection. Therefore neither the roughly
ten-second durations nor this error kind proves a Redis timeout. The 74 ms failure also
shows that these failures cannot all be classified as deadline expiry.

The installation path had one observed artifact GET 503 in the same window, at
October 16 14:37:00.186 UTC. Its owner projection identifies
`admit_artifact_download`, `phase: limiter`, `classification: operation-failed`,
and 238 ms phase duration; the complete invocation used 904 ms wall and 40 ms CPU.
This is admission failure before file checking, signing and count writing. It is not
an observed installation counting timeout. The bounded installation query found no
`phase: counting` timeout in this window; this is not a guarantee about earlier history
or client-side/network failures outside the retained Worker events.

An additional retained-history check covered approximately October 9 16:35 UTC through
October 16 16:30 UTC; the earliest boundary rolled forward with the seven-day retention
window. Daily installation aggregations used `abr_level: 1` and interval 1. All 24
observed `issue_private_artifact` failures belonged to `file-check / operation-failed`:
10 on October 11 and 14 on October 15. October 11 was checked by phase/classification
grouping; all 14 October 15 events were expanded and had 335–1896 ms phase durations.
There were also 11 `admit_artifact_download` failures across this history; only the
recent limiter sample above was individually classified here. None of the observed
issuance failures provides evidence of a counting timeout. This does not identify the
internal cause of the file-check or earlier limiter failures.

### Call-path interpretation and next boundary

Directory reads run current signed Registry admission, then the disposable runtime cache,
then a single Redis snapshot `EVAL` containing `TIME + HGETALL` on a miss. Installation
GET runs authentication, Redis limiter, current Registry/private-file admission, local
signing, and finally synchronous atomic deduplicated count recording before returning
the capability. HEAD does not sign or count. Actual artifact bytes travel directly from
object storage after capability issuance. The observed directory failures and the
installation limiter failure are separate behaviors.

The installed Response Store adapter can amplify an unsuccessful read: an expired entry
regenerates through RPC; a non-cacheable response causes lookup to fall back to a direct
route execution. A 503, or a successful count response whose remaining shared TTL is zero,
can cause the generic `Vinext response-stage regeneration was not cacheable` message.
That message is a secondary cache outcome, not the originating exception. The source
proves this possible repeated work; it does not prove that it caused these five failures.
The revalidator supplies an execution context. Cache get, schedule and write failures are
already contained, so a missing cache scheduler is not a supported explanation for 503.

Stop this round at diagnosis. The evidence identifies the directory read path as the
location of the observed long count failures, but does not distinguish current Registry
I/O, Redis snapshot I/O and other exceptions within that read. A subsequent repair should
first preserve safe owner-defined phase/error classification at this boundary, then
reproduce the identified failing operation before changing timeout, caching or retry
policy. Do not move installation counting to the background or return a capability after
failed counting. The existing 10-second Redis deadline and prior decoding optimizations
are not new candidates without new evidence.

Only this existing record was updated; production code, tests and contracts are unchanged.
No before/after speedup, project-wide CPU reduction or billing benefit is claimed. The
table includes correlated internal RPC CPU, but it is not a project CPU total and does
not include unrelated requests or all cache-write work.

Independent review returned APPROVE with no actionable findings. The reviewer independently
queried each of the five exact request IDs in four-minute windows at adaptive sampling
level 1, confirmed every failure ID, version, execution kind and wall/CPU value, and checked
the read/write call chains and diagnostic limitation. `git diff --check` passed. No code
tests, builds or browser suites were run for this documentation-only diagnosis, and no
commit, push, deployment or release ran.

## 2026-10-16 safe download-count phase diagnostics

Directory failures lost their originating exception at the Registry read boundary.
Existing phase metadata now survives that cause-free mapping and distinguishes Registry
current/descriptor/Index operations from Redis snapshots, count projection and runtime
initialization. Known owner codes classify timeout, connection, configuration, schema,
integrity and provider-response failures; unknown errors keep their phase without raw
provider detail. The existing failure schema and historical readers are unchanged.

Concurrent count misses still share one authority read. Each rejected caller receives a
separate error identity with transferred diagnostics, allowing the existing reporter to
return a log-matched failure ID for each HTTP response without changing global deduplication.
Public responses, caching, verification, retries, atomic installation counting and the
30-second Registry / 10-second Redis deadlines retain their existing behavior.

The [operational tracing guide](../../operations/status-monitoring.md#download-count-failure-tracing)
owns the phase table, response-to-log query steps, RPC correlation and sampling limits.

Review removed three redundant HTTP phase wrappers: the shared JSON encoder already
records `response_projection`. The HTTP integration now advances to the ten-second
deadline and covers timeout, one shared Redis read, separate response/log IDs and recovery;
the overlapping adapter deadline case was removed. SDK timeout normalization, Registry
failure, privacy and response-projection coverage remain.

Validation before cleanup passed 13 files/159 tests, all four Workshop TypeScript
configurations, ESLint and module boundaries for 4212 production sources. Independent
review approved the diagnostic implementation and passed 7 files/102 tests. Cleanup
validation covers the HTTP, Redis adapter and shared JSON encoder: 3 files/39 tests,
test-config typechecking, focused ESLint and `git diff --check`.

Real Cloudflare RPC transport and Response Store regeneration remain unverified locally;
an installed-adapter unit-test attempt reached a build-only `virtual:` loader and was
removed without new test infrastructure. The prior MCP evidence shows RPC reaches this
handler; new production diagnostics require separately authorized deployment/acceptance.
No full build/browser suite, remote write, commit, push or release ran, and no performance
or billing gain is claimed. The originating timeout still needs the new live phase evidence.
