# 《道渊》Offline-capable Website 设计

Status: locked for implementation
Date: 2026-07-03

This spec is the source of truth for adding offline capability to the current Next.js App Router site. If implementation details conflict with this document, update the spec first or stop for product clarification.

## Background

The project is a Next.js App Router website with static generated encyclopedia routes and client-side gallery/filter interactions. The product goal is not to turn the site into an installable app. The product goal is an offline-capable website:

- Normal online browsing should keep behaving like normal browsing.
- Successful online requests should gradually make visited content available offline.
- Users may open settings and manually complete the remaining offline cache.
- Offline navigation should work for cached content and degrade clearly for uncached content.

The current generated data and image pipeline has these practical constraints:

- Text/data is generated under `src/gen/datasets`.
- Current generated JSON is about `3.56 MiB` raw, about `1.14 MiB` gzip, and about `0.25 MiB` brotli when concatenated for measurement.
- Character images are served from `https://cdn.daoyuan.mayuworld.com/...`.
- `data/image-assets.json` currently contains 223 unique image entries and 669 generated CDN variants.
- `portrait` images are about `342.1 MiB`.
- `thumb` images are about `24.3 MiB`.
- `og` images are about `19.4 MiB`.
- The offline encyclopedia body excludes `og` images, so the first full package target is text/data + `thumb` + `portrait`, roughly `370 MiB`.

Next.js documentation supports adding a Service Worker by serving `public/sw.js`, but this project intentionally avoids install-oriented PWA behavior.

## Product Definition

This feature must be described as an offline-capable website feature.

It must not be presented as:

- an installable PWA app
- a mobile app replacement
- an app-shell marketing feature
- an install prompt flow

No `next-pwa` package should be introduced for the first implementation.

No new web app manifest should be added for this feature. Existing favicon and Apple icon metadata may remain as-is.

## Goals

1. Register a Service Worker in production and preview environments so the website can cache matching requests.
2. Keep online browsing network-first for pages and route data; successful requests update offline cache.
3. Cache immutable CDN images and hashed static resources cache-first once fetched.
4. Treat normal online browsing as progressive offline download: visited content becomes partially available offline.
5. Provide a settings panel action to manually complete the full offline encyclopedia cache.
6. Cache all four current concrete versions, `v49` through `v52`, when the user manually completes offline data.
7. Preserve complete modal experience offline for gallery, lore-link, and changelog contexts.
8. Use both route pre-caching and client-side modal fallback for modal reliability.
9. Provide a stable offline data JSON layer for client-side offline fallback.
10. Strongly validate manually downloaded offline JSON and images.
11. Keep old offline caches usable until a new offline package finishes and is activated.
12. Show clear fallback UI for uncached offline routes.
13. Avoid disrupting current browsing while Service Worker or offline package updates happen.

## Non-Goals

- Do not add `next-pwa`.
- Do not add install prompts.
- Do not add a new App Router `manifest.ts` or `manifest.json`.
- Do not make `/share`, `/share/[id]`, `/api/share`, or `/api/og` part of the full offline guarantee.
- Do not guarantee full offline support for markdown agent routes, sitemap, robots, or `llms.txt`.
- Do not enumerate every possible gallery filter query combination in the full offline manifest.
- Do not proxy CDN images through the application origin in the first version.
- Do not automatically download the full `~370 MiB` package in the background.
- Do not automatically delete older complete offline caches until the replacement package is complete.
- Do not move existing version, portrait, or favorite preferences into the new settings panel in the first version.

## Environment Rules

Service Worker registration is enabled in:

- production deployments
- Vercel preview deployments

Service Worker registration is disabled by default in local development. Local verification may opt in with an explicit environment flag.

Local verification should use `vercel dev` on port `3000`, matching the project development standard.

## Settings Entry

Add a Setting icon entry to the existing page header `ActionDrawer`.

Clicking the Setting icon opens a settings panel. In the first version, the settings panel only contains one setting group:

- Offline data management

Do not add a separate top-level offline icon. Offline management belongs inside settings.

The offline data management section should show:

- offline state: not started, partially available, fully available, update available, or error
- cached page count vs total page count
- cached image count vs total image count
- cached bytes vs estimated total bytes
- current operation progress
- storage estimate when available
- pending retry/error count when relevant

Required actions:

- Complete offline data
- Pause
- Continue
- Release offline data
- Update offline data, only when a new package fingerprint is available

The UI must not list each concrete version separately. Full completion always means all concrete versions.

## Cache Strategy

### Online Navigation And Route Data

Page, route, RSC/Flight, and same-origin API-like requests used by normal navigation should use a network-first strategy:

