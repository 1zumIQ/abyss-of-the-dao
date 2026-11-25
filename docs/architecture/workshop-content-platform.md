# Workshop Content Platform

Workshop authors, reviews, publishes, discovers and locally previews DLC/MOD content for exact DaoYuan card versions. Workshop and Scripts are delivery units; their business capabilities have complete package owners under the [capability-package specification](./capability-package-boundaries.md). Editor owns authoring, Review owns human decisions, Validation owns validation runs and reports, Publication owns release execution, Registry owns discovery and Registry publication, Assets owns uploads and object cleanup, Workshop Governance owns identity, access policy and moderation, Workshop Administration owns the administration console, and Previewer owns local preview. Tavern Runtime owns host observation and writes. Data owns original card inputs and Card Data owns derived manifests and opening data. Wiki remains Auth issuance authority.

These are target source boundaries, including packages not yet implemented; they do not assert completed moves. Each capability owns its state, UI, operations, repositories and tests. `@daoyuan/database` owns the single schema, append-only migration lineage and transaction mechanisms; capability repositories share that transaction boundary without creating separate databases. `@daoyuan/workshop-client` owns shared client data, Auth/embed and shell integration. `apps/workshop` owns page/route adapters, configured runtime entrypoints, environment/provider binding and deployment. These established package responsibilities remain intact while dedicated App-owned features may retain their complete implementation under the general ownership rule; shared mechanisms do not require moving every page into a package. [Project structure](./project-structure.md) records the current checkout.

## Identity and content

CardManifest is exact registered coreVersion/source/formal-name/aliases/hash/components/entries, not a Workshop package or inferred latest series. CardComponent is curated independent functionality with unique entry membership and required core root. Actual LocalSnapshot differs from official defaults. SourceBinding tolerates body edits but identifies exact stable source/name/position/observable evidence, never fuzzy title/body match.

MOD package identity has one immutable publisher owner; DLC is official admin-managed and publisher-null. Public publisherId is permanent pseudonym; raw Discord lookup is server-private and separate from verified session. Current account status/role/ownership is checked for every write; banned disables all writes, moderator/admin powers are explicit and audited. Reads are not writes: a banned MOD owner keeps read-only access to that MOD's own Drafts, while review reads and every capability check require an active account. Lookup-key phased rotation preserves dormant identity; no shared Auth DB access.

One package/exact stable x.y.z release is immutable atomic content: presentation/summary, dependencies/conflicts, Worldbook/Character/Regex entries, README/CSS/order/assets and optional opening presets. entryId/assetId is stable server identity, independent of local UID/Regex ID, display title or component ownership. Images are external canonical WebP identities, never binary files inside .dymod.

Draft may be incomplete and mutable with global revision/CAS. Submission freezes full validated snapshot. Review approve/reject is distinct from technical publication/attempt state; failed publication remains approved readonly and authorized retry reuses frozen identity. New version inherits highest release authoring snapshot and stable identities, not compiled Blob URL/body reverse parsing. [Editor](./workshop-authoring-editor.md) owns detailed workflow and transport/quotas.

## Trust, dependency, and release

.dymod is deterministic strict signed manifest plus exact files closure, server compilation and Ed25519 protected RFC8785 message. [Format](./workshop-dymod-format.md), [Registry wire](./workshop-registry-wire-v1.md), [Index v4](./workshop-registry-index-v4.md) and [schema lifecycle](./schema-evolution.md) own actual versions. Verify historical raw signature/hash/closure before normalization, never rewrite immutable bytes.

Dependencies/conflicts are resolver-node ID→SemVer range, connected to required core. Core/component and package versions are distinct node semantics. Resolver chooses deterministic preferred exact closure and final graph determines ordering; no-dependency tie-break stable. Worldbook/Character and Regex order separately; package withdrawal and release yank are separate. Historical installed yanked/withdrawn evidence remains diagnostic; discovery/new download eligibility is current authority. Preset-only package can have no runtime/dependency graph under current schema.

