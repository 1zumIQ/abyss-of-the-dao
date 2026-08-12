---
feature: embed-modal-rsc-prefetch-reuse
status: delivered
updated: 2026-08-12
branch: codex/embed-modal-rsc-reuse
commits: 742e7e41c6b1b157e57a97955484a1dc85866ecd..c4fba3ccebf25ea03015c709d9420d02c1ed9bc9
---

# Embed Modal RSC Prefetch Reuse

## Report

Delivered a shared modal surface route-target contract that keeps framework navigation identity
separate from the public browser URL. Embed prefetch and push now use the same query-free
`/embed/**` href, while the existing modal history projects the selected `portrait` back into the
address bar after the target commits. Gallery and Changelog keep their existing route strategies.

Verification completed with 117 focused Vitest cases, Wiki typechecking and linting, Cloudflare and
Vercel production builds, and a Cloudflare production Playwright regression. The browser regression
observed exactly one target RSC request without `portrait`, retained `?portrait=male`, and restored
the source Embed modal on Back. The repository-level `pnpm check` was additionally attempted in the
shared primary worktree; it was blocked only by five module-boundary errors in unrelated concurrent
Workshop files that are outside this feature's reviewed commit range.

### Journey

1. HAR inspection separated the cacheable intent prefetch from vinext's client-specific
   `no-store` navigation payload and identified their mismatched URLs.
2. A failing component regression proved that Embed prefetch was query-free while push retained
   `portrait`.
3. The route adapter was refactored to resolve `{ href, displayPath }`, making the RSC identity
   explicit and reusable across linked and adjacent navigation.
4. The first production browser run exposed a missing post-commit portrait projection; restoring
   the existing pending display path fixed the public URL and Back behavior.
5. Independent review found and closed an orphan/cross-surface pending-state edge case before final
   delivery.

## [S1] Problem

Embed character modals preserve the selected `portrait` query while navigating to a linked
character. Intent prefetch deliberately removes that client-only query before requesting the
static RSC, but the subsequent `router.push` retains it. Vinext therefore sees two different
navigation identities, cannot hand the pending prefetch to the click, and sends both a cacheable
canonical prefetch and a client-specific `no-store` navigation payload.

Gallery normally avoids the mismatch because its default portrait is not serialized. Changelog
uses a query-free hidden `/modal/**` transport. Embed must gain the same stable RSC identity without
changing its public URL, selected portrait, linked-modal history, close bridge, or static cache
policy.

## [S2] Route identity and visible state

- Treat `ScopedModalRouteTarget.href` as the framework/RSC identity and `displayPath` as the public
  browser URL. A modal surface route adapter resolves the complete target instead of returning an
  unstructured href, so all surfaces use the existing target contract.
- Embed character and lore RSC navigation uses the query-free `/embed/**` pathname. The display path
  preserves the valid public query supplied by the canonical modal path. Direct document
  URLs remain unchanged.
- Prefetch and push for one Embed target must receive the same query-free href. Existing intent
  prefetch remains enabled, allowing vinext to promote or consume an in-flight prefetch instead of
  creating a second target RSC request.
- After a route commit, the existing native-history projection publishes `displayPath` without
  changing the framework-owned route identity. The active portrait must remain selected, and Back
  must restore the previous Embed modal URL and content.
- Gallery keeps canonical intercepted hrefs and Changelog keeps its hidden `/modal/**` transport.
  Their routing and cache isolation behavior must not change.

## [S3] Boundaries and verification

- Do not make vinext client-reuse or mounted-slot payloads publicly cacheable, modify CDN rules, or
  patch vinext.
- Do not change page staticness, public paths, hard-navigation behavior, Embed close messaging,
  Gallery background preservation, or persisted modal-history schemas.
- Cover the route-target contract and linked navigation at the narrowest component boundary. Add a
  production-browser regression showing that a quick touch from an explicit-portrait Embed
  character link produces one target RSC request while retaining the visible portrait URL and Back
  behavior.
- Verify focused tests, Wiki typechecking and linting, both Wiki platform builds, and the focused
  browser regression because the change affects shared App Router navigation behavior.

## Tasks

- [x] T1: Add failing route-target and explicit-portrait linked-navigation regressions — acceptance: tests require one query-free href for prefetch and push while preserving the portrait display path (covers: S2, S3)
- [x] T2: Refactor the modal surface adapter to resolve `ScopedModalRouteTarget` and canonicalize Embed RSC identity — acceptance: Embed prefetch/push share one href; URL projection, portrait state, close, and modal history remain observable and unchanged (covers: S2; depends: T1)
- [x] T3: Add and run the focused production-browser network regression — acceptance: a quick touch issues exactly one target RSC and Back restores the source Embed modal with its portrait query (covers: S2, S3; depends: T2)
- [x] T4: Update the Embed router-identity architecture note and complete local delivery gates — acceptance: documentation matches the delivered route/display split and all required focused checks pass (covers: S2, S3; depends: T2, T3)
