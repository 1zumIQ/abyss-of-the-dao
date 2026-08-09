---
feature: static-assets-response-contract
status: delivered
updated: 2026-08-09
branch: codex/fix-markdown-list-marker-encoding
commits: 5b31ac1b77348053543ed67c747079deba4186a4..f6397c6f6df6d05eacfe965fbef67b0629f3e6b0
---

# Static Assets Response Contract

## Report

### What was built

All three Cloudflare delivery units now own complete Static Assets response-header
contracts: direct assets retain their `X-Daoyuan-Zone` identity, fingerprinted
framework assets are cached for one year as immutable, and Unicode-bearing Wiki and
Workshop stylesheets explicitly declare UTF-8. Wiki pre-framework responses reuse one
zone-header helper, and missing internal assets recognize percent-encoded RFC 3986
unreserved path bytes without decoding reserved separators. The manual Wiki Wrangler
build now delegates to the shared build orchestration, so Catalog modal assets cannot
drift from the generated manifest.

### Verification

- Targeted Wiki provider tests — 23/23 passed, covering static misses, zone headers,
  image success/error responses, and encoded-path boundaries.
- `pnpm check` — passed all 42 typecheck, lint, test, and module-boundary tasks.
- `pnpm build:cloudflare`, the explicit Check IP Cloudflare build, and
  `pnpm build:vercel` — passed; the manual `cf:build:preview` path also passed and
  produced 774 valid content-addressed Catalog modal JSON assets.
- Local Wrangler response matrix — Wiki, Workshop, and Check IP fingerprinted assets
  returned immutable caching and the correct zone; Wiki and Workshop CSS returned
  `text/css; charset=utf-8`; Wiki literal and encoded-unreserved internal misses
  returned the same empty `404 no-store` response.
- Built-browser smoke — Workshop loaded without an error overlay or console errors,
  and the Unicode README disclosure marker computed to `▾` rather than mojibake.
- Pre-commit affected gate — passed all 41 tasks and the module-boundary scan of 3,289
  production sources.
- Independent review — passed spec compliance, correctness/security, and codebase
  consistency with no findings.

### Journey

- Audited the built and remote Static Assets surface across Wiki, Workshop, and Check
  IP instead of limiting the investigation to the original Markdown stylesheet.
- Found that a checked-in Wiki `_headers` file suppressed vinext's generated immutable
  rule, while Workshop shipped two additional raw Unicode CSS pseudo-elements without
  an explicit production charset.
- Compared direct Static Assets responses with Worker/Next responses and restored the
  delivery-unit zone identity at both the declarative header boundary and Wiki's
  pre-framework response builders.
- Reproduced encoded-unreserved asset misses returning a `200` app shell, then matched
  Cloudflare's canonical equivalence without changing path segmentation through `%2F`.
- Traced a second build-orchestration fork that omitted modal synchronization and
  removed it by reusing the existing `runWikiBuild` entry point.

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

- [x] T1: Restore the Wiki Static Assets header contract — acceptance: built Wiki fingerprinted CSS, JavaScript, and fonts are one-year immutable; CSS declares UTF-8; direct static responses identify the Wiki zone; the Catalog modal rule is unchanged (covers: S2)
- [x] T2: Complete the Workshop and Check IP Static Assets header contracts — acceptance: each built delivery unit preserves immutable fingerprinted assets and its zone header, and Workshop CSS containing visible Unicode declares UTF-8 (covers: S2)
- [x] T3: Align missing Wiki asset matching with Static Assets canonical paths — acceptance: literal and unreserved-percent-encoded `/_next/static` and `/_daoyuan` misses return the same empty `404 no-store`, while encoded reserved separators remain outside the match (covers: S2)
- [x] T4: Unify the Wiki pre-framework response zone header — acceptance: existing asset-boundary 404, registry, optimized image, and image error responses identify the Wiki zone without changing their status, body, cache, content type, CORS, or security headers (covers: S2)
- [x] T5: Unify the manual Wiki Cloudflare build pipeline — acceptance: it delegates to the shared Wiki build orchestration, including modal-asset synchronization, instead of maintaining a partial command sequence (covers: S2)
- [x] T6: Verify builds and real Static Assets responses — acceptance: repository checks and both platform builds pass, local Wrangler probes satisfy the representative success and missing-asset contracts, generated modal assets are present, and the affected Unicode CSS renders without mojibake (covers: S2; depends: T1, T2, T3, T4, T5)
