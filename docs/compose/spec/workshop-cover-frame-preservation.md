---
feature: workshop-cover-frame-preservation
status: delivered
updated: 2026-08-26
branch: preview-cf
commits: e2fb48a6cbe2af6163a0005c1056aafb7fd9333d..748fead4f3cd507bd352a0e3a2336f9d1ed1a616
---

# Workshop Cover Frame Preservation

## Report

### What was built

Package cover uploads now have an explicit full-frame contract: the one normalized,
lossless WebP retains the complete auto-oriented image and has no canonical display
ratio. The existing 16:9 basic-information preview, 4:3 authoring dashboard thumbnail,
and responsive public `PackageCard` media slot continue to apply their own centered
`cover` presentation without any component, CSS, copy, responsive or loading change.

The Cloudflare Images adapter now rejects a main WebP or LQIP whose dimensions are not
the maximum, non-enlarging scale-down projection of its input. It accepts an
auto-orientation transpose and, only when scaling is required, at most one pixel of
integer rounding; failures close as `NORMALIZATION_FAILED` before LQIP, hash or persisted
metadata can be frozen. The existing Sharp `inside` path, protocols, persisted schemas,
Registry projections and normalizer token remain unchanged.

The architecture and ADR now describe the provider-neutral full-frame/LQIP boundary,
the current directory geometry and the supersession of historical lossy-cover and
top-16:9 decisions. Regression coverage includes exact no-resize, orientation transpose,
real scale-down rounding, under-projection, single-axis distortion and LQIP mismatch.

### Verification

- `pnpm exec vitest run --config vitest.config.ts src/modules/assets/server/image-normalizer.test.ts src/modules/authoring/ui/editor/basic/PackageCoverControl.test.tsx src/modules/registry/ui/PackageCardMedia.test.tsx` — PASS, 3 files and 19 tests.
- `pnpm test:workflow:cloudflare` — PASS, 6 files and 29 tests after review fixes.
- `pnpm typecheck` in `apps/workshop` — PASS across application, Cloudflare, test and Worker-test TypeScript projects.
- `pnpm lint` in `apps/workshop` — PASS with zero warnings.
- `pnpm validate:module-boundaries` — PASS for 3,492 production sources.
- `pnpm --filter @daoyuan/workshop build:cloudflare` — PASS; local Vinext Cloudflare production build completed.
- `git diff --check e2fb48a6cbe2af6163a0005c1056aafb7fd9333d..748fead4f3cd507bd352a0e3a2336f9d1ed1a616` — PASS; the implementation range contains no UI component or CSS changes.
- Fresh independent review of the fixed implementation range — PASS with no Critical, Blocking or other actionable findings.

### Journey log

1. Traced upload, normalization, publication and all three consumers and found that the
   successful Sharp and Cloudflare transforms already requested full-frame `inside` /
   `scale-down`; the apparent upload crop was presentation-only `object-fit: cover`.
2. Added provider-boundary regressions first; the cropped main-result and mismatched-LQIP
   cases initially failed as expected before the implementation rejected them.
3. Confirmed current Cloudflare Images binding documentation and Worker types still
   support `fit: "scale-down"`, then added one fail-closed projection check at the owning
   Cloudflare adapter rather than another image pipeline or persisted crop model.
4. Kept every UI file untouched and proved the existing Sharp, private preview and public
   media behavior with focused tests, type/lint/boundary gates and a Cloudflare build.
5. Closed independent-review gaps by covering the real `scale < 1` rounding boundaries
   and removing stale provider, lossy-cover, directory-geometry and duplicate-decision
   claims from the durable documentation; final re-review reported no findings.

## [S1] Problem

Workshop already stores package covers through the shared managed-image pipeline rather
than a cover-specific crop. The Sharp adapter uses an inside resize and the Cloudflare
Images adapter requests `scale-down`, so the normalized WebP is intended to retain the
complete auto-oriented source frame.

