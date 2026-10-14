# Workshop Package Covers

An optional cover is an ordinary release image at reserved `assets/cover.webp`. No coverAssetId, purpose, boolean, or parallel reference is stored. If absent, choose the asset with lowest binary assetId; with no images, PackageCard generates a decorative title SVG using stable packageId colors. Placeholder is presentation only and never becomes an asset/artifact/Registry fact.

## Authoring and identity

Basic information alone creates/replaces/removes cover through the generic image upload capability. It does not choose/copy existing assets, expose a library in cover mode, or add cropping/editing. First upload allocates ordinary assetId; replacement keeps it/path and changes blob identity. Ordinary image mutations cannot create/rename onto reserved path or rename cover away. Cover remains referenceable as ordinary Worldbook/Character/README/CSS image; removal confirms and atomically clears current references under Draft revision CAS.

A compact preview row uses a 16:9 cover container, fixed path, canonical dimensions/bytes and upload/remove. Private authenticated preview is unoptimized; this does not change public provider optimization. Missing explicit cover explains fallback without presenting fallback as selected cover. Narrow layout wraps the same operation/content.

## Normalization

All assets use `static-lossless-webp-v3`: JPEG/PNG/static WebP inputs, 10 MiB source, 40 million pixels, 8,192 maximum side, 8 MiB canonical output. Auto-orient EXIF, strip metadata, preserve complete image and aspect ratio, scale longest side to at most 4,096 without upscaling. Sharp inside and Cloudflare scale-down are equivalent; integer rounding may differ by at most one pixel only when scaling. No crop/pad/squeeze/focal rectangle is stored. Invalid provider dimensions fail NORMALIZATION_FAILED before ready/attach.

Same normalization produces real WebP LQIP, at most 10 px longest side, quality 70 (Sharp effort 6), as bounded `data:image/webp;base64,...` metadata of at most 2,048 characters. It is mandatory: main-image success with LQIP failure still fails entire upload, revokes lease, releases source/headroom and sends planned unreferenced canonical object to existing GC. Draft replacement remains intact until successful attach. LQIP has no separate Blob/hash/path/refcount/quota lifecycle.

## Public projection

Directory and publisher PackageCard lists show cover; package/release detail adds no hero. One existing card link owns thumbnail/title accessible name; decorative media uses empty alt. Provider-neutral image adapter respects exact build-authenticated public origin and immutable release paths. Vercel optimizer is `/workshop-static/_next/image`, quality 75 only, sizes matches layout, default lazy loading without first-row priority. Blur comes from selected verified asset. Failure becomes local title placeholder without retry/persistence/Registry mutation.

Registry generation selects one thumbnail with path/hash/bytes/MIME/dimensions/LQIP or null only when there truly are no assets. Public DTO resolves URL from authenticated descriptor contentBaseUrl. Lists/Worker never fetch RD per card. Selected asset without valid LQIP fails publication instead of silently becoming null.

[Schema evolution](./schema-evolution.md) owns current Index v4/history v1–v3, RD v2/history v1, and immutable replay rules. Prelaunch empty-image rollout was historical context, not authority to clear shipped data. Future changes preserve actual shipped bytes and append migrations; no runtime scanner/backfill is added merely for a cover.
