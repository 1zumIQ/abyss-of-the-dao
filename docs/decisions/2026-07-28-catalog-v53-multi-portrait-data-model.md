# ADR: Model Catalog v53 portraits as ordered collections

> Status: Superseded by [the upstream image index ADR](./2026-08-20-catalog-upstream-image-index.md).
>
> Date: 2026-07-28.
>
> Specification: [Catalog multi-portrait specification](../architecture/catalog-v53-multi-portrait-spec.md).
>
> Source-ownership amendment, 2026-10-25: the original Catalog Data paths below
> describe this historical migration. Current source inputs and the shared image
> normalizer belong to Data (`packages/data/data/catalog/image-assets.json` and
> `@daoyuan/data/image-normalizer`); Wiki owns its page/Modal projections and
> delivery. See [current package ownership](../architecture/capability-package-boundaries.md).
> This amendment does not repeat the historical rebuild or authorize remote cleanup.

## Context

The original Catalog used `CharacterRecord.image` for the default portrait and `portraitVariants.female` for a female variant. Manifest usage identified one image by version, character name, and male/female type. v53 moved discovery from character-card JavaScript to third-party `portraits.json`, allowed ordered pipe-delimited URLs for each character/type, and introduced `specialPortraits`. Keeping only the first URL would lose required data and leave additional images outside R2 management.

## Decision drivers

Preserve every source image and stable order, share parsing/type semantics between builds and synchronization, retain v49–v52/Wiki first-image behavior, strictly decode third-party JSON, and support future multi-image UI without reparsing source files. Synchronization must be incremental and immutable and retain existing objects/references. Share the pure normalizer without cross-app imports; do not invent arbitrary image-tag plugins.

## Options

### A. Retain only the first image of each type

Rejected: smallest schema change, but incomplete support and unmanaged discarded images.

### B. Normalize ordered collections with first-image compatibility projections

Accepted: store types and positions for every image, evolve Dataset/Manifest explicitly, and preserve existing Wiki fields as projections.

### C. Persist raw source records and pipe-delimited strings

Rejected: leaks third-party formatting and duplicates parsing, validation, and fallback in consumers.

## Decision

A shared source adapter outputs ordered URL lists for the fixed types `default | female | special`. Every type is an array, including currently singular female/special portraits. Current Dataset artifacts persist collections and deterministic first-image compatibility fields; writers/decoders reject disagreement. Stop writing `imageThumb*`; Wiki uses its existing primary-image fallback and does not consume the new collections in this slice.

Each item has the minimal shape:

```ts
interface PortraitAsset {
  url: string;
  width: number;
  height: number;
  blurDataURL: string;
  og: { url: string; width: number; height: number };
}
```

The normalizer generates real WebP LQIP bytes. Manifest stores the resulting blur metadata; Dataset projects it as inline `data:image/webp;base64,...`. Primary/OG URLs are final CDN URLs under `characters/images/v1/`; third-party URLs remain Manifest source identities, not public runtime dependencies.

Versioned `portraits.json` must contain all three records: `charPortraits`, `charPortraitsFemale`, and `specialPortraits`. Missing records fail closed; a character absent from a record has `[]` for that type.

The original migration evolved the single `packages/catalog-data/data/catalog/image-assets.json` in place (now `packages/data/data/catalog/image-assets.json`). Each unique source owns variants and associates usages `{ version, name, portraitType, index }`; all four fields form identity, with a zero-based position. Legacy discovery maps directly into current types; the current Manifest does not accept historical male/female usage. Keep the `variants` container, emitting only `variants.image` (primary locator, metadata, blur) and `variants.og`. Historical portrait/thumb variants are not current schema or reusable v1 objects.

Image overrides move to `$sourceImages.<version>.<default|female|special>.<character-name>`. Values are nonempty HTTP(S) URL arrays or explicit `null` deletion; rewrite former scalar overrides as one-element arrays. Reject scalar, pipe-delimited, data-URL, and duplicate inputs. Character-property overlays no longer accept `images` or `portraitVariants`. A nonempty array replaces the entire ordered source list; `null` removes it. No append/merge/partial-delete language is introduced.

