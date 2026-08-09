---
feature: static-assets-response-contract
status: in-progress
updated: 2026-08-09
branch: codex/fix-markdown-list-marker-encoding
commits:
---

# Static Assets Response Contract

## Report

## [S1] Problem

Cloudflare Workers Static Assets serves matching files before the vinext Worker, so
`next.config.mjs` response headers do not apply. The migration left three observable
contract gaps:

- a checked-in Wiki `_headers` file suppresses vinext's generated immutable-cache
  rule, so fingerprinted `/_next/static/**` CSS, JavaScript, and fonts are returned
  with Cloudflare's `must-revalidate` default instead of Next's one-year immutable
  policy;
- Workshop stylesheets contain visible non-ASCII generated content such as `✓` and
  `▾`, but their Static Assets responses do not declare UTF-8 and therefore retain
  the same decoding risk as the Wiki Markdown marker;
- existing static assets bypass the delivery-unit `X-Daoyuan-Zone` header, while
  Wiki responses returned by its custom pre-framework asset boundaries bypass the
  same catch-all Next header;
- Static Assets treats percent-encoded unreserved path bytes as equivalent when an
  asset exists, but an encoded missing `/%5Fnext/**` or `/%5Fdaoyuan/**` request
  reaches the Worker without that canonicalization and escapes the missing-asset
  boundary as a `200 text/html` application shell.
- the manual Wiki Cloudflare build command runs only the catalog-data public sync
  before `vinext build`, bypassing the modal-asset sync used by every other Wiki
  build path; a clean checkout can therefore produce an artifact whose generated
  modal manifest points to files that were never copied into Static Assets.

## [S2] Design

Each Cloudflare delivery unit owns a complete `_headers` contract in its `public/`
directory. Apply the delivery unit's `X-Daoyuan-Zone` value to every direct static
response, preserve one-year immutable caching for its fingerprinted Next/vinext
asset namespace, and declare `text/css; charset=utf-8` for fingerprinted CSS. Keep
Wiki's existing immutable Catalog modal rule unchanged. Rules may overlap because
Cloudflare composes headers from every matching `_headers` rule.

Do not route all static files through Worker code. For the Wiki's existing custom
pre-framework responses, reuse one app-local zone-header definition across the
not-found, character-registry, and image response builders so every response that
intentionally bypasses the vinext handler retains the Wiki zone identity.

Match missing Wiki internal assets using the same safe path equivalence as Static
Assets: decode percent-encoded RFC 3986 unreserved ASCII bytes before checking the
private prefixes. Preserve encoded reserved bytes such as `%2F`, because decoding
them would change path segmentation and would exceed Static Assets' observed
canonical behavior.

Validate the built artifacts through actual local Wrangler responses. Representative
fingerprinted CSS, JavaScript, and font responses must be immutable and carry the
correct zone; CSS must additionally declare UTF-8. Missing Wiki static assets must
remain `404 no-store` and carry the Wiki zone, including percent-encoded unreserved
spellings of the internal prefixes. Non-fingerprinted public assets retain
Cloudflare's revalidation default unless they already have a narrower explicit
contract.

Keep one Wiki build pipeline. The manual Wrangler command must delegate to the same
`runWikiBuild` orchestration as local and Workers Builds so catalog data and modal
assets are synchronized before either provider build.

## [S3] Out of Scope

Do not change route ownership, Worker-first routing, application-page caching,
non-fingerprinted public-asset caching, Markdown/CSS visuals, JSON payloads, Vercel
response behavior, Cloudflare resources, CDN cache contents, deployment, or purge
remote caches.

## Tasks

- [ ] T1: Restore the Wiki Static Assets header contract — acceptance: built Wiki fingerprinted CSS, JavaScript, and fonts are one-year immutable; CSS declares UTF-8; direct static responses identify the Wiki zone; the Catalog modal rule is unchanged (covers: S2)
- [ ] T2: Complete the Workshop and Check IP Static Assets header contracts — acceptance: each built delivery unit preserves immutable fingerprinted assets and its zone header, and Workshop CSS containing visible Unicode declares UTF-8 (covers: S2)
- [ ] T3: Align missing Wiki asset matching with Static Assets canonical paths — acceptance: literal and unreserved-percent-encoded `/_next/static` and `/_daoyuan` misses return the same empty `404 no-store`, while encoded reserved separators remain outside the match (covers: S2)
- [ ] T4: Unify the Wiki pre-framework response zone header — acceptance: existing asset-boundary 404, registry, optimized image, and image error responses identify the Wiki zone without changing their status, body, cache, content type, CORS, or security headers (covers: S2)
- [ ] T5: Unify the manual Wiki Cloudflare build pipeline — acceptance: it delegates to the shared Wiki build orchestration, including modal-asset synchronization, instead of maintaining a partial command sequence (covers: S2)
- [ ] T6: Verify builds and real Static Assets responses — acceptance: repository checks and both platform builds pass, local Wrangler probes satisfy the representative success and missing-asset contracts, generated modal assets are present, and the affected Unicode CSS renders without mojibake (covers: S2; depends: T1, T2, T3, T4, T5)