1. Try the network.
2. If the response is successful and cacheable, write it to the appropriate cache.
3. If the network fails, fall back to a cached response.
4. If no cached response exists, return the offline fallback for document navigations or an appropriate missing response for non-document requests.

This is the key rule for "cache is download": normal online browsing progressively downloads the offline website without blocking the user.

### Images And Static Assets

CDN images and hashed static assets should use a cache-first strategy:

1. Return a cached response if available.
2. Otherwise fetch from the network.
3. If the response is successful and cacheable, cache it.

The first version should cache `https://cdn.daoyuan.mayuworld.com/...` images directly. It should not introduce an image proxy.

Strong browser-side image validation requires readable CDN responses. The CDN image responses used by the offline package must include CORS headers that allow this origin, or `Access-Control-Allow-Origin: *`, so the Service Worker/client can read the response body and compute SHA-256 hashes. An opaque cross-origin image response is not valid for manual package completion because it cannot be strongly validated.

If a cross-origin CDN image response cannot be cached or later validated, the resource remains pending for retry. The page should degrade using the existing text/avatar/fallback image behavior.

If CDN CORS cannot be enabled before implementation, stop for product clarification. The fallback choices are to introduce a same-origin image proxy or to relax the strong image-validation requirement; do not silently ship an unvalidated full package while this spec still requires image hash validation.

### Query Handling

The full offline manifest must not enumerate gallery filter query combinations such as:

- `q`
- `gender`
- `world`
- `realm`
- `affiliation`
- `favorites`

The full offline package should cache canonical paths. Online browsing may still progressively cache exact visited query URLs.

The `portrait=male|female` display hint should remain a client-visible state. Do not make all portrait query variants expand the full offline route list.

## Full Offline Content Boundary

Manual full completion caches:

- all core canonical routes
- the changelog route needed for changelog background modal support
- all required modal route variants for approved contexts
- offline data JSON
- required app/static resources
- `thumb` and `portrait` CDN images

Manual full completion excludes:

- `og` CDN images
- share routes and share APIs
- OG generation APIs
- markdown agent routes
- sitemap/robots/llms routes

## Core Canonical Routes

The full offline manifest must include these route families:

```text
/v49
/v50
/v51
/v52

/{version}/characters/{name}

/{version}/lore
/{version}/lore/{category}
/{version}/lore/{category}/{entry}

/{version}/fortunes

/changelog
```

At the time of this design, the canonical route set is about 1200 routes:

- 4 gallery routes
- 593 character detail routes
- 4 lore index routes
- 64 lore category routes
- 530 lore entry routes
- 4 fortune routes
- 1 changelog route

These counts are informative, not contractual. The generated offline manifest is the source of truth.

## Modal Offline Boundary

Full offline modal support must cover these contexts:

- Gallery background modal.
- Lore page internal character/lore links opened as modal.
- Changelog background modal.

Full offline modal support does not cover share modals.

At the time of this design, modal route variants are roughly:

- 1123 root intercepted modal targets
- 4492 version-background modal targets
- 1123 changelog modal targets
- about 6738 modal routes total

The number of modal routes is acceptable. The main risk is not count; the main risk is relying on Next App Router internal RSC/Flight request keys for offline soft navigation.

Therefore modal offline support must use a double-insurance model:

1. Pre-cache modal routes as listed in the offline manifest.
2. Provide a client-side modal fallback that can render the same modal from stable offline JSON if the route/RSC request misses while offline.

Users should still experience a modal. The fallback is an implementation detail, not a visible product mode.

## Offline Data JSON

Add a stable offline data layer for client-side fallback and offline UI.

Use one aggregated JSON file per concrete version:

```text
/offline-data/{fingerprint}/v49.json
/offline-data/{fingerprint}/v50.json
/offline-data/{fingerprint}/v51.json
/offline-data/{fingerprint}/v52.json
```

Each version JSON should include:

- version metadata
- characters
- character route/navigation data needed for detail and modal rendering
- lore index data
- lore entry bodies
- lore route data needed for detail and modal rendering
- fortune data
- route metadata needed by the offline fallback

Images must remain external CDN URLs. Do not embed image bytes or base64 strings in offline JSON.

The client-side modal fallback must prefer this stable offline JSON over parsing HTML or depending on cached Flight payloads.

## Offline Manifest

Generate a same-origin offline manifest at build time:

```text
/offline-manifest.json
```

The manifest should include:

