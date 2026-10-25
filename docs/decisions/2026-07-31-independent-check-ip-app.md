# ADR: Add an independent Check IP Vercel app

> Status: Amended by [Check IP on Cloudflare](./2026-08-04-check-ip-vinext-cloudflare.md), which adds Workers and moves the Production domain to `daoyuan-check-ip`. Badge semantics/routes/safety boundaries remain; Vercel-only hosting and original domain ownership no longer apply.
>
> Date: 2026-07-31.
>
> Specification: [project structure](../architecture/project-structure.md).

## Context

WAF on `daoyuan.mayuworld.com` may redirect visitors to `status.mayuworld.com`. A third-party IP badge only observes proxy routing to that third-party domain, not the visitor's `mayuworld.com` rule. The status page needs a dynamic SVG served directly by a subdomain of `mayuworld.com`.

This capability has no ownership relationship with Wiki/Workshop/Scripts pages, authentication, data or Multi-Zone routes. The original lack of a second consumer was a packaging rationale, not a delivery constraint; the [capability-package decision](./2026-10-24-capability-packages-and-domain-consolidation.md) supersedes that rationale. Target `@daoyuan/ip-badge` owns the complete diagnostic parsing/presentation capability and tests. Check IP remains an independent App owning `/`, configured visitor-header/provider binding and deployment. This package target is not implementation evidence.

## Decision

1. Create independent `apps/check-ip`, originally Vercel Project `check-ip`, Production domain `check-ip.mayuworld.com`, local port `3003`.
2. `/` returns a dynamic SVG badge as its sole public service route; do not retain historical localized badge paths.
3. The left panel identifies `mayuworld.com` with a base64 embedded SVG icon on a round white-bordered background. The right distinguishes CN and non-CN exit IPs: non-CN uses a green check/green background, CN amber warning, and detection failure red.
4. Direct Vercel requests use official `@vercel/functions` IP/country data. With a Cloudflare marker, read visitor headers to avoid displaying CDN-origin IP. Those headers are diagnostic only, never trusted security facts.
5. `ipaddr.js` validates/normalizes IPs; `Intl.DisplayNames` supplies the original badge's localized Chinese country names; `badge-maker` produces safe maintainable Shields-style SVG. Locale presentation follows the app's current localization owner.
6. Disable browser/shared CDN caching, allow cross-origin image embedding, set SVG MIME/nosniff/noindex/minimal CSP, and return an explicit failure badge on detection errors.
7. No Cookies, persistence, external geolocation calls, environment variables, or cross-app imports.

## Consequences

The status page embeds `https://check-ip.mayuworld.com/` and observes the exit selected for that domain family. Every image request executes a lightweight function to avoid exposing another visitor's IP through caching. Reusing results for auth/audit/limits would require a separate trusted-proxy/security decision; display logic is not security evidence.
