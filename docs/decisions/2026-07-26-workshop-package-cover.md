# ADR: Add public PackageRelease cover images

> Status: Accepted. D-001 through D-031 are confirmed. D-022 supersedes D-012/D-013; D-030 supersedes D-003 encoding differences and D-010's lossy profile; D-031 supersedes D-009/D-017 directory geometry.
>
> Date: 2026-07-26
>
> Specification: [Package covers](../architecture/workshop-package-cover.md)
>
> Authorities: [Authoring](../architecture/workshop-authoring-editor.md), [.dymod format](../architecture/workshop-dymod-format.md), [Registry wire](../architecture/workshop-registry-wire-v1.md)
>
> Pre-launch cleanup/rebaseline premises below are historical evidence, not permission to clear shipped data. Current changes follow [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md).

## Context

Images have stable `assetId`, mutable virtual paths, and immutable `blobId` content identity. Registry carries lightweight release facts rather than image inventories. Directory cards need optional explicit `assets/cover.webp`, the same lossless profile as other assets, stable first-image/title fallback, and a compact editor control. Reusing the full portrait library-selection model would add renaming/copying/derivation lifecycle complexity.

## Decision drivers

Keep paths predictable, optimize delivery variants without changing lossless asset identity, reuse compact UI patterns, provide deterministic fallback, avoid derivation/order/crop-editor state, and preserve immutable releases.

## Confirmed decisions

### D-001: Use one fixed explicit-cover path

The optional image resource is exactly `assets/cover.webp`.

### D-002: Upload covers separately

Do not select/copy/derive from existing draft assets. Authors separately upload the same original for portrait/cover if desired; small duplicate cost avoids derivation relationships.

### D-003: Historical cover-only lossy encoding, superseded by D-030

Originally ordinary images used `lossless: true, effort: 6` and covers `quality: 90, effort: 6`, sharing orientation correction, longest edge 4096, no upscaling, metadata stripping, and caps. D-030 removed the distinct cover profile/normalizer.

### D-004: Use stable fallback

Without explicit cover, select the first image by binary `assetId` ascending. Without any image, generate a UI-only title placeholder. Authors do not edit ordering.

### D-005: Keep settings in Basic Information

Reuse compact portrait preview/upload interactions, without library selection, crop/filter controls, or independent editing flows.

### D-006: Let the path alone identify the cover

No `coverAssetId`/marker in draft/submission/manifest. Basic Information cover mutations exclusively create/replace/delete the reserved path. Ordinary mutations cannot create/rename to it or rename a cover. First upload creates stable assetId; replacement preserves it; removal enables fallback.

### D-007: Limit the initial scope to public PackageCard lists

Directory and publisher lists share one projection/fallback. Package/exact-release detail pages gain no cover/hero.

### D-008: Generate no-image placeholders only in UI

Stable packageId chooses colors and title-derived inline SVG. No Blob/draft/submission/manifest/ReleaseDocument/Index/resource-count changes. The visible title remains identity/search/accessibility authority; SVG is decorative.

### D-009: Historical top 16:9 card geometry, superseded by D-031

The original full-width top slot used centered cover fit and no crop/focus data. Current cards are horizontal/compact; the lasting principle is presentation-only cropping without asset-identity changes.

### D-010: Keep covers ordinary reusable assets

Except reserved-path mutation/thumbnail priority, a cover uses ordinary lossless preview/count/publication/reference cleanup. Character/README/CSS may reference it. Separate upload limits creation, not later reuse. No cover-only resource type/visibility/permission field.

### D-011: Use a compact horizontal editor row

Show small 16:9 final-WebP preview, path/dimensions/bytes, upload/replace, and remove actions. Reuse popup/drag-drop upload without permanent large dropzones or library selection. Confirm removal and explain reference cleanup; narrow screens reflow the same controls.

### D-012: Historical release reprojection, superseded by D-022

The initial plan retained history and generated new Registry projections. The pre-launch data-reset premise removed that migration requirement.

### D-013: Historical absence of the cover path, superseded by D-022

The initial premise only excluded existing cover paths; D-022 required all draft images and historical releases to be cleared before launch.

### D-014: Historical upload-intent purpose, superseded by D-030

