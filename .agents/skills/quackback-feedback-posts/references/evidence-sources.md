# Feedback evidence sources

Read only the sources relevant to the current post. Current contracts and source
owners are the entry points; removed development logs are not evidence sources.

## Modal images and TauriTavern

- [Shared modal media](../../../../packages/catalog/src/modal/media/index.tsx)
  and [shared entry layout](../../../../packages/catalog/src/modal/entry/index.tsx)
  own current image presentation and responsive layout behavior. Inspect owning
  tests when distinguishing a reproduced failure from a proposed change.
- [Catalog image specification](../../../../docs/architecture/catalog-v53-multi-portrait-spec.md)
  owns source ordering, normalization and image-data boundaries. It does not prove
  browser performance or installed-device acceptance.
- [Tauri embed acceptance](../../../../docs/archive/ios-tauritavern.md) records the
  custom-scheme CSP finding and remaining real-device validation. Local WebKit
  experiments and browser fixtures do not prove installed macOS/iOS behavior.

Previous mobile-portrait performance and height-stability development records were
removed. Do not repeat their measurements as current evidence. Obtain a current
trace or accessible primary evidence when the feedback needs numerical timings;
preserve the environment, units and measured operation.

## Gallery and modal routing

- [Canonical intercepted modal routes](../../../../docs/decisions/2026-08-06-gallery-canonical-intercepted-modal-routes.md)
  explains Gallery background, URL and modal-history ownership.
- [Wiki Cloudflare runtime](../../../../docs/architecture/wiki-cloudflare-runtime.md)
  owns current route/cache/image behavior.

Use routing details only when relevant to the user's observable problem.

## Evidence rules

1. Check status, update date and current implementation before using a document.
2. Retain units/environment and distinguish observed baseline, inference and
   proposed target. Historical figures are not guarantees for all current devices.
3. Without an actual attachment, do not claim a recording, frame or screenshot
   observation. A genuine accessible measurement can still be cited.
4. When a problem is already fixed, describe a remaining regression, risk or
   acceptance gap supported by current evidence rather than reposting the old bug.
