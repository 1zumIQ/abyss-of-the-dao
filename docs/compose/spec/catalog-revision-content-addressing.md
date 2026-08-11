---
feature: catalog-revision-content-addressing
status: delivered
updated: 2026-08-11
branch: dev-cf
commits: d608cca5f..3a515214b
---

# Catalog Revision Content Addressing

## Report

**What was built** — Catalog revisions are now content-addressed instead of timestamp-coupled. Modal character/links assets dropped `generatedAt` from their data and from the manifest identity (schema v2 with v1 legacy decode that strips the field), so asset pathnames, revisions and the wiki's modal-assets manifest change only when content changes. The search revision descriptor hashes `{sourceVersion, format, scopes}` only, and the legacy documents payload no longer embeds `generatedAt` (documents schema v2, v1 decodable); the served search manifest keeps `generatedAt` for the unchanged client identity checks, which now rely on the content-addressed revision. The modal-assets manifest is emitted as pretty-printed canonical JSON, so regenerations produce trackable diffs instead of one untrackable 336 KB line. The modal character asset schema is strict (matching the links asset), so neither codec can silently carry the churn-inducing field.

**Verification** — PASS: new unit tests — modal asset revision changes with content, is stable for identical rebuilds, and rejects generatedAt-bearing data; search revision stable across generatedAt-only differences (each failed pre-fix). PASS: catalog-data 293 tests / 1 skipped, catalog 163, wiki full suite 1532 / 34 skipped. PASS: typecheck (wiki/catalog/catalog-data, 0 errors) and eslint (0 warnings) on changed files. PASS: determinism — a rebuild at the same commit produced byte-identical generated diffs (md5), and re-running the wiki modal-assets sync added no new diff. PASS: independent review recomputed 774/774 manifest references (identity shape, pathname digest binding, body hash == revision) and re-derived the generatedAt-free search descriptor for all five versions. PASS: husky commit gates (module boundaries, affected checks).

**Journey log** —
1. The first determinism run still churned: the search revision had a second generatedAt path through the legacy documents payload hash, not just the descriptor — the fix had to remove the field from the payload itself, not only from the hashed projection.
2. A hand-built fake encoder in the first projection-resource test masked the real codec behavior; the test now uses the actual codecs, which is what proved the strict-schema rejection.
3. The wiki's modal-assets sync requires `DAOYUAN_WIKI_PLATFORM_PROVIDER=cloudflare`; without it the tool fails on the platform-provider guard (pre-existing behavior, not part of this change).

## [S1] Problem

Two generated artifacts hash metadata instead of content, so any source commit churns every revision even when no content changed:

- **Wiki modal assets** (`apps/wiki/src/modules/catalog/client-data/server/projection-resource.ts`): the asset `revision` is `sha256(canonicalizeJson(envelope))` where the envelope data carries `generatedAt`. `generatedAt` is the max git commit timestamp of the catalog source files, so it changes on every source commit. Every commit therefore rewrites all modal asset pathnames (`.../<id>.<revision>.json`), the manifest `identity`, and — because the manifest is serialized as a **single 336 KB line** (`canonicalizeJson` with no formatting) — the whole `modal-assets-manifest.ts` file rewrites with an untrackable diff (observed: 986 KB diff for a semantically empty change).
- **Catalog search revision** (`packages/catalog-data/src/build/catalog-search-artifacts.ts`): `searchRevision = sha256(canonicalizeJson(descriptor))` where the descriptor data includes `generatedAt`. Timestamp-only changes rewrite `search-revisions.ts` and every version's `search/manifest.json` (observed: v49–v52 churned for a v53-only refresh).

A sweep found no other hash-with-timestamp or untrackable generated files: `script-sources.ts` embeds Lua with long lines but is generated from tracked `.lua` sources (by design), and the image-assets/profile fingerprints are content-based.

## [S2] Design

- **Modal assets become content-addressed**: remove `generatedAt` from the modal character/links asset data schemas and from the manifest asset `identity` (no consumer reads it — verified). Bump `MODAL_CHARACTER_ASSET_SCHEMA_VERSION` / `MODAL_LINKS_ASSET_SCHEMA_VERSION` / `MODAL_ASSETS_MANIFEST_SCHEMA_VERSION` to 2, keeping the v1 envelopes decodable with `generatedAt` stripped by `migrate`. The character asset schema is strict (like the links asset) so neither codec can silently carry the field. The revision and pathname then change only when asset content changes, and the immutable-cache contract (revision == body hash) is preserved.
- **Search revision descriptor excludes `generatedAt`**: `searchRevision` hashes `{sourceVersion, format, scopes}` only, and the legacy documents payload drops `generatedAt` (documents schema v2, v1 decodable) because its content hash feeds the scope descriptor. The served `manifest.json` keeps its `generatedAt` field (the client consistency checks are unchanged); the artifact `generatedAt` comparisons removed from client/server validation were redundant with the content-hash check.
- **Manifest serialization is diff-friendly**: `materializeModalAssetsManifest` emits the canonical JSON pretty-printed (stable sorted key order preserved, two-space indent), so future regenerations produce trackable diffs.
- Regression coverage: unit tests proving (a) the modal asset revision changes with content and stays stable for identical rebuilds while generatedAt-bearing data is rejected, and (b) the search revision is stable when the descriptor differs only in `generatedAt`; a determinism check that a rebuild at the same committed source state produces no generated-diff.

## [S3] Out of Scope

- Removing `generatedAt` from the catalog version indexes (`index.json`, sitemap `lastModified`, lore catalog display) — those are real consumers.
- Removing `generatedAt` from the served search `manifest.json` or changing the client search identity contract.
- Reformatting `script-sources.ts` (generated from tracked `.lua` sources; the scripts are the reviewable artifact).
- Changing the wiki-side sync wiring (the wiki pulling from catalog data is the intended dependency direction).

## Tasks

- [x] T1: Add failing unit tests — acceptance: modal asset revision and search revision both change when content changes and stay stable for `generatedAt`-only differences; the new tests fail on the current implementation (covers: S2)
- [x] T2: Make modal assets content-addressed — acceptance: T1 modal test passes; contract schemas bumped with legacy v1 decode; manifest serializer emits pretty-printed canonical JSON; wiki suites pass (covers: S2; depends: T1)
- [x] T3: Exclude `generatedAt` from the search revision descriptor — acceptance: T1 search test passes; served manifest keeps `generatedAt`; catalog-data suites pass (covers: S2; depends: T1)
- [x] T4: Regenerate artifacts and verify determinism — acceptance: rebuilt generated files are committed; a second build at the same commit produces a zero-diff working tree; Wiki + catalog-data test suites and typechecks pass (covers: S2; depends: T2, T3)
