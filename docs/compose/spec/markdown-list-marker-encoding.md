---
feature: markdown-list-marker-encoding
status: in-progress
updated: 2026-08-09
branch: codex/fix-markdown-list-marker-encoding
commits:
---

# Markdown List Marker Encoding

## Report

## [S1] Problem

Cloudflare serves the built Wiki stylesheet as `text/css` without an explicit charset. The stylesheet contains the non-ASCII decorative Markdown list marker `✦`; clients that do not infer UTF-8 decode its bytes as Windows-1252 and render `âœ¦` before every list item. Character source data, generated JSON, modal JSON, and the Markdown parser output remain valid UTF-8.

## [S2] Design

Declare `Content-Type: text/css; charset=utf-8` for `/_next/static/css/*` through the Wiki's existing Cloudflare Static Assets `_headers` contract. Keep the Markdown source, React render tree, shared styles, list spacing, marker glyph, links, and copy behavior unchanged. The Cloudflare build must copy the rule into its client asset output, and a built local Cloudflare preview must return the charset-qualified media type while rendering the marker as `✦` with no `âœ¦` text.

## [S3] Out of Scope

Do not rewrite character data, normalize mojibake in application code, change Markdown parsing, alter list visuals or DOM structure, change Vercel delivery behavior, deploy the result, or broaden static-asset caching policy.

## Tasks

- [ ] T1: Add the CSS charset rule to the existing Cloudflare Static Assets header contract — acceptance: built `/_next/static/css/*` responses declare `text/css; charset=utf-8` without changing the current modal cache rule (covers: S2)
- [ ] T2: Verify the built Cloudflare surface and affected character Markdown — acceptance: the build copies the header rule, a local built response exposes the qualified content type, and the v53 侯小妹 list marker renders as `✦` without `âœ¦` (covers: S2; depends: T1)