- schema version
- package fingerprint
- generated timestamp
- app/offline manifest generator version
- data resource URLs and expected hashes
- canonical route URLs
- modal route URLs
- required static/public resource URLs
- image resource URLs for `thumb` and `portrait`
- expected image SHA-256 output hashes
- expected image bytes
- resource categories for progress grouping

Do not hardcode the route or image list inside the Service Worker.

The manifest must be usable by both:

- Service Worker caching logic
- settings panel progress/status logic

The manifest generator must account for Next.js build output. Required app/static resources include the emitted `_next/static/...` JavaScript, CSS, build-manifest, app-build-manifest, and other hashed assets needed to boot the cached pages. Because those filenames are only known after `next build`, the implementation must either:

- run the offline manifest/static-resource generation as a post-build step that reads the `.next` build manifests and writes deployable offline metadata; or
- serve `/offline-manifest.json` from a route/static artifact that is generated with access to the emitted Next build manifests.

Do not ship a full offline manifest that lists pages but omits the current build's required `_next/static` assets.

## Package Fingerprint

The offline package fingerprint must change when any meaningful offline content changes.

Fingerprint inputs should include:

- generated dataset content or content hash
- `data/image-assets.json` relevant `thumb` and `portrait` output hashes
- image manifest variant fingerprint
- offline manifest schema/generator version
- app build identifier or equivalent application shell version

If the active manifest fingerprint differs from the latest fetched manifest fingerprint, settings should show that an update is available.

Updates must not download automatically.

## Cache Names And Activation

Use versioned Cache Storage names:

```text
daoyuan-offline-shell-{fingerprint}
daoyuan-offline-pages-{fingerprint}
daoyuan-offline-data-{fingerprint}
daoyuan-offline-images-{fingerprint}
```

Keep the previous complete package active while a new package is downloading.

Only switch the active fingerprint after the new package is complete and validation has passed.

After switching, old package caches may be cleaned up.

The user may manually release offline data. Releasing offline data should clear pages, data, and image package caches, while keeping the minimal Service Worker shell behavior available.

## Progressive Cache Semantics

Normal online browsing should not wait for hash validation and should not block UI on cache writes.

For matching resources:

- Successful online page/route responses should be written to cache.
- Successful online image responses should be written to cache.
- Successful online offline-data and manifest responses should be written to cache when relevant.

Progressive cache status may count these resources as present, but full package completion requires the manual completion rules and validation below.

## Manual Completion Download

When the user clicks Complete offline data:

1. Fetch the latest `/offline-manifest.json`.
2. Compare it with current active and partial cache state.
3. Build a missing-resource queue.
4. Fetch missing resources with limited concurrency.
5. Validate resources according to category.
6. Cache validated responses.
7. Record progress.
8. Activate the package only after all required resources are present and valid.

Download order should prioritize:

1. manifest and offline data JSON
2. canonical and modal route responses
3. thumbnails
4. portrait images

Concurrency should be limited to about 3-4 simultaneous requests.

Pause should stop scheduling new requests. It should not delete already cached resources.

Continue should rebuild the queue from current cache state and skip already completed resources.

## Validation

Manual completion requires validation.

Validation rules:

- Offline manifest: response must be successful and parse as expected schema.
- Offline version JSON: response must be successful and SHA-256 must match the manifest.
- `thumb` and `portrait` images: response must be successful and SHA-256 must match the `outputHash` from `data/image-assets.json` as copied into `/offline-manifest.json`.
- Page and modal routes: response must be successful and cacheable. Do not do content hash validation for HTML/RSC route responses in the first version.
- Static app resources: response must be successful and cacheable. Hashed assets may rely on URL fingerprint plus success status.

Image validation must read the response body. A CDN image fetched as an opaque response, or any response whose body cannot be read by Web Crypto hashing code, fails validation for manual completion and remains pending retry.

If validation fails:

- Do not mark the resource complete.
- Delete any invalid cached copy for that resource.
- Add it to pending retry.
- Keep the rest of the partial cache.

Normal progressive browsing must not block on image/data hash validation. Strong validation is required for manual completion and package activation.

## Storage And Quota

Use `navigator.storage.estimate()` when available to display approximate storage usage and quota.

Before manual completion, if the estimate suggests insufficient remaining space, show a warning but do not hard-block the user.

If writing to cache throws `QuotaExceededError` or equivalent storage failure:

- Stop the completion task.
- Keep already cached resources.
- Mark the package as partially available.
- Show a storage-insufficient error in settings.
- Do not automatically delete older complete packages unless the new package has already become active or the user explicitly releases offline data.

## Offline Fallback Behavior

If the user is offline and navigates to a cached route, serve the cached response.