### Delimiters

Accept only ASCII U+007C and fullwidth U+FF5C, giving both the same ordered-list meaning. Do not infer comma, semicolon, or whitespace delimiters.

### URL scheme

Accept absolute `http:` and `https:` URLs only; reject data URLs and protocol-relative URLs. Browser-local card inputs do not expand the Catalog boundary. Split with `/[|\uFF5C]/u`; use the directly declared [validator.js `isURL`](https://github.com/validatorjs/validator.js#validators) with required protocol/host and valid HTTP(S), preserving the trimmed string as source identity rather than normalizing it.

The list is atomic: empty segments, invalid URLs, or duplicates within one character/type reject the entire file. Shared URLs across characters/types are valid and merge usages.

### Image discovery policy

`extraction-settings.json` owns discovery. The default reads the version-controlled `portraits.json`; v49–v52 explicitly select `legacy` for embedded card `source.json`; v53 and later use the default unless overridden. Remove `capabilities.portraitVariants`; types belong to the unified model and actual data determines empty collections. Do not duplicate source filenames in the version registry or detect format through legacy failure.

### Image normalization and R2 rebuilding

The original extraction placed the app-neutral Node/server core at `@daoyuan/catalog-data/image-normalizer`; its current server-only entry is `@daoyuan/data/image-normalizer`. Workshop retains upload/publication business; Data owns image discovery, generated manifests and normalization/synchronization tooling, Sharing owns the share OG renderer, and Wiki owns page/Modal projections and configured image delivery. No package imports App source.

Generate one `lossless: true, effort: 6` primary WebP with automatic orientation, metadata removal, maximum edge `4096px`, `fit: inside`, and no upscaling; store genuine blur metadata instead of portrait/thumb variants. The original unchanged OG-input decision is superseded by [canonical OG derivation](./2026-07-30-catalog-managed-cdn-image-reuse.md): derive OG only from the canonical lossless primary. R2 carries binaries and required content/cache headers, never blur metadata.

All versions incrementally write primary/OG to bucket `daoyuan`, prefix `characters/images/v1/`. At this migration, regenerate historical outputs from sources rather than reusing old objects. Never delete/overwrite old `characters/images/` objects during sync or switch Manifest/Production references before complete success.

Keys are `characters/images/v1/{character-name}.image.{first10OutputHash}.webp` and corresponding `.og.{first10OutputHash}.jpg`. Retain full output hashes in Manifest. A ten-character-prefix collision with a different full hash fails the batch; do not overwrite or extend URLs dynamically. For objects left by interrupted batches, download and compare full SHA-256: reuse equal bytes, fail on unequal bytes. Atomically write Manifest only after complete success.

Ordinary incremental sync skips downloading/converting/uploading when URL, profile fingerprint, and outputs match. Explicit `--verify-content` downloads source and compares `sourceHash`; unchanged bytes still skip conversion/upload. Add no ETag/Last-Modified/cache layer.

Rebuild the new Manifest from every registered version's sources and rebuild Dataset via `build:data`; do not use old Manifest format as migration input, add a historical decoder, legacy inventory, or dual writes. Old R2 objects remain by default. `sync:image:clean` uses current Manifest as retention set and defaults to a dry run of direct children under `characters/images/v1/`; `--apply` deletes the difference and relists to verify. Custom `--directory` remains nonrecursive. Apply only after the Catalog artifacts for that Manifest are deployed.

`build:data` requires exact source usages, complete primary/OG metadata and blur, and the current profile. Missing, inconsistent, or mismatched data fails closed without third-party URL fallback.

## Consequences

Dataset and Manifest move to their current schemas by rebuilding all versions, with one Manifest and no historical-format layer under this recorded migration. Ordered usages prevent multi-image collisions. Existing 224 portrait/thumb/OG groups remain until separately authorized nonrecursive cleanup. Wiki retains first-image behavior; future multi-image UI can use normalized artifacts. The shared normalizer remains an explicit server-only export rather than another workspace.
