# Workshop Package Covers

Target ownership follows the [capability-package specification](./capability-package-boundaries.md): Editor owns cover authoring forms/commands/repositories, Assets owns the complete upload/normalization/quota/cleanup capability, and Registry owns public card presentation and thumbnail publication. Domain owns image/content contracts and Rules owns their shared judgments. Cross-capability attachment uses one Database transaction. App pages/routes bind package operations; this allocation does not claim completed source moves.

An optional cover is an ordinary release image at reserved `assets/cover.webp`. No coverAssetId, purpose, boolean, or parallel reference is stored. If absent, choose the asset with lowest binary assetId; with no images, PackageCard generates a decorative title SVG using stable packageId colors. Placeholder is presentation only and never becomes an asset/artifact/Registry fact.

## Authoring and identity

Basic information alone creates/replaces/removes cover through the generic image upload capability. It does not choose/copy existing assets, expose a library in cover mode, or add cropping/editing. First upload allocates ordinary assetId; replacement keeps it/path and changes blob identity. Ordinary image mutations cannot create/rename onto reserved path or rename cover away. Cover remains referenceable as ordinary Worldbook/Character/README/CSS image; removal confirms and atomically clears current references under Draft revision CAS.

A compact preview row uses a 16:9 cover container, fixed path, canonical dimensions/bytes and upload/remove. Private authenticated preview keeps its same-origin authorized URL; public views keep canonical public asset URLs through the configured image adapter. Missing explicit cover explains fallback without presenting fallback as selected cover. Narrow layout wraps the same operation/content.

## Normalization

All assets use `static-lossless-webp-v3`: JPEG/PNG/static WebP inputs, 10 MiB source, 40 million pixels, 8,192 maximum side, 8 MiB canonical output. Auto-orient EXIF, strip metadata, preserve complete image and aspect ratio, scale longest side to at most 4,096 without upscaling. Sharp inside and Cloudflare scale-down are equivalent; integer rounding may differ by at most one pixel only when scaling. No crop/pad/squeeze/focal rectangle is stored. Invalid provider dimensions fail NORMALIZATION_FAILED before ready/attach.

Same normalization produces real WebP LQIP, at most 10 px longest side, quality 70 (Sharp effort 6), as bounded `data:image/webp;base64,...` metadata of at most 2,048 characters. It is mandatory: main-image success with LQIP failure still fails entire upload, revokes lease, releases source/headroom and sends planned unreferenced canonical object to existing GC. Draft replacement remains intact until successful attach. LQIP has no separate Blob/hash/path/refcount/quota lifecycle.

## Public projection

Directory and publisher PackageCard lists show covers; package and release detail views render `PackageHeroCover`. Their pages and the share landing pass the cover the server read beside the projection, so the image is in the first HTML; the not-found recovery page reads it from the browser's pinned Index. The hero follows the latest available release and takes its cover from the browser's pinned Index once ready. A standalone Workshop entry embed names and illustrates its exact release, so publishing a different version leaves its cached body valid. An in-page historical preview keeps the surrounding hero's cover. Preserve both presentations when moving Registry UI. One existing card link owns the thumbnail/title accessible name; decorative media uses empty alt. The configured Cloudflare client image adapter preserves canonical public URLs and immutable release paths and settles cached/new images after decoding. It has no optimizer endpoint; the former Vercel `/workshop-static/_next/image` and quality-75 optimizer contract are retired. Layout sizing, verified-asset blur and local title-placeholder failure behavior remain; loading failure does not mutate persistence or Registry state.

Registry generation selects one thumbnail with path/hash/bytes/MIME/dimensions/LQIP or null only when there truly are no assets. Public DTO resolves URL from authenticated descriptor contentBaseUrl. Lists/Worker never fetch RD per card. Selected asset without valid LQIP fails publication instead of silently becoming null.

The [Domain wire lineages](../../packages/domain/README.md#wire-lineages) record the active and historical Registry Index and ReleaseDocument readers. [Schema evolution](./schema-evolution.md) defines immutable replay. Future changes preserve shipped bytes and append migrations. A cover alone requires no runtime scanner or backfill.
