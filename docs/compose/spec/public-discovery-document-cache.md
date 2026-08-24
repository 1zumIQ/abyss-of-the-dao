---
feature: public-discovery-document-cache
status: in-progress
updated: 2026-08-25
branch: dev-cf
commits:
---

# Public Discovery Document Cache

## Report

## [S1] Problem

Production serves `/robots.txt` and `/sitemap.xml` with
`public, max-age=0, must-revalidate` but no provider CDN freshness policy.
Cloudflare can store these responses but considers them immediately expired;
consecutive requests therefore report `EXPIRED` instead of a reusable fresh
hit. `/sitemap.md` reports `no-store` and `BYPASS` even though its Route Handler
is statically classified.

All three documents are public, request-independent projections of deployment
configuration and bundled Catalog data. Revalidating or regenerating them for
every crawler request adds avoidable Worker work and response transfer,
especially for the large XML and Markdown sitemaps.

## [S2] Design

### [S2.1] One path-scoped delivery policy

One pure publishing configuration module owns the browser and CDN policies plus
the provider-specific header-rule projection for the always-present Metadata
Routes `/robots.txt` and `/sitemap.xml`. The Wiki build configuration applies
that projection before filesystem route resolution. The feature-gated
`/sitemap.md` Route Handler consumes the same cache constants and the existing
runtime provider cache-header abstraction only when it constructs a successful
response. The three documents therefore share one policy without moving or
duplicating their content generation.

Browsers receive `public, max-age=0, must-revalidate`. The active platform CDN
receives `public, s-maxage=3600` through its dedicated override header:
`Cloudflare-CDN-Cache-Control` for Cloudflare builds and
`Vercel-CDN-Cache-Control` for Vercel builds. No stale-while-revalidate window
is added, keeping the maximum stale discovery interval bounded to one hour.

This split is required because an ordinary Route Handler's explicit/default
`Cache-Control` takes precedence over a matching Next.js configuration header,
and path-scoped configuration headers apply regardless of the final status.
Keeping `/sitemap.md` out of the status-independent rules both preserves its
successful browser policy and prevents the feature-disabled 404 from acquiring
a public CDN policy. Metadata Routes need no response wrapper because their
generated responses preserve the configured headers and do not have a
feature-gated not-found branch.

### [S2.2] Content and error boundaries

The policy changes successful discovery-document delivery only. Existing
robots directives, sitemap contents, content types, feature-flag behavior, and
not-found behavior remain owned by their current routes. No wildcard applies
the policy to other documents, APIs, pages, missing routes, or error responses.

### [S2.3] Verification boundary

Configuration tests must prove the exact two Metadata paths for both supported
providers and the correct provider-specific header name. A Route Handler test
must prove both layers of the successful Markdown response, while its existing
feature-disabled test continues to prove not-found before response creation.
Fresh Cloudflare and Vercel builds must pass. A current-worktree Cloudflare HTTP
probe must verify the final serialized responses rather than only inspecting
the configuration object. Actual remote `CF-Cache-Status: HIT` remains a
post-deployment boundary.

## [S3] Out of Scope

- No Production or Preview deployment, push, remote cache purge, crawler
  notification, or remote data mutation.
- No change to sitemap membership, robots rules, Markdown format, Catalog data,
  or agent-friendly feature flags.
- No general-purpose CDN policy framework, cache tags, manual Worker Cache API,
  persistent document store, or caching of unrelated routes.

## Tasks

- [ ] T1: Add provider-specific delivery regressions — acceptance: both Cloudflare and Vercel build configurations assign the browser policy and their own CDN override to exactly the two Metadata paths; the successful Markdown response has both layers without changing its feature-disabled not-found path (covers: S2.1, S2.2, S2.3)
- [ ] T2: Implement one shared path-scoped public-discovery header policy — acceptance: T1 passes, the Markdown response preserves browser revalidation, and discovery content generators plus unrelated header rules remain unchanged (covers: S2.1, S2.2; depends: T1)
- [ ] T3: Verify both delivery outputs — acceptance: focused tests, Wiki lint and typecheck, fresh Cloudflare and Vercel builds, and a current-worktree Cloudflare HTTP probe pass (covers: S2.1, S2.2, S2.3; depends: T2)