The original profile distinction required persisted upload `purpose: "asset" | "cover"` before final attach paths were known. Normalize used this server fact; attach checked path/purpose; legacy missing values migrated to asset. Purpose never entered assets/manifest. D-030 removed this field and profile distinction.

### D-015: Project only the chosen thumbnail into Registry

Do not fetch ReleaseDocument per card. Each release's thumbnail is one immutable lightweight WebP locator or null, carrying addressing/hash/length/media/dimensions/LQIP, not full inventory/source/cover IDs/SVG. Directory resolves `{ url, width, height, blurDataURL } | null` against the authenticated descriptor's contentBaseUrl. Detail pages do not consume it.

Index/publication-source/public-list/consumer-directory/publisher contracts evolve in their own lineages. ReleaseDocument evolution preserves old normalizer literals and accepts the then-new profile. Supported older wires normalize to thumbnail null. The historical cleared dataset required no image reconstruction; current reader retirement still needs lifecycle evidence.

### D-016: Keep image-load failures local to a card

Immediately show the same deterministic placeholder on thumbnail error. No automatic retry/persistence/Registry mutation/cross-card propagation. Later page loads request normally.

### D-017: Keep one card link and use Next Image

Media/title share the existing full-card detail link without duplicate focus targets. Use fill in the current responsive left-side container, centered cover fit, accurate sizes, and empty alt because visible title names the link. Remote sources match build-trusted immutable-release paths only. Local onError state belongs to media; decorative inline SVG bypasses remote loaders.

### D-018: Fix public optimization quality at 75

Use quality 75 and allowed qualities `[75]` through `/workshop-static/_next/image`, with exact remotePatterns. Variants live only in image cache, not asset/wire. Public cards do not use unoptimized to download potentially 4096-edge/8-MiB originals.

### D-019: Use ordinary lazy loading for all directory images

No preload/eager/high-priority first-card/first-row heuristic; responsive equal cards have no stable single hero/LCP candidate.

### D-020: Use real blur placeholders while loading

Use `placeholder="blur"` with trusted explicit blurDataURL, rather than blank/shimmer/title SVG during successful loading.

### D-021: Generate true LQIP during normalization

Generate an orientation-correct full-frame longest-edge roughly 10px preview from the actual image in the same normalization operation. Cloudflare Images binding and local Sharp provide/validate equivalent outputs. Freeze bounded metadata with private normalized/release assets; no separate object/path/reference/cleanup. Index copies only selected thumbnail LQIP, without downloading images again at publication/request time.

### D-022: Historical pre-launch image and release cleanup

Before enabling this feature, maintainers were required to clear all existing draft images and historical releases. Therefore no scanning/backfill/historical LQIP/bootstrap was implemented. This was an explicit operations prerequisite, never automatic application behavior or continuing authority to erase data. It superseded D-012/D-013.

### D-023: Encode all LQIP as WebP

Longest edge at most 10px, quality 70, `data:image/webp;base64,...`; Sharp effort 6, Cloudflare equivalent contract. WebP preserves transparency without a separate branch.

### D-024: Reuse upload failure cleanup if LQIP fails

LQIP is required. Main-image success with failed/invalid LQIP fails the whole normalization as `NORMALIZATION_FAILED`. Existing failNormalization atomically fails intent/revokes lease/schedules cleanup; leased cleanup removes quarantines, private GC removes unreferenced planned outputs. Do not delete during request or create LQIP retry/compensation states. Replacement has not attached, so the old asset survives.

### D-025: Bound blurDataURL to 2048 characters

Persisted/cross-process schemas cap ASCII data URLs at `2_048`. Excess fails normalization; never truncate or mark ready without blur.

### D-026: Fail publication on missing selected-thumbnail metadata

Null is legal only when there are no images. Selected assets with missing/invalid LQIP fail Registry generation/publication rather than disguising broken invariants as no-image fallback.

### D-027: Use unoptimized Next Image for private editor previews

Private same-origin preview relies on browser Auth Cookies, so bypass the server optimizer there. This local exception never applies to public cards, which retain quality 75 and the Workshop optimizer.

### D-028: Historical unchanged ordinary normalizer version, superseded by D-030

