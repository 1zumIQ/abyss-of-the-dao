---
feature: portrait-thumbnail-prefetch-dedup
status: in-progress
updated: 2026-08-17
branch: preview-cf
commits:
---

# Portrait Thumbnail Prefetch Deduplication

## Report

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

- [ ] T1: Add a focused failing prefetch regression for exact Preview resource identity — acceptance: a different decoded resource for the same original does not suppress the canonical Preview request, while an exact decoded Preview resource does (covers: S2)
- [ ] T2: Share Preview resource resolution and prepare every unique portrait — acceptance: Preview rendering and prefetch use one resolver; the current first portrait and subsequent portraits are queued once by exact resource URL without changing visual behavior (covers: S2; depends: T1)
- [ ] T3: Run focused Wiki tests, typecheck, lint, and the relevant browser reproduction — acceptance: each command is recorded as PASS, FAIL, or PRE-EXISTING, and the first Preview resource is already loaded before portrait-index interaction (covers: S2; depends: T2)
