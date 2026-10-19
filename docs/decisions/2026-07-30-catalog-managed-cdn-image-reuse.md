# ADR: Reuse managed Catalog CDN images and derive canonical OG assets

> Status: Accepted; code and full migration implemented.
>
> Date: 2026-07-30.
>
> Specification: [multi-portrait data](../architecture/catalog-v53-multi-portrait-spec.md).
>
> Partially supersedes the unchanged OG-input decision in [multi-portrait modeling](./2026-07-28-catalog-v53-multi-portrait-data-model.md).

## Context

Sources from portraits, legacy discovery, and `$sourceImages` overrides can reference `https://cdn.daoyuan.mayuworld.com/**`. The old provider could resolve downloads but not identify already managed assets, so sync normalized/uploaded them again and its Manifest fast path did not prove public objects existed. OG derived directly from original encodings could differ even for identical canonical WebP primaries. At decision time, 422 sources referenced 417 unique primaries, with four primaries having multiple OGs.

## Decision drivers

Verify public readability before reuse; reuse complete assets without needless conversion/upload; retain required dimensions/LQIP/OG; derive one deterministic OG per canonical primary. Keep ordinary builds offline, immutable writes safe, and provider/Manifest/R2 responsibilities separate. Migration must not implicitly delete old objects.

## Options

### A. Skip every managed CDN URL after successful HEAD

Rejected: a new arbitrary URL still needs dimensions/LQIP/OG and cannot justify weakening PortraitAsset fields.

### B. Reuse historical primaries but derive OG from every original source

Rejected: leaves the multiple-OG root cause.

### C. Identify managed assets and derive OG from the canonical primary

Accepted: provider classifies, synchronizer verifies/reverse-looks-up/converts/deduplicates/uploads.

## Decision

### 1. Provider responsibilities

The Daoyuan CDN provider recognizes exact HTTPS origin `https://cdn.daoyuan.mayuworld.com`, marks managed sources, and uses injected read ports for safe presence/content checks. Reject credentials, nondefault ports, subdomains, HTTP, and redirects to other origins. Apply to every resolved source independently of its input file. Provider does not read Manifest, choose OG, upload, call Wrangler, or use R2 APIs; `sync:images:r2` owns those decisions.

### 2. Managed CDN reuse

For each distinct managed source, verify its input and all distinct primary/OG URLs the Manifest will retain. Default HEAD proves public success. `--verify-content` GET compares full sourceHash, primary outputHash, and OG outputHash. Only 404 means missing; timeout/5xx/cross-origin redirect/other errors fail the source. A first source lacking complete metadata may GET once to compute full hash/dimensions/LQIP.

If the source exactly equals a current-profile canonical primary and the full asset set is readable, reuse metadata/LQIP/unique OG without conversion/upload. Distinct source entries may share immutable variants while retaining identity/usages. Missing input fails. Existing input with missing derived OG takes normal conversion, reuses the identical addressed primary, recreates/uploads OG as needed, and updates Manifest. Arbitrary CDN inputs without a canonical reverse match also normalize/deduplicate normally.

External sources keep the existing fast path; managed sources must pass public checks before skipping conversion. `--force` bypasses Manifest set reuse and redownloads/converts, but still reuses full-hash-equal immutable target objects.

### 3. Unique OG derivation

The fixed chain is source→canonical lossless primary WebP→WebP LQIP and 512px OG JPEG. OG consumes primary bytes only. Equal canonical bytes plus equal OG profile must yield equal OG bytes; one primary URL under one profile may have only one OG URL. Decoder/orchestration fails closed on disagreement rather than selecting by source order.

The profile fingerprint explicitly includes canonical-primary OG input, preventing silent reuse by incremental sync or `build:data`. JSON shape/field meaning is unchanged, so this alone does not add an Envelope version.

### 4. Full migration

Use explicit `pnpm sync:images:r2 --all` for every registered version. Partial migration with an old profile fails closed. Write Manifest only after every source/object/validation succeeds. Equal full-hash targets are reused, missing ones uploaded, and existing unequal immutable keys fail the entire batch without overwrite.

Old OGs remain. Only after new Manifest/artifacts/build/public reads are verified and new references deployed may cleanup produce a dry-run difference; actual deletion needs separate explicit authorization.

### 5. Manifest and public contracts

`image-assets.json` remains the sole inventory; no provider sidecar/second CDN inventory/redundant provider field. Classification derives from URL/configuration. Manifest entries, PortraitAsset, and URL/API shapes remain. Ordinary builds read only committed current-profile Manifest and issue no network requests.

## Consequences

Published CDN references safely reuse complete assets; arbitrary new inputs still produce all metadata. OG is deterministic from canonical primary. Migration is an explicit remote-read/R2-write operation outside build/CI/deploy. Default managed reuse adds HEAD requests; byte verification is explicit. Old-object cleanup remains separately previewable/authorized.

## Implementation status

A no-write rehearsal read/converted 422 sources and predicted 399 uploads without changing R2/Manifest. Separately authorized full sync uploaded 399 addressed objects and produced 422 Manifest entries with profile `7a3c495c3b6be826ddfa700554cf68000ed97753a9e445b7da775c387475bc66`. Those entries referenced 417 primaries/417 OGs with zero multiple-OG primaries. Rebuilt v49–v53 artifacts covered 769 characters; changes were OG URLs only. Repository check/build passed. The authorization did not include old-OG cleanup or deployment.
