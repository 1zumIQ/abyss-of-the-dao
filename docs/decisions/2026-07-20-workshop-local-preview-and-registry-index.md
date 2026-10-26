# ADR: Use local ephemeral preview, materialized Registry snapshots, and local solving

> Status: Accepted; V1 implemented 2026-07-21
>
> Date: 2026-07-20
>
> Stable specification: [Local preview](../architecture/workshop-local-configuration-preview.md)
>
> Solver decision: [Backend checkpoint](./2026-07-20-workshop-local-resolver-backend-checkpoint.md)
>
> Related specifications: [Content platform](../architecture/workshop-content-platform.md), [Card components](../architecture/workshop-card-components.md), [.dymod format](../architecture/workshop-dymod-format.md)
>
> Component amendment, 2026-08-23: Package presence remains physical ledger ownership. Ordinary optional CardComponents instead have logical selection membership: closing removes their dependency closure and disables all members. Character-pool implementation groups still replace only reviewed peers. This supersedes treating all components as irremovable actual roots.
>
> Maintenance amendments: Original 15-minute Vercel Cron/Production-to-Preview relay was replaced by [8-hour cadence](./2026-07-28-workshop-neon-scale-to-zero-maintenance-cadence.md), then [two-hour cadence](./2026-08-13-workshop-database-consolidation-rebaseline.md) (`10 */2 * * *`). [Cloudflare migration](./2026-07-30-workshop-vinext-cloudflare.md) uses independent environment triggers, no relay. [Registry metadata Queue](./2026-08-27-workshop-registry-metadata-queue.md) now owns maintenance: Cron sends scheduled reconciliation, committed metadata mutations wake the environment's sole Queue, and active deployment hooks detect Manifest drift. Internal HTTP/manual registry publish/Vercel Cron/relay paths were removed.
>
> Deployment amendment, 2026-08-14: Original Preview-only/no-Production statements are historical. The same V1 file adapter shipped on Cloudflare Preview/Production; Production has used the same implementation/access gate since 2026-08-03.

## Target capability ownership

The [capability-package specification](../architecture/capability-package-boundaries.md)
amends physical ownership without changing the behavior and historical delivery
evidence below. Previewer owns the complete local-preview UI, session/store,
Worker lifecycle and execution. Registry owns the complete browsing, consumer
session, pinned identity/cache, acquisition, persistence and publication authority.
Domain owns shared wire models and solver semantics; Rules owns shared judgments
and complete verification. Previewer consumes Registry through its narrow access
port and does not duplicate that session. Workshop Client supplies feature-independent browser
integration; Workshop App retains pages/routes and configured resource/entrypoint
binding. Remaining package extractions are targets, not completed work.

## Context

The old server accepted only card `data.name`, selected defaults, resolved versions, and stored UUID/revision/CAS/quota configurations in Neon. It could not observe actual modified Worldbook/Regex content and incorrectly described desired defaults as installed state.

Users need full local JSON recognition, exact release identification, default comparisons, DLC/MOD adjustments, dependencies/conflicts, and content diffs. Private local content requires no cloud save/export/application/cross-device recovery in V1. Public manifests/releases/constraints have no secret server-solving authority. Each changing logical Registry generation can be prebuilt, signed, immutable, and cached. Internal TrustedCatalogSnapshot may help migration/tests but is not the public wire schema.

## Considered options

### 1. Keep server-stored user configurations

Rejected: inaccurate local state plus unnecessary privacy/Auth/quota/migration/deletion lifecycle, contrary to refresh-loses-state V1.

### 2. Temporarily POST full card content

Rejected: even without database writes, private bytes cross HTTP/memory/proxy/logging boundaries unnecessarily.

### 3. Send normalized state to a stateless server solver

Rejected, superseding an early tentative choice: public facts can be locally verified; remote solving adds requests/logs/generation inconsistency.

### 4. Assemble full Index from Git and Neon on each request

Rejected: introduces database availability/partial publication/latency to public reading. Materialize before publication.

### 5. Embed every release body in one Index

Rejected: lists/solving need summaries; bodies/README/CSS/order make every generation/session unnecessarily heavy. Split one logical snapshot into Index and exact ReleaseDocuments.

### 6. Start with a sparse per-package registry

Deferred: the reviewed catalog fits one bounded full Index. At 75% budget, open a sparse/sharded ADR; no parallel V1 protocol.