If the user is offline and navigates to an uncached document route, show a lightweight same-origin offline fallback page saying that this page has not been saved offline.

The fallback page should provide:

- a way back to the home/default route
- a short explanation that only cached content is available offline

Images must not navigate to the fallback page. Missing uncached images should use normal image failure UI.

## Root Path Offline Behavior

The online `/` route currently reads the `default-version` cookie and redirects to the preferred version.

Offline behavior for `/` should be special-cased in the Service Worker:

1. Prefer the locally saved default version if available.
2. Otherwise prefer the latest cached concrete version.
3. Otherwise serve the offline fallback page.

This must not change online server behavior for `/`.

The Service Worker cannot read page `localStorage`, and cookie access is not a reliable metadata channel for this decision. The client preference owner must mirror the sanitized default version into the offline metadata store whenever it changes, for example by sending a message to the active Service Worker and/or writing the same value to the IndexedDB metadata store used by offline package state. The `/` offline fallback logic must read from that Service-Worker-readable metadata, not directly from page `localStorage`.

## Share And OG Boundary

`/share`, `/share/[id]`, `/api/share`, and `/api/og` are not part of the full offline guarantee.

If the user visited one of these routes while online and the Service Worker cached it progressively, it may work offline as a best effort. The product must not promise that share creation, short-link resolution, or OG generation works offline.

## Service Worker Update Behavior

The Service Worker may use `skipWaiting` after install, but it must not force-refresh or disrupt the current page.

The page may show a settings-panel notice that offline behavior has been updated and will fully apply after refresh.

The next page load or manual refresh may let the new Service Worker take control.

## Service Worker Script Headers

Serve `/sw.js` with explicit headers so browser update checks are not defeated by stale script caching:

- `Content-Type: application/javascript; charset=utf-8`
- `Cache-Control: no-cache, no-store, must-revalidate`
- `Content-Security-Policy: default-src 'self'; script-src 'self'`
- `X-Content-Type-Options: nosniff`

These headers should be configured through `next.config.mjs` or equivalent deployment configuration. The Service Worker may cache other resources, but the browser must always be able to revalidate the worker script itself.

## Implementation Notes

The first implementation will likely need these pieces:

- A build-time script to generate `/offline-manifest.json`.
- Build output for `/offline-data/{fingerprint}/{version}.json`.
- A post-build or build-manifest-aware step that includes the emitted Next `_next/static` assets in the offline manifest.
- `public/sw.js` with project-specific cache strategy.
- Service Worker registration component mounted from root layout, gated by environment.
- Settings panel and offline data management UI.
- Client helper that communicates with the Service Worker for status, completion, pause, release, and update.
- IndexedDB or equivalent metadata storage for package status, active fingerprint, validation results, and progress.
- Preference metadata mirroring so the Service Worker can resolve `/` offline using the user's sanitized default version.
- Client-side modal fallback that reads offline version JSON when route/RSC navigation cannot complete while offline.

Use Cache Storage for response bodies. Use structured metadata storage for progress and package state. Do not rely on Cache Storage names alone for detailed status UI.

## Verification

Local verification should use `vercel dev` on port `3000` with the explicit Service Worker opt-in flag.

Required verification scenarios:

1. Online browse a gallery, character page, lore page, fortune page, and modal; then go offline and confirm the visited surfaces still open.
2. Offline navigate to an uncached page and confirm the offline fallback appears.
3. Open settings and complete offline data; pause and continue during the process.
4. After completion, go offline and spot-check gallery, character detail, lore index, lore category, lore entry, fortune page, gallery modal, lore-link modal, and changelog modal.
5. Confirm uncached share/OG flows are not promised and degrade cleanly.
6. Simulate an update fingerprint and confirm the old package remains active until the new package finishes.
7. Simulate validation failure and confirm invalid resources are deleted and marked pending retry.
8. Simulate quota failure and confirm partial cache is preserved.
9. Confirm `/changelog` is included in full offline completion when changelog modal support is enabled.
10. Confirm CDN images used by manual completion are readable for hash validation; missing CORS must fail validation rather than falsely marking completion.

Automated tests should cover:

- offline manifest generation
- route list generation
- `/changelog` route inclusion
- image list generation and `og` exclusion
- readable-image validation failure for opaque/non-readable CDN responses
- fingerprint changes
- queue de-duplication
- progress/status calculation
- validation success and failure behavior
- query normalization rules
- default-version metadata mirroring for offline `/`
- required Next `_next/static` asset inclusion
- `/sw.js` response headers

Browser smoke tests should cover Service Worker registration, `/sw.js` headers, progressive cache, offline fallback, and manual completion flow.
