---
feature: portrait-thumbnail-prefetch-dedup
status: in-progress
updated: 2026-08-09
branch: compose/portrait-thumbnail-prefetch-dedup
commits: 8cd2a3375..HEAD
---

# Portrait Thumbnail Prefetch Deduplication

## Report

## [S1] Problem

The supplied HAR contains repeated transfers of the same deterministic `/_next/image?...&w=640&q=75` portrait thumbnails while switching the preview. Every captured image request carries `Cache-Control: no-cache` and `Pragma: no-cache`, so Chrome DevTools had browser caching disabled; this intentionally bypasses the otherwise valid `public, max-age=31536000, immutable` responses and makes a remounted `<img>` transfer again.

There is also one application-level duplicate independent of that diagnostic setting. `ProgressiveImage` records a successfully decoded thumbnail in the shared handoff registry, but `prefetchCharacterPortraitThumbnails` only consults its own pending/prefetched collections. The initially active portrait is excluded from background prefetch, so after the user switches away, the effect can prefetch that already-decoded thumbnail again.

## [S2] Design

- Treat a decoded handoff registry entry as completed thumbnail work in the character portrait prefetcher. Before creating `window.Image`, skip a portrait when `decodedImageHandoffFor(sourceUrl)` returns a non-empty resource URL.
- Keep the existing deterministic optimized URL, pending-request coalescing, successful-prefetch tracking, error retry, progressive image rendering, and session-level registry contracts unchanged.
- Do not add blob URLs, canvas copies, service workers, or a second cache. A browser session with DevTools “Disable cache” enabled is expected to transfer a URL again when a new image element mounts; normal reuse remains the responsibility of the browser cache governed by the immutable response.
- Cover the regression at the prefetch boundary: a portrait already present in the decoded handoff registry must not create a new `Image` request, while the existing unrecorded/in-flight behavior remains covered.

## [S3] Out of Scope

- Changing CDN or Next.js image cache headers; the HAR already shows a one-year immutable response.
- Keeping every preview image DOM node permanently mounted or retaining decoded bitmap/blob data in application memory.
- Changing portrait switching, modal preview layout, original-image loading, image dimensions, quality, URLs, or public contracts.

## Tasks

- [ ] T1: Add a focused failing prefetch regression test for a portrait already present in the decoded handoff registry — acceptance: calling the prefetcher creates no `Image` instance for that source (covers: S2)
- [ ] T2: Make the prefetcher consult the shared decoded handoff registry before scheduling work — acceptance: T1 and the existing deterministic URL, settle, and in-flight tests pass without changing request contracts (covers: S2; depends: T1)
- [ ] T3: Run focused Wiki tests, typecheck, and lint — acceptance: each command is recorded as PASS, FAIL, or PRE-EXISTING with observed output (covers: S2; depends: T2)