The original premise reused `sharp-static-webp-v1` for ordinary images while new metadata guaranteed LQIP and the cleared dataset excluded older missing-LQIP objects. Covers originally had a distinct token. D-030 replaced this split.

### D-029: Display explicit-cover state only in the editor

Show whether the reserved cover exists, with localized empty-state/fallback explanation. Do not present an automatically chosen ordinary image as an explicitly configured cover.

### D-030: Unify image encoding and keep cover semantics in paths

The pre-launch upload/database rebaseline unified managed images under lossless `static-lossless-webp-v3`, removed intent purpose/checks/cover normalizer, and made upload V3 current-only without V2 readers. This historical retirement relied on the pre-launch cleared-data premise; it does not authorize new post-launch reader removal.

Reserved-path mutations, submission closure, and thumbnail selection own cover semantics; encoding metadata does not. The editor does not display/select the fallback first image as a cover.

### D-031: Separate full-frame assets from presentation cropping

Orientation correction and no-upscale full-frame resizing precede lossless encoding. Sharp uses inside, Cloudflare scale-down; main/LQIP dimensions must match full-frame projection or fail normalization. No crop rectangles/focus/aspect/portrait-landscape derivatives in upload/draft/submission/release/Registry.

Each surface owns its existing centered cover-fit container: editor 16:9, author list 4:3, public/publisher compact-card responsive left media. Geometry changes cannot change bytes or other surfaces. This decision preserves current UI structure/CSS/copy/responsiveness/appearance.

### Historical note: Compact monograms replaced two-line title placeholders

An earlier top-slot SVG displayed two decorative title lines and mistakenly reused D-030's number. Current compact cards use a decorative first-character monogram; body title owns full text/accessibility/search. Historical layout has no current decision ID or UI contract.

## Considered options

### Select covers from existing draft images

Rejected: requires rename/copy/derivation/conversion plus reference/deletion/inheritance identity handling. The original encoding distinction was later removed, but separate creation remains chosen.

### Add coverAssetId

Rejected: duplicates unambiguous reserved-path identity and creates consistency/schema work.

### Redesign detail pages too

Rejected: additional hero/layout/loading decisions exceed list-cover scope.

### Publish placeholders as real images

Rejected: invents resources/objects/count/history for a pure deterministic UI presentation.

### Persist author-controlled crop parameters

Rejected: adds draft/submission/editor/public-projection state beyond current centered fit.

### Make covers unreferenceable special resources

Rejected: requires needless classifications/reference permissions; ordinary reuse is simpler.

### Keep a full upload workbench in Basic Information

Rejected: duplicates asset workspace and reduces density; compact trigger plus existing popup suffices.

### Fetch ReleaseDocument per directory card

Rejected: N+1 traffic/failure and dependencies outside the pinned Registry model.

### Put complete image inventories in Index

Rejected: one preselected locator suffices without duplicating up to hundreds of metadata items or consumer selection policy.

### Persist asset-purpose fields

Rejected: path already identifies cover; the original temporary intent-purpose alternative was itself retired by unified encoding.

### Persist thumbnail health on request failures

Rejected: transient client networking cannot alter signed immutable content facts.

### Add a second media detail link

Rejected: duplicates accessible names/destinations/focus without new navigation.

### Serve original WebP through unoptimized public Image

Rejected: public responsive cache variants reduce transfer without changing package identity.

### Preload the first directory cover

Rejected: no stable single hero/LCP across responsive lists.

### Use a generic color blurDataURL

Rejected: loading previews must represent actual images; normalization already holds source bytes.

### Create independent LQIP objects

Rejected: a bounded inline string needs no separate upload/address/reference/cleanup lifecycle.

## Consequences so far

Cover creation stays explicit while encoding/reference semantics remain ordinary. Reserved-path protection uses existing stable asset IDs, revision CAS, deletion cleanup/confirmation. Lists share projection/card UI; details stay unchanged. Registry stores only chosen thumbnail metadata, not inventories/placeholders. LQIP is mandatory and true to the source; load failures are local. Public delivery uses quality-75 optimization/lazy blur loading; private preview is the narrow unoptimized exception. Historical cleanup/rebaseline was operationally explicit and is not renewed deletion authorization.