Presentation is a separate concern. The basic-information cover preview intentionally
uses its existing 16:9 centered `cover` viewport, the authoring dashboard keeps its
existing 4:3 centered `cover` thumbnail, and the public directory and publisher lists
keep the current full-height `PackageCard` media slot with centered `cover`. Those
surface-owned crops must not become upload transforms or a persisted package-cover
ratio.

The Cloudflare adapter currently validates the returned WebP container, limits and
decode metadata, but it can accept a provider result whose dimensions no longer
represent a complete-frame scale-down of the source. The older cover architecture text
also still describes the superseded 16:9 directory card as though it were an asset
contract, obscuring the storage/presentation boundary.

## [S2] Design

### Full-frame normalized asset

Every uploaded managed image, including `assets/cover.webp`, keeps the complete
auto-oriented frame. Normalization may transcode to lossless WebP, remove metadata and
reduce the longest edge to the existing limit without enlargement; it must not use a
cover/crop/pad/squeeze transform, synthesize a fixed aspect ratio, or persist a crop
rectangle, focal point or presentation variant.

The Cloudflare Images adapter continues to request `fit: "scale-down"`. After decoding
the provider's main WebP response and before producing LQIP, hash or persisted metadata,
it verifies that the returned dimensions are the maximum bounded scale-down projection
of the decoded source dimensions. A transposed projection is accepted because EXIF
auto-orientation may swap the two axes. When scale-down is required, provider rounding
may differ by one output pixel; an image that does not require resizing must retain its
exact oriented dimensions. Any larger divergence fails closed as `NORMALIZATION_FAILED`.
The LQIP is separately verified as the bounded scale-down projection of the
already-normalized main image.

The Sharp adapter retains its current `fit: "inside"` profile and existing pixel and
dimension regressions. No protocol, database, ReleaseDocument, Registry or normalizer
version changes are introduced.

### Surface-owned visual crop

The normalized asset has no canonical display ratio. Existing consumers continue to
render the same full asset into their current containers with centered
`object-fit: cover`:

- the basic-information cover preview remains 16:9;
- the authoring dashboard thumbnail remains 4:3;
- the public directory and publisher-list card media remain the current full-height,
  responsive `PackageCard` slot whose effective ratio follows the card layout.

This delivery does not change component structure, CSS, responsive breakpoints, media
sizes, image loading behavior, copy or visual output. A future change to one surface's
container is owned by that surface and must not change uploaded bytes or the other
consumers.

### Documentation and verification boundary

The current cover architecture and decision record distinguish full-frame normalization
from presentation-only `cover` cropping and describe the current directory card rather
than the superseded top 16:9 card. Runtime regression coverage proves that a malformed
Cloudflare provider result with cropped or distorted dimensions is rejected and that
the binding is still called with `scale-down`; existing Sharp and UI tests remain green.

## [S3] Out of Scope

- No UI, CSS, layout, ratio, responsive, copy or accessibility changes.
- No manual cropper, focal-point editor, alternate landscape/portrait cover, generated
  presentation derivative or client-side image processing.
- No upload protocol, persisted schema, Registry projection, release artifact, image
  limits, encoding profile or normalizer-token change.
- No Preview/Production database, R2, Registry, Worker deployment, push or other remote
  mutation.

## Tasks

- [x] T1: Harden the Cloudflare normalized-image dimension boundary — acceptance: the
  binding requests `scale-down`, accepts complete-frame bounded projections including an
  orientation transpose, rejects a cropped/distorted main result before persistence, and
  rejects a mismatched LQIP projection as `NORMALIZATION_FAILED` (covers: S2)
- [x] T2: Align the durable cover documentation with current behavior — acceptance: the
  architecture and ADR state that normalized bytes retain the complete frame while the
  unchanged 16:9 authoring preview, 4:3 dashboard thumbnail and current responsive
  directory media slot own their centered `cover` presentation (covers: S2)
- [x] T3: Verify the unchanged UI and provider repair — acceptance: focused Sharp,
  Cloudflare Worker, cover-control and directory-media tests pass; Workshop typecheck,
  lint, module-boundary validation and Cloudflare build pass; the implementation diff
  contains no UI component or CSS changes (covers: S1, S2; depends: T1, T2)
