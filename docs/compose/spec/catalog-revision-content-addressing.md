---
feature: catalog-revision-content-addressing
status: in-progress
updated: 2026-08-11
branch: dev-cf
---

# Catalog Revision Content Addressing

## Report

## [S1] Problem

Two generated artifacts hash metadata instead of content, so any source commit churns every revision even when no content changed:

- **Wiki modal assets** (`apps/wiki/src/modules/catalog/client-data/server/projection-resource.ts`): the asset `revision` is `sha256(canonicalizeJson(envelope))` where the envelope data carries `generatedAt`. `generatedAt` is the max git commit timestamp of the catalog source files, so it changes on every source commit. Every commit therefore rewrites all modal asset pathnames (`.../<id>.<revision>.json`), the manifest `identity`, and — because the manifest is serialized as a **single 336 KB line** (`canonicalizeJson` with no formatting) — the whole `modal-assets-manifest.ts` file rewrites with an untrackable diff (observed: 986 KB diff for a semantically empty change).
- **Catalog search revision** (`packages/catalog-data/src/build/catalog-search-artifacts.ts`): `searchRevision = sha256(canonicalizeJson(descriptor))` where the descriptor data includes `generatedAt`. Timestamp-only changes rewrite `search-revisions.ts` and every version's `search/manifest.json` (observed: v49–v52 churned for a v53-only refresh).

A sweep found no other hash-with-timestamp or untrackable generated files: `script-sources.ts` embeds Lua with long lines but is generated from tracked `.lua` sources (by design), and the image-assets/profile fingerprints are content-based.

## [S2] Design

- **Modal assets become content-addressed**: remove `generatedAt` from the modal character/links asset data schemas and from the manifest asset `identity` (no consumer reads it — verified). Bump `MODAL_CHARACTER_ASSET_SCHEMA_VERSION` / `MODAL_LINKS_ASSET_SCHEMA_VERSION` / `MODAL_ASSETS_MANIFEST_SCHEMA_VERSION` to 2, keeping the v1 envelopes decodable with `generatedAt` stripped by `migrate`. The revision and pathname then change only when asset content changes, and the immutable-cache contract (revision == body hash) is preserved.
- **Search revision descriptor excludes `generatedAt`**: `searchRevision` hashes `{sourceVersion, format, scopes}` only. The served `manifest.json` keeps its `generatedAt` field (the client consistency checks in `search-resource.ts` / `provider.ts` are unchanged); only the revision becomes content-addressed.
- **Manifest serialization is diff-friendly**: `materializeModalAssetsManifest` emits the canonical JSON pretty-printed (stable sorted key order preserved, two-space indent), so future regenerations produce trackable diffs.
- Regression coverage: unit tests proving (a) `createWikiCatalogProjectionResource` yields the same revision for data differing only in `generatedAt`, and (b) the search revision is stable when the descriptor differs only in `generatedAt`; a determinism check that a rebuild at the same committed source state produces no generated-diff.

## [S3] Out of Scope

- Removing `generatedAt` from the catalog version indexes (`index.json`, sitemap `lastModified`, lore catalog display) — those are real consumers.
- Removing `generatedAt` from the served search `manifest.json` or changing the client search identity contract.
- Reformatting `script-sources.ts` (generated from tracked `.lua` sources; the scripts are the reviewable artifact).
- Changing the wiki-side sync wiring (the wiki pulling from catalog data is the intended dependency direction).

## Tasks

- [ ] T1: Add failing unit tests — acceptance: modal asset revision and search revision both change when content changes and stay stable for `generatedAt`-only differences; the new tests fail on the current implementation (covers: S2)
- [ ] T2: Make modal assets content-addressed — acceptance: T1 modal test passes; contract schemas bumped with legacy v1 decode; manifest serializer emits pretty-printed canonical JSON; wiki suites pass (covers: S2; depends: T1)
- [ ] T3: Exclude `generatedAt` from the search revision descriptor — acceptance: T1 search test passes; served manifest keeps `generatedAt`; catalog-data suites pass (covers: S2; depends: T1)
- [ ] T4: Regenerate artifacts and verify determinism — acceptance: rebuilt generated files are committed; a second build at the same commit produces a zero-diff working tree; Wiki + catalog-data test suites and typechecks pass (covers: S2; depends: T2, T3)
