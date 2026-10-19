# ADR: Use canonical intercepted routes for Gallery modals

> Status: Implemented. Date: 2026-08-06.
>
> Supersedes Gallery's `/modal/**` transport in [single-layer modal routes](./2026-07-17-single-layer-gallery-modal-routes.md). Changelog retains its single-layer hidden route.

## Context

Gallery formerly used root `/modal/{targetVersion}/**` as RSC transport while projecting a canonical detail URL. The vinext baseline rebuilt retained children slots during opening/closing, unmounting/remounting hydrated app shell/results/virtual lists and flashing background/loading states.

Canonical interception at `app/(route-modal)/@modal/(.)[version]/**` preserves Gallery background on that same baseline and follows the public Next parallel-modal model. The URL-transparent group restricts slot inheritance to Gallery/Rankings/Changelog/Share; Changelog's `(..)` still fails under vinext and cannot migrate in this slice.

## Decision

1. Gallery character/Lore modals navigate directly to canonical detail URLs through group `(.)` intercepted routes. Router href equals display path; remove Gallery hidden transport/native-History projection.
2. The current document's parallel slot/interaction state retain backgroundPath/backgroundSearch/character sequence/close semantics. Background filters stay out of modal RSC URLs; close/back restores the original Gallery entry.
3. Intercepted Gallery leaves declare no route-level loading.tsx. RouteModalCoordinator supplies one optimistic initial surface; in-modal navigation retains current content until the next target is ready. Backdrop stabilizes immediately and skeleton content is delayed to avoid cache-hit flashes.
4. Changelog retains `/modal/[version]/**`, document 404/SSG/History projection/linked restoration.
5. Root layout owns no parallel slot. Gallery/Rankings/Changelog/Share and one @modal tree share `(route-modal)`; other routes do not enter it.

## Behavior invariants

- Background DOM/filters/order/scroll/frozen character sequence survive open/handoff/close.
- Address bar/sharing/refresh retain canonical details; hard navigation opens standalone details.
- Portrait query belongs to character detail; Gallery filters remain background history/context.
- Preserve version changes, linked character/Lore navigation, cancellation, forward/back, and reopened cache semantics.

## Consequences

Gallery no longer depends on hidden-transport children-slot identity or cosmetic projection. Its RSC key no longer splits by irrelevant background filters. Changelog still requires hidden pages/Worker boundary/history compatibility. Ordinary in-modal navigation may retain mounted-slot variants; this decision narrows their scope without changing vinext no-store policy.
