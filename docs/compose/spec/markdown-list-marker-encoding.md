---
feature: markdown-list-marker-encoding
status: delivered
updated: 2026-08-09
branch: codex/fix-markdown-list-marker-encoding
commits: cd7c80076575d0f29204c7a0735337cc18e15f89..703e14886d32e84ac31e72512c251d1fa528c2f3
---

# Markdown List Marker Encoding

## Report

### What was built

The Wiki now declares `Content-Type: text/css; charset=utf-8` for its fingerprinted Cloudflare Static Assets stylesheets through the existing `_headers` delivery contract. The change keeps the current catalog modal cache and `nosniff` headers intact and does not alter Markdown content, parsing, DOM structure, shared CSS, or the intended `✦` marker design.

### Verification

- `pnpm check` — passed all 42 typecheck, lint, test, and module-boundary tasks.
- `pnpm build:cloudflare` — passed all 5 build tasks; the built `_headers` matched its public source, Wrangler parsed both rules, and an actual fingerprinted CSS response returned `Content-Type: text/css; charset=utf-8`.
- Built-browser smoke — searched v53 for 侯小妹, opened the intercepted character modal, and confirmed the computed list marker was `✦`, the document contained no `âœ¦`, and the page had no error overlay or console errors.
- `pnpm build:vercel` — passed all 5 build tasks, confirming the Cloudflare-specific delivery change does not disturb the Vercel build.
- Pre-commit affected gate — passed all 41 tasks and the module-boundary scan of 3,288 production sources.
- Independent review — passed spec compliance, correctness, and codebase consistency with no findings.

### Journey

- Traced `âœ¦` to the UTF-8 bytes for the CSS pseudo-element marker `✦` being decoded as Windows-1252; source data, generated JSON, modal JSON, and Markdown rendering remained valid UTF-8.
- Confirmed the Cloudflare stylesheet body retained the correct bytes while its response omitted a charset, locating the defect at the Static Assets response boundary.
- Rejected parser/data rewrites and CSS escape workarounds because they either targeted the wrong layer or were normalized back to a literal glyph by the build pipeline.
- Reused the Wiki's existing `_headers` contract and proved the result against the built response and the same v53 modal flow shown in the report.

## [S1] Problem

Cloudflare serves the built Wiki stylesheet as `text/css` without an explicit charset. The stylesheet contains the non-ASCII decorative Markdown list marker `✦`; clients that do not infer UTF-8 decode its bytes as Windows-1252 and render `âœ¦` before every list item. Character source data, generated JSON, modal JSON, and the Markdown parser output remain valid UTF-8.

## [S2] Design

Declare `Content-Type: text/css; charset=utf-8` for `/_next/static/css/*` through the Wiki's existing Cloudflare Static Assets `_headers` contract. Keep the Markdown source, React render tree, shared styles, list spacing, marker glyph, links, and copy behavior unchanged. The Cloudflare build must copy the rule into its client asset output, and a built local Cloudflare preview must return the charset-qualified media type while rendering the marker as `✦` with no `âœ¦` text.

## [S3] Out of Scope

Do not rewrite character data, normalize mojibake in application code, change Markdown parsing, alter list visuals or DOM structure, change Vercel delivery behavior, deploy the result, or broaden static-asset caching policy.

## Tasks

- [x] T1: Add the CSS charset rule to the existing Cloudflare Static Assets header contract — acceptance: built `/_next/static/css/*` responses declare `text/css; charset=utf-8` without changing the current modal cache rule (covers: S2)
- [x] T2: Verify the built Cloudflare surface and affected character Markdown — acceptance: the build copies the header rule, a local built response exposes the qualified content type, and the v53 侯小妹 list marker renders as `✦` without `âœ¦` (covers: S2; depends: T1)