### 7. Build a general solver kernel

Rejected. Semver and graphlib are not version solvers. The later checkpoint selected fixed Rust PubGrub 0.4.0 browser WASM with a thin domain adapter, without first-party generic algorithms.

### 8. Use one withdrawal state for releases and packages

Rejected: bad exact releases need history/diagnosis and same-package upgrade/downgrade. Separate package withdrawal from release yank.

### 9. Bind SSR and Worker through a page-level lease

Rejected: server verification cannot replace browser signatures; shared SSR generation makes navigation/cache brittle. SSR may read current independently; hydrated consumer surfaces all use the browser's self-verified pinned Index. No generation URL/Cookie/server session/page lease/runtime coordination API.

### 10. Send one package through navigation or separate candidate baskets

Rejected: users analyze multiple choices against real installations in one tab-memory proposed state across directory/details/preview. Add/remove/pin/repair do not navigate, install, or persist.

### 11. Persist direct versus transitive installation origins

Rejected: actual Tavern content cannot prove provenance after recapture. Installed releases are ordinary dependency nodes; current unapplied actions may track temporary user/solver origin for explanation/undo/cleanup only.

### 12. Automatically switch existing nodes to solve conflicts

Package removal and entry activation remain explicit. Ordinary optional components are the amended exception: stable-ID soft preferences may be omitted for hard package goals with visible undoable closure removal/member disablement. Explicit component restore/close are hard roots/exclusions. Character-pool peers retain separate replacement semantics.

## Decision

### 1. Keep raw snapshots local and previews ephemeral

V1 full JSON includes all Worldbook/Regex entries under inspection. Future V2 supplies main/controlled additional books/effective Regex through a versioned local adapter. Partial means external environment cannot be proved; it never excuses missing known ReleaseDocument closure. Withdrawn tombstones cannot form valid plans.

Raw JSON/bodies/names/comments/SourceBindings/local hashes never enter HTTP/Neon/Redis/Blob/server caches/logs/telemetry. Anonymous configuration starts proposed from actual; defaults serve comparison/reset/new entries only. No persistent browser/server state, export, apply, or configuration ID. One tab-memory consumer session survives internal navigation and clears on refresh/close/leaving consumer routes. Replacing a card clears adjustments/pins/exclusions/undo; first card selection may merge earlier package choices. Public snapshot bytes use ordinary caches.

### 2. Define component semantics at build time

Reviewed manifests own components/members/defaults/dependencies/conflicts/SourceBindings. Runtime exact official-name/alias matching classifies entries exact/modified/ambiguous/unmatched, without inferring semantics from bodies, approximate names, binding coverage, or unique candidates.

Failed name matching yields `unsupported-card`, error-level no verdict. Generic local reading and exact package history still work, but defaults/core/component solving/application stop. Worldbook/Character comments and Regex scriptName use strict `[DLC][title][x.y.z][packageId#artifactHashPrefix][entryId]` or MOD markers; titles are display-only, contain no brackets, and have no escape syntax. Index validates full package/version/artifact identity; ReleaseDocument verifies entry mapping/closure. No title/body guesses. Tombstones expose `unverified-withdrawn` diagnostics only.

Unsupported cards still check exact package-to-package history; core/component edges are `core-unverified`, without candidate search/add/upgrade/repair/full closure/valid verdict.

### 3. Split one logical generation into layers

```text
RegistrySnapshot
├─ signed current descriptor
├─ one full registry-index.json, HTTP Brotli
├─ exact release-document.json files, HTTP Brotli
└─ exact artifact.dymod archives
```

Index owns solving/catalog summaries, ReleaseDocument full nonbinary exact content, artifact the signed install archive. Solve first, hydrate exact closure only; V1 never automatically downloads artifacts. Patch 1 revises artifact access, not identity/local-solving boundaries.

Manifests retain matching aliases/bindings/components/entries/defaults. Release summaries retain constraints/light display/identity/hash/length/media. Historical Index v1 public artifact locators retain that meaning; Patch 1 v2 removes them and clients construct canonical install entries from package/version. Yanked releases retain only read-only documents. Entries/bodies/defaults/order/README/CSS/images/author-review details do not enter Index.

ReleaseDocument atomically carries identities, display bodies, normalized Worldbook/Character/Regex, defaults/order/inspection text/resource metadata, and dependency/conflict cross-checks. No image bytes/ZIP/draft-review facts/compiled executable output.

