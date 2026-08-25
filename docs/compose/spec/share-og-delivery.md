---
feature: share-og-delivery
status: delivered
updated: 2026-08-25
branch: dev-cf
commits: c7eba99efca7717d7e6e82bff8dbee4e6975b83b..987dd07aafbaaada8b23a797f12dbc6975561ccf
---

# Share OG Delivery

## Report

**What was built** — Direct and short share routes now provide their canonical
public path to one shared metadata projection. The resulting document exposes
a canonical link and complete website Open Graph identity, including
`og:url`, `og:type`, site name, and a typed 1200x630 PNG, while short-share
metadata continues to exclude the stored message and selected fragment.

The generated robots policy retains the general `/api/` exclusion and adds the
specific public `/api/og` allow rule. Successful OG images now use the existing
provider abstraction for a one-hour CDN freshness window while browsers
revalidate; every 400, 404, and caught 500 response is explicitly `no-store`
for both layers. No image layout, route URL, persistence contract, remote state,
or deployment was changed.

**Verification** — The regression set first failed with seven missing-contract
assertions, then passed with 31/31 tests. The expanded related set passed 8
files / 51 tests. `pnpm --filter @daoyuan/wiki lint`,
`pnpm --filter @daoyuan/wiki typecheck`, and
`pnpm --filter @daoyuan/wiki build:cloudflare` passed. A current-worktree local
Cloudflare HTTP probe verified serialized robots rules, canonical and complete
OG tags, the successful two-layer cache policy, and two-layer `no-store` on a
404. The implementation pre-commit gate passed 24/24 tasks, including 236 Wiki
test files / 1,583 passing tests (34 skipped) and module boundaries across
3,460 production sources. Independent review of
`c7eba99efca7717d7e6e82bff8dbee4e6975b83b..987dd07aafbaaada8b23a797f12dbc6975561ccf`
found no spec, correctness, or codebase-consistency findings.

**Journey log** — (1) Production diagnosis separated three cooperating causes:
incomplete page metadata, robots blocking the public image, and repeated
uncached image rendering. (2) An existing port-3000 listener belonged to a
different checkout and exposed stale behavior; isolated port-3100 probes were
used for the reviewed build and the process was stopped afterward. (3) Passing
headers through `ImageResponse` options preserved the existing renderer while
making the final HTTP response policy observable. (4) Real Production CDN
`HIT`/`Age` remains a post-deployment read-only verification boundary.

## [S1] Problem

Production share pages publish an OG image URL but do not publish the complete
Open Graph identity of the shared resource: `og:type` and `og:url` are absent,
and there is no canonical URL. The public image URL is also covered by the
site-wide `/api/` robots exclusion, so standards-compliant crawlers may refuse
to fetch the preview image even though `/api/og` is intentionally public.

Successful `/api/og` requests currently use a browser revalidation policy with
no provider CDN freshness window. Each cache miss therefore repeats the
expensive font loading, dataset lookup, JSX layout, Satori rendering, and PNG
encoding path. Invalid, missing, and failed image requests also lack an
explicit non-cacheable error contract.

## [S2] Design

### [S2.1] Complete share-page metadata

Both direct and short share pages continue to resolve their existing share
landing result through the owning route. The route also supplies its canonical
public path to the shared metadata projection. The projection emits a canonical
link and a complete website Open Graph object containing the canonical URL,
site name, title, description, and typed 1200x630 PNG image. Twitter continues
to use the same public image.

Short-share canonical URLs contain only the normalized share identifier and
never expose the stored message or selected fragment. Direct-share canonical
URLs preserve the request query that defines that public resource. Relative
paths continue to resolve through the root layout's provider-aware
`metadataBase`.

### [S2.2] Public crawler boundary

The generated robots policy continues to disallow `/api/` generally, but adds
the more specific `/api/og` allow rule. No other API route becomes crawlable.

### [S2.3] Provider-aware image response policy

Every successful image response supplies two explicit cache layers through the
existing provider cache-header abstraction: browsers must revalidate, while
the active CDN may reuse a rendered image for one hour. The finite window
substantially removes repeated rendering while bounding how long a short-share
image can outlive its backing 30-day share record.

All expected 4xx responses and unexpected 5xx responses use one shared error
response helper and are explicitly `no-store` for both browser and active CDN.
The renderer, share lookup, expired-image fallback, and existing route URL stay
unchanged.

## [S3] Out of Scope

- No Production deployment, cache purge, log drain, database/R2 write, or other
  remote mutation.
- No redesign of the rendered image, pre-generation pipeline, persistent image
  store, new CDN, or share-expiration migration.
- No relaxation of robots rules for API routes other than `/api/og`.

## Tasks

- [x] T1: Add metadata regressions for direct and short share routes — acceptance: generated metadata exposes a canonical URL plus complete website Open Graph identity, and short metadata contains no stored message or fragment (covers: S2.1)
- [x] T2: Add robots and OG response-policy regressions — acceptance: `/api/og` is specifically allowed while `/api/` remains disallowed; successful images expose browser and provider CDN policies; every tested 4xx/5xx response is `no-store` (covers: S2.2, S2.3)
- [x] T3: Implement the shared metadata projection and provider-aware OG response policy — acceptance: T1 and T2 pass without changing rendering content or public route shape (covers: S2.1, S2.2, S2.3; depends: T1, T2)
- [x] T4: Verify the Wiki delivery boundary — acceptance: focused tests, Wiki typecheck and lint, and a fresh Cloudflare build pass (covers: S2.1, S2.2, S2.3; depends: T3)
