# ADR: Use root-level single-layer hidden Gallery modal routes

> Status: Superseded for Gallery navigation; Changelog still uses single-layer `/modal/**` transport.
>
> Date: 2026-07-17
>
> Stable specification: [Gallery ordering](../architecture/gallery-ordering-architecture.md)
>
> Successor, 2026-08-06: [Canonical intercepted Gallery routes](./2026-08-06-gallery-canonical-intercepted-modal-routes.md). This record retains the build-reduction rationale and Changelog transport decision.

## Context

Gallery modals had independent `backgroundVersion` and `targetVersion` values. The former retained the Gallery in the `children` slot; only the latter determined modal content. Old paths encoded both:

```text
/{backgroundVersion}/modal/{targetVersion}/characters/{name}
/{backgroundVersion}/modal/{targetVersion}/lore/{category}/{entry}
```

Static generation multiplied every published background by every target. The 2026-07-17 baseline had 11,812 static routes, including 4,776 Gallery modal routes (four backgrounds with 1,194 targets each), and roughly 2.9 GB of duplicated modal output. Empty static params would reduce a build but retain redundant ISR/CDN dimensions.

## Decision

### 1. Use root-level single-layer hidden routes

The original Gallery transport became `/modal/{targetVersion}/characters/{name}` or `/modal/{targetVersion}/lore/{category}/{entry}`, owned by `app/@modal/modal/[version]/**`. Remove nested `app/[version]/@modal/**` and its layout slot. Visible URLs remain canonical `/{targetVersion}/characters/{name}` and `/{targetVersion}/lore/{category}/{entry}`. Hidden routes never appear in canonical metadata, shares, or copyable links. Gallery now follows the successor ADR.

### 2. Keep the background in navigation context

Root parallel navigation preserves the current `children` slot, Gallery version, scroll, and component state. `backgroundPath`, allowlisted `backgroundSearch`, frozen character-sequence version/entries, and modal history/session own return navigation. `backgroundVersion` leaves hidden hrefs and the Gallery resolver. Refreshing a canonical detail URL opens standalone detail without recovering a prior Gallery background.

### 3. Generate single-layer targets statically

Use `getAllModalCharacterRouteParams()` and `getAllLoreEntryRouteParams()` for full target SSG. The original target count was 1,194 rather than 4,776. A target with the same `backgroundSearch` shares an RSC prefetch/cache key across backgrounds; different filtering queries remain distinct request keys.

### 4. Preserve independent modal surfaces

- Root canonical interception remains at `app/@modal/(.)[version]/**`.
- Since 2026-07-31, Changelog uses root `/modal/[version]/**` transport. Its former `app/changelog/@modal/(..)[version]/**` interception was removed because tested vinext client routers did not resolve `(..)` marker URLs or render that content; version baselines are recorded in [Wiki Cloudflare runtime](../architecture/wiki-cloudflare-runtime.md). Changelog, like Gallery, renders its full header/app-shell/version directory in the page because `/modal/**` navigation retains only the background page leaf and drops ancestor layouts (verified 2026-08-01). The former Changelog layout/default files were merged or removed.
- Share remains at `app/@modal/share/**`; Embed remains at `app/embed/[version]/**`.

These surfaces reuse Character/Lore rendering, route sessions, and Shell while owning their opening, background, and closing policy.

### 5. Build routes structurally

Shared route helpers own canonical target parsing, Character display-param cleanup, and internal path construction. Gallery/Changelog adapters contain only source-specific policy. Do not duplicate regex, encoding, or canonical rules. Keep explicit thin Next pages so static analysis can see `generateStaticParams`; avoid generic page factories and source-specific policy in Shell.

### 6. Retire old hidden paths

Remove `/{backgroundVersion}/modal/{targetVersion}/...` without redirects, rewrites, or compatibility routes. Those paths never entered the address bar or the public URL contract. Keeping them would retain invalid dimensions and build complexity.

## Behavior invariants

Preserve background version, filters, sort, scroll, and frozen sequence when opening modals. Modal version changes affect content only. Preserve adjacent navigation, swipes, Markdown links, prefetch, optimistic loading, close/cancel/back/forward, linked-modal history depth, and independent surface semantics. The address bar stays canonical; refresh opens standalone detail. Portrait queries belong only to visible Character URLs; Gallery filters belong only to hidden hrefs.

## Consequences

### Positive

Generation/cache scale by targets rather than background-times-targets, and new versions grow linearly. Root `@modal` owns ordinary modal transport, and background state belongs to the client navigation owner.

### Costs and risks

Internal and visible paths differ, requiring display-path synchronization. Background restoration depends on current-document state. Parallel routes need production-browser verification. Loaded old clients were not guaranteed to retain the removed internal routes; that deployment boundary was explicitly accepted by this historical decision.

## Verification

Require route/unit/integration coverage for Character, Lore, filters, versions, prefetch, and history; `pnpm check` and full build; no old paths in the prerender manifest; target-only route counts; measured output size; and production-browser coverage of background preservation, navigation, close/back, canonical hard loads, and console/request errors. Use focused tests for Changelog, Share, and Embed adapters.

### Implementation result

The 2026-07-17 checks and production-browser regression passed. The manifest contained 8,230 routes, zero old background paths, and 1,194 new modal targets (664 Character, 530 Lore). `.next` fell from about 7.8 GB to 6.2 GB; server app output from 6.8 GB to 4.6 GB; single-layer modal output was about 698 MB. Both old/new hidden paths returned 404 on hard load, while public canonical details remained standalone pages. This is historical verification, not evidence of current deployment state.
