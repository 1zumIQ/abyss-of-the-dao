---
feature: portrait-thumbnail-prefetch-dedup
status: delivered
updated: 2026-08-09
branch: compose/portrait-thumbnail-prefetch-dedup
commits: 07d415366..88bec7d16
---

# Portrait Thumbnail Prefetch Deduplication

## Report

**What was built** — The character portrait thumbnail prefetcher now treats an existing decoded handoff as completed work. When the active portrait has already loaded through `ProgressiveImage`, switching away no longer schedules a redundant background `Image` request for that same deterministic thumbnail URL. Existing pending-request coalescing, successful-prefetch tracking, retries, dimensions, quality, and UI behavior remain unchanged.

The HAR diagnosis is intentionally separated from the code fix: every captured image request carried browser-side `Cache-Control: no-cache` and `Pragma: no-cache`, while responses were already `public, max-age=31536000, immutable`. DevTools “Disable cache” therefore explains repeated transfers when a new `<img>` mounts; the application does not add a second blob/bitmap cache to override that diagnostic mode.

**Verification** — The new regression test failed before the implementation with one unexpected `Image` instance, then passed after the registry-aware skip. Focused Vitest passed 3 files / 15 tests; `pnpm --filter @daoyuan/wiki typecheck` and `pnpm --filter @daoyuan/wiki lint` passed. The commit hook's full affected gate passed 41/41 tasks, including Wiki 1,509 passed / 34 skipped tests and module-boundary validation across 3,293 production sources. Independent review found the runtime acceptance criteria, correctness, and codebase consistency passing with no code findings.

**Journey log**

- The HAR showed full payload transfers rather than memory/disk-cache hits, but every request explicitly disabled browser caching; response headers were already immutable for one year.
- The real application defect was narrower: the prefetcher's private sets did not recognize thumbnails decoded by `ProgressiveImage` and recorded in the shared handoff registry.
- Reusing the existing registry removed the redundant background prefetch without retaining DOM nodes or introducing blob, canvas, service-worker, or bitmap lifecycles.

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

- [x] T1: Add a focused failing prefetch regression test for a portrait already present in the decoded handoff registry — acceptance: calling the prefetcher creates no `Image` instance for that source (covers: S2)
- [x] T2: Make the prefetcher consult the shared decoded handoff registry before scheduling work — acceptance: T1 and the existing deterministic URL, settle, and in-flight tests pass without changing request contracts (covers: S2; depends: T1)
- [x] T3: Run focused Wiki tests, typecheck, and lint — acceptance: each command is recorded as PASS, FAIL, or PRE-EXISTING with observed output (covers: S2; depends: T2)