### 4. Materialize generations and pin browser consumer sessions

Manifest-support/release/yank/withdraw/restore mutations produce deterministic validated immutable objects. Write and reread/verify everything before single-writer/CAS current switching; failures retain the previous generation. V1 uses one mutation per generation, no temporal batching, and releases become public only after the complete switch.

Unpublished-package hard deletion may clean only proven pre-public `release_published` reservations: pending/failed requests and building/failed snapshots. Running/ready/uncertain CAS returns retryable in-progress; succeeded/current/superseded history is never deleted. Hand ReleaseDocument ledgers durably to independent `registry_release_document` BlobCleanup before deleting FK-ordered snapshot/object/request rows: planned entries hand expected identity with empty destination for crash-window probing; written/verified entries include URL/ETag. Cleanup writer emits V2; reader migrates V1, rejects future versions. Global Index GC is separate. No permission to delete old user configurations.

All public listing/search/filter/publisher/history/detail/SSR reads use materialized Index, never a second request-time Neon public model. Neon owns private authoring/review/audit/publication and immutable release facts.

SSR may show a complete different generation briefly. On entering consumer UI, browser fetches/verifies current and pins exact Index; hydrated directory/publisher/details/actions/preview/configuration reproject to it. Author/review/admin are outside this session. Do not monitor current or switch silently; refresh creates a new session, and long-lived conflicting facts cannot coexist.

### 5. Bind trust domain, generation, and content with signatures

`/workshop-static/registry/v1/current.json` references `/workshop-static/registry/v1/indexes/{indexSha256}.json`. Hash/length always cover RFC 8785 canonical uncompressed bytes, independent of Brotli transport.

Sign schemaVersion/trustDomain/generation/createdAt/expiresAt/contentBaseUrl/indexPath/hash/length using environment-isolated Ed25519 keyrings and distinct `daoyuan.workshop.registry-snapshot` context. Built app roots alone define trusted public keys; downloaded registries cannot expand trust. Deploy readers with old/new keys before signer rotation; retain keys for still-reachable valid descriptors.

Generation is a positive monotonic PostgreSQL sequence decimal string per trust domain, allowing gaps. Hash identifies content; schema interprets it; ETag validates HTTP. Session fixes domain/generation/hash. Descriptors expire after seven days and reverify per session. Renew when at most 24 hours remain, reusing unchanged Index rather than rebuilding release/artifact objects. Original 15-minute Vercel Cron/relay/manual publish commands are superseded by the Queue amendments above. Missing current means uninitialized; even an empty catalog needs a signed snapshot. Publication/maintenance actions are external writes requiring their own authorization.

V1 does not persist a maximum generation and claims no full TUF rollback/freeze protection. The original future-install requirement was subsequently resolved by the Tavern V2 ADR's explicit acceptance of still-valid older generations.

### 6. Constrain locators, caches, and last-known-good state

Descriptor fixes the environment's canonical contentBaseUrl; Index supplies controlled relative paths/hash/length/media, not arbitrary URLs. Existing immutable record/version paths may remain; hashes remain authority.

Current uses strong ETag and conditional revalidation on each new session. Hash-addressed Index/ReleaseDocument use `public, max-age=31536000, immutable`. Historical public artifacts shared that cache; private Patch 1 uses private/no-store capability envelopes plus 300-second URLs. Complete still-valid older CDN generations are acceptable.

A trust-domain-specific public Cache Storage keeps at most one verified descriptor/Index; fully write immutable objects before switching a small pointer. Never cache cards/snapshots/actual/proposed/local hashes/diffs/user-derived state there. ReleaseDocuments use ordinary HTTP cache only.

On update failure, fully reverify cached domain/signature/schema/hash/expiry and show localized last-known-good status. Expired/unknown-key-schema/bad-signature-hash stops selection/solving while local read-only preview survives. Do not expose internal generations/hashes or fall back to server solving/Neon public queries.

### 7. Separate package withdrawal, release yank, and tombstones

Only available releases of available packages enter candidates/pins/new valid closures. Yanked releases retain visible history/exact details, constraints/artifact identity/read-only documents for installed diagnostics, but no install locator/capability/search eligibility. Historical public URLs cannot be recalled; previously signed private URLs remain usable until expiry. Valid plans must choose another available version.