Registry publication materializes one signed descriptor + canonical Index + hash-bound RD/directory and immutable .dymod. Neon/R2/Workflows are not one transaction; fence/idempotency/ledger/object readback/pointer CAS/finalization provides correctness. Browser pins one generation/tab session, lazily verifies exact RD and solves all selected components/packages in one Worker graph. No server receives local card/body/proposal or owns a user solve session. [Local preview](./workshop-local-configuration-preview.md) and [Tavern](./workshop-tavern-integration-v2.md) own controlled apply.

## Published images

A release's images are public objects named by content. Releases approved under
content compiler profile v4 publish each image at its package-shared pathname
`packages/<packageRecordId>/assets/<sha256>.webp`: one object per distinct
image, package and environment, referenced directly by every release of the
package that holds those bytes. Changed bytes have another hash and so another
object. Releases approved under an earlier profile keep the release-keyed
pathname `packages/<packageRecordId>/releases/<version>/assets/<sha256>.webp`
they signed; their objects and URLs are never moved, mapped or proxied, and no
release is migrated or republished. A package starts sharing with its next
approved version, which stores each of its images once at the shared pathname,
also those inherited from a release-keyed predecessor. Images are not shared
across packages or environments, and private Draft uploads are unchanged.

Every publication keeps its own object ledger row per image; rows of several
publications of one package may name the same shared pathname. Before any
asset step runs, publication settles, in one database transaction, each
planned shared image for which another publication of the same package,
environment and public origin already holds a verified row of the same
pathname, hash, length and media type: the row adopts that stored URL, ETag and
content type and becomes verified. No Blob is uploaded, downloaded or decoded
for it, because the object is immutable and its earlier readback and
byte-level verification stand. Only images without such a row are read from
their source, written, read back and verified, exactly once per package.

Publication never deletes a published image. A failed publication, a retry or
a new attempt only adds or re-verifies rows. The single removal path is the
cleanup inventory of a hard-deleted never-released package, which no release
can reference: its publications may hand off the same shared pathname more
than once, cleanup removes the object and its derived images once and records
the remaining items, and a batch is blocked while any publication row still
names one of its objects.

Rollout is reader first. Apply
`20261113105704_contract_shared_release_image_keys` with `daoyuan db migrate`
at any time before the writer: it only relaxes the pathname check and
destination uniqueness, so the running Worker keeps working. Release Scripts
and deploy Wiki, which read the new signed versions and serve shared image
URLs, before deploying Workshop, whose approvals then freeze profile v4. The
first available release with a shared image moves the public Index to v6;
runtimes older than that Scripts release fail closed on it until they update.
Publications approved before the Workshop deploy finish release-keyed under
their frozen plan. Rows and signed objects of the new versions are not readable
by the previous Workshop release, so recover by rolling forward. See
[schema lifecycle](./schema-evolution.md) for the versions.

## Storage, safety, and evolution

Git/Card Data owns source-derived generated manifests; Neon owns relational identities/roles/workflow/history plus versioned canonical JSONB; R2 owns environment-separated public/private objects with ledger; Upstash owns existing rate/atomic state. Image normalization/quotas/CAS/resource cleanup follow owning adapters, never speculative provider abstraction. Ordinary builds/deploys do not run migrations or publish CDN.

Never-released package may hard-delete under finalization mutex with independent cleanup inventory; released package withdraw/yank preserves immutable releases/artifacts/history and does not cascade visibility to dependents. Current public projection reflects own availability, not recursively hidden dependents. Unsafe raw HTML/Markdown/CSS/URLs/scripts never gain execution beyond explicitly owned parser/security policy. Consumer private capability excludes all unpublished material; admin document is top-level anti-framed.

Workshop shipped baseline is e69328810bc0f6bd0bbd4baa2169b0638166af9a / Scripts 20260829181215-e693288. SQL/history is append-only. Browser/Neon/R2/Registry/cache/independent host/page/Worker readers retain every reachable shipped version with reader-first rollout and documented retirement proof. Former prelaunch resets are not current authorization.
