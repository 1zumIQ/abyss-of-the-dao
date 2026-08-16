---
feature: portrait-thumbnail-prefetch-dedup
status: delivered
updated: 2026-08-17
branch: preview-cf
commits: b8bdf7261ca9636784506fd31533e16d50233a74..9400ed5ff
---

# Portrait Thumbnail Prefetch Deduplication

## Report

**What was built** — Modal Preview rendering and background preparation now use
one modal-owned resolver for the existing Preview dimensions and deterministic
image-provider URL. Opening a character modal prepares every unique portrait in
the existing serial, low-priority, cancellable queue, including the current
first portrait; no active portrait is excluded.

Decoded handoff, pending, and completed work suppress a request only for the
exact Preview resource. Browser-relative and absolute forms are compared after
URL resolution against the current page, so an absolute `currentSrc` correctly
matches the resolver's root-relative URL. Another optimized size of the same
Gallery or Changelog original remains a different resource and cannot suppress
Preview preparation. No portrait-switch CSS, animation, DOM structure, Modal
layout, Preview dimensions, or image quality was changed.

**Verification** — The absolute-URL regression first failed 1/4 as expected,
then the three focused modal files passed 93/93 tests. Wiki typecheck and lint
passed; the full Wiki suite passed 231 files with 5 configured skips and 1,561
tests with 34 configured skips. The final pre-commit gate passed all 42 affected
tasks, followed by module-boundary validation across 3,390 production sources;
`git diff --check` passed. Its first attempt encountered two unrelated
`StandaloneCharacterPage` preference-test timeouts; that file passed 6/6 in
isolation and the unchanged retry passed the complete gate.

In a fresh `/v53` 嫣雨烟 modal run, CDP recorded matching
`Network.responseReceived` and `Network.loadingFinished` events for all four
unique exact `w=640&q=75` Preview resources, status 200, before any portrait
index click. Clicking the second index only to mount Preview then produced three
images whose absolute `currentSrc` values matched the already-completed first,
second, and third requests; all reported `complete=true` and
`naturalWidth=640`. A fresh independent review of the recorded commit range
closed both earlier critical findings and approved the result with no Critical,
Important, or Suggestion findings.

**Journey log**

- The failure was a resource-identity bug: a decoded original or another
  optimized size does not mean the exact Preview resource is ready.
- Removing the active-portrait exclusion ensures the first image follows the
  same preparation contract as the second, third, and other unique portraits.
- Sharing one resolver prevents Preview rendering and prefetch URL calculation
  from drifting without adding a second cache or image lifecycle.
- Browser `currentSrc` is absolute while the provider URL is root-relative;
  comparing their resolved browser URLs closes that real-world identity gap.
- Post-click `complete` was insufficient evidence, so final acceptance records
  completed CDP network events before interaction and matches mounted URLs back
  to them.

## [S1] Problem

Gallery and Changelog can open a character modal with an already decoded responsive portrait resource, while the modal's temporary portrait Preview uses a separate deterministic optimized resource. The existing prefetcher treats any decoded resource for the same original portrait as completed work and also excludes the active first portrait. As a result, the second and third Preview resources are prepared while the first can remain on its blur placeholder until the Preview mounts and requests its exact resource.

## [S2] Design

- Use one modal-owned resolver for the Preview image dimensions and deterministic resource URL. `ModalPortraitPreview` and its background prefetcher must consume that same result so rendering and preparation cannot drift.
- Prepare every unique portrait in the modal set, including the current first portrait. Keep the existing serial, low-priority, cancellable prefetch lifecycle.
- Treat work as complete only when the exact Preview resource URL is already decoded, already prefetched, or currently pending. A Gallery or Changelog handoff for another optimized size must not suppress the Preview request.
- Keep the existing browser cache and decoded handoff registry. Do not add a second cache, resource-size model, new persisted contract, or retained Preview DOM lifecycle.
- Cover the regression at the prefetch boundary: a different decoded resource for the same original must still schedule the canonical Preview resource; an exact decoded Preview resource must not schedule it again; all unique portraits must be prepared.

## [S3] Out of Scope

- Changing portrait switch CSS, animations, modal layout, Preview dimensions, image quality, or the deterministic Preview URL.
- Changing Gallery or Changelog responsive image selection, modal opening handoff behavior, original-image warmup, CDN cache headers, or deployment configuration.
- Introducing resource capability metadata, bitmap/blob caches, service workers, permanent hidden image nodes, or device/UA branches.

## Tasks

- [x] T1: Add a focused failing prefetch regression for exact Preview resource identity — acceptance: a different decoded resource for the same original does not suppress the canonical Preview request, while an exact decoded Preview resource does (covers: S2)
- [x] T2: Share Preview resource resolution and prepare every unique portrait — acceptance: Preview rendering and prefetch use one resolver; the current first portrait and subsequent portraits are queued once by exact resource URL without changing visual behavior (covers: S2; depends: T1)
- [x] T3: Run focused Wiki tests, typecheck, lint, and the relevant browser reproduction — acceptance: each command is recorded as PASS, FAIL, or PRE-EXISTING, and the first Preview resource is already loaded before portrait-index interaction (covers: S2; depends: T2)