Withdrawn packages disappear from discovery/details (404), with minimal Index tombstones retaining package/version/hash/dependency/conflict/core facts for historical diagnostics only. Neither action destroys history/bytes or constitutes access control. Draft/submission/unpublished facts never enter Index.

### 8. Share one state and complete two-phase checks

Previewer owns one preview session/lazy Worker across directory/details/preview/configuration; the consumer layout mounts and configures its package entry. Registry owns acquisition and the authoritative pinned-generation cache; the Worker receives verified facts through the preview port. Worker holds verified pinned Index, lazy ReleaseDocuments, local snapshot, actual/proposed. Main thread selects files, performs constrained authenticated-public-locator I/O, and projects bounded UI. No Registry identity through server sessions/Cookies/URL/leases.

Import identifies ordinary installed exact nodes, retaining installed preferences unless users pin. It never changes versions/adds/removes/toggles. Yanked/withdrawn actual state remains diagnostic, never silently replaced or valid.

Explicit add/remove/upgrade/repair authorizes local resolution directly. Commit complete successful proposed state atomically with visible direct/transitive diffs and whole-action undo; failure retains direct intent/minimal proven conflicts without partial closures. Temporary action provenance may clean only solver-added, not-actually-installed, now-unused nodes. Repair may add dependencies/change unpinned versions, but cannot remove/disable actual packages, override pins/exclusions, or silently cascade removal. Amended optional-component omission must be visible.

Known available/yanked documents require complete unique typed entry closures; missing/duplicate/unknown entries or multiple versions block. Missing package/version in pinned Index yields `PACKAGE_RELEASE_NOT_IN_SNAPSHOT`, no verdict and refresh/reselect recovery. Wrong 16-character hash prefix yields blocking `PACKAGE_RELEASE_ARTIFACT_MISMATCH`; title changes do not change identity. Body changes warn without invalidating dependencies. Restore-original resets controlled body/scope/injection/Regex while preserving proposed enabled; reset-switch-defaults is separate. Tombstones remain unverified/invalid for full planning.

Remove creates hard exclusion; resolver may seek unpinned alternatives but never re-add/cascade-delete. Runtime-disabled selected package/components still satisfy dependencies; solver ignores individual activation. Optional component membership actions differ from package runtime switches; only physically addressable manifest candidates can be restored as hard roots.

Directory split-plus adds with latest preference, unpinned; dropdown offers the newest three available exact releases as pins. Exact details add/switch with hard pin; same-version state shows installed/selected. Yanked versions offer history only. Explicit pin/unpin/remove belongs to node/configuration/detail controls, not card plus.

The single graph merges actual/proposed with one node per package/component/core and current/target versions together. Show installed/retained/added/version-change/uninstall/component-close/entry-disable states with keyboard/non-color semantics. Shared dependencies use ordinary multiple edges. Deterministic layout permits pan/zoom/focus/select, never graph editing. Configuration expands this same state.

Without a matched card, package-only checks remain available with localized incomplete-core guidance and local file selection. First file merges earlier choices; replacement resets them. Pipeline is `solve -> exact closure -> fetch/verify documents -> hydrate defaults/order/bodies -> diff/content checks -> final verdict`. Solve success alone is not valid. Network/hash/schema/identity/cross-check failures are incomplete/blocking, not invented conflicts; unaffected local reading survives.

Use one diff view rather than dual actual/proposed panels. Unsatisfiable actions retain the last complete graph plus direct intent/minimal proven conflict relations. Checking has no verdict; completed results are valid/valid-with-warnings/invalid. Unsupported/missing-snapshot/expired/cancelled/exhausted/network/profile-limit states have no verdict. Bind async work to sessionRevision/actionId; drop stale results after replacement/undo/new action. Snapshot expiry invalidates work and disables modifications/repair, preserving read-only content/diffs until refresh and recapture.

### 9. Use a maintained constraint kernel

PubGrub propagation/learning/backjumping plus candidate pruning/intersections/unit propagation/MRV/stable ties implements deterministic first solution, not global optimality. Exclude withdrawals/yanks/hard exclusions; prefer hard pins, installed exact versions, then descending SemVer. Actual package presence is hard until explicit removal; amended components are soft except explicit roots/exclusions. Tie by full package ID. Build final graph/cycle/core/order only after version selection. UI uses localized business explanations, not solver internals.

Fixed Rust 1.92.0/PubGrub 0.4.0/wasm-bindgen 0.2.126/Cargo.lock live in `packages/previewer/solver`; committed outputs in `packages/previewer/generated/resolver` need no Rust during ordinary builds. Strict TS Zod/semver compiles bounded candidates; WASM owns solving; graphlib owns final graph. No vendoring/patching upstream MPL-2.0. Upgrades require audit/differential/property/real-Worker/production verification.

Do not claim an arbitrary decision count is a correctness cap. Record bounded counters/time/final WASM memory, with operational iteration/deadline/cancellation/lifecycle watchdogs. Failure yields `resolution-incomplete`, never false UNSAT.

### 10. Enforce V1 resource budgets

Index caps: 16 MiB canonical uncompressed, 4 MiB Brotli, 10,000 packages, 10,000 releases, 256 releases/package, 100,000 dependency/conflict edges, 64 manifests. Publishers/clients reject whole over-budget generations without truncation; 75% starts alarms/new Index ADR.

ReleaseDocument caps: 12 MiB each, proposed closure 768 releases, verified document total 64 MiB, 10,240 entries. Package/entry caps share `WORKSHOP_TAVERN_PROTOCOL_LIMITS`; 2026-09-17 raised both from 256/4,096 to 768/10,240, a reader-only widening. Host source/target/components/logical closures use the same caps. Lazy images are excluded. `CLIENT_PROFILE_LIMIT_EXCEEDED` reports dimension/measured/limit, never conflict. Derive model node/edge/relation/diff budgets from closure/local-entry bounds; purely explanatory display caps truncate with omitted counts. Record 75% watermarks. Publication does not yet enforce this client profile; distribution-backed gate design remains separate in [profile alignment](../compose/spec/workshop-preview-client-profile-alignment.md), S3.

Local JSON caps: 16 MiB UTF-8, depth 32, combined Worldbook/Regex 4,096 entries, 200,000 JSON nodes, any string 4 MiB. Bounded decoding precedes matching. Reject whole input without partial checks/truncation/server upload.

### 11. Constrain V2 writes

Plugin MOD content belongs to its additional book. Main-book entries cannot be added/rewritten/deleted, only safely matched enabled projections. Managed MOD Regex is character-level; other Regex is read-only. Apply revalidates the exact preview snapshot and aborts drift. V1 has no apply.

## Existing package-manager precedents

[Debian](https://wiki.debian.org/DebianRepository/Format) signs index metadata; [APT solver](https://magenta.jak-linux.org/bin/solver3.pdf) and [PubGrub](https://dart.googlesource.com/pub.git/%2B/f27dcfdb/doc/solver.md) demonstrate propagation/backtracking/reasons; [npm](https://github.com/npm/registry/blob/main/docs/REGISTRY-API.md) separates metadata/artifacts; [Cargo](https://doc.rust-lang.org/cargo/reference/registry-index.html) informs later sparse caching; [TUF](https://theupdateframework.io/docs/metadata/) explains freshness/snapshot boundaries without implying full V1 protection.

## Consequences

Private bodies remain on-device; one verified session/state supports consistent lists/details/multi-package diffs and immediate local solving. Materialized generations cache well and mature algorithms minimize first-party correctness code. Server configuration CRUD/quota/CAS/upgrade/runtime solving retire.

Costs include signed atomic publication, full Index verification, bounded Worker/document hydration, temporary SSR/browser generation differences, complete known local closures, explicitly incomplete external-environment proof, manual session refresh, separate yank/withdraw semantics, Rust/MPL audits, and future ADRs if budgets or freshness requirements change.

## Migration

Retire name-only server configuration, Neon user-config authority, server solving/upgrade apply, request-time public Neon reads, body-heavy Index, naive recursive search, inferred installation provenance, import-time changes, single withdrawal state, page leases/generation URLs, per-page state/Workers, approximate Manifest matching, and automatic installed-package removal/toggles.

Historical configuration schema/records may remain after writers/runtime stop. Their existence is not cleanup authorization. New identities trust signed descriptors/Index; Patch 1 separately replaces old download redirect compatibility. Any physical legacy cleanup requires independent design/audit/explicit approval. Recorded commands/maintenance boundaries authorize no publication/deployment/deletion.
