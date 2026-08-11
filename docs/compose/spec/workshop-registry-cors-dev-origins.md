---
feature: workshop-registry-cors-dev-origins
status: delivered
updated: 2026-08-11
branch: compose/tavern-embed-image-switch
commits: 89d9e5acd..6cdf34ce8
---

# Workshop Registry CORS Dev Origins

## Report

**What was built** — The preview-target CORS policy in
`sync-public-bucket-cors` now allows `GET` from the canonical
`https://preview.daoyuan.mayuworld.com` plus the local workshop dev origins
`http://127.0.0.1:3001` and `http://localhost:3001`; the production target keeps
its canonical-only allowlist. The plan/apply/exact-readback flow and fail-closed
fingerprint comparison are unchanged. The runtime (`workshop-cloudflare-runtime.md`
§5.2) and vinext migration spec (§6.3) record the dev-origin exception. The
preview bucket policy was applied and readback-verified; the stale Vercel Blob
origin in the local `.env.local` was replaced with the canonical
`https://workshop-objects.preview.daoyuan.mayuworld.com`.

**Verification** — PASS — `pnpm vitest run tooling/storage/sync-public-bucket-cors.test.ts`:
7/7 tests (target mapping with 3 preview origins, multi-origin Wrangler decode,
plan/apply/readback with the extended list). PASS — `pnpm --filter @daoyuan/workshop typecheck`
(all 4 tsconfigs). PASS — eslint on the two changed tooling files. PASS —
`pnpm exec tsx tooling/storage/sync-public-bucket-cors.ts preview --apply` (the
`pnpm run ... -- --apply` spelling forwards the stray `--` to the tool) reports
`VERIFIED`, i.e. exact remote readback of the 3-origin policy. PASS — curl on the
preview Index: `Origin: http://127.0.0.1:3001` and `http://localhost:3001` return
the matching `access-control-allow-origin`, the canonical preview origin keeps its
allowance, and `http://127.0.0.1:3000` (wiki dev) stays unallowed. PASS —
independent review: spec compliance, correctness, and consistency all PASS, no
critical finding.

**Journey log** —

1. The index fetch was not a dev-only regression: `workshop-objects.preview...`
   responds 200 with no ACAO header for any non-allowed origin, while the OPTIONS
   preflight proves the canonical origin is already allowed — the allowlist, not
   CORS presence, was the gap.
2. A client- or route-side fix was impossible without breaking the trust root:
   `resolveAuthenticatedIndexUrl` pins the Index URL to the descriptor
   `contentBaseUrl`, which the signed descriptor and the build trust root must
   match exactly — the bucket allowlist is the only correct seam.
3. `.env.local` still carried the retired Vercel Blob origin
   (`53mhsy6kfznbl2nb.public.blob.vercel-storage.com`); only the Blob origin was
   stale — `PUBLIC_SITE_ORIGIN`/`DAOYUAN_AUTH_ORIGIN` at `127.0.0.1:3000` match
   the `.env.example` multi-zone dev template and the equality contract in
   `cloudflare-environment.ts`, so they were kept. The canonical local dev path
   remains `pnpm dev:workshop:cloudflare`.

## [S1] Problem

The consumer registry browser session verifies and loads the signed public Index
from the environment's public R2 custom domain — `contentBaseUrl` is pinned to
`https://workshop-objects.preview.daoyuan.mayuworld.com` by the build trust root,
and the descriptor's `contentBaseUrl` must match it exactly. Local dev shares the
real preview R2 buckets by design (`workshop-dev-preview-environment`), so the
workshop zone served at `http://127.0.0.1:3001` must read that Index cross-origin.

The preview bucket CORS policy allows only the canonical
`https://preview.daoyuan.mayuworld.com` origin, so every browser fetch of the Index
from `http://127.0.0.1:3001` is blocked: `No 'Access-Control-Allow-Origin' header`
plus `net::ERR_FAILED 200 (OK)`. The directory page's pinned consumer projections
then stay in their registry-unavailable state instead of loading the preview
registry content.

## [S2] Design

- Extend the preview target's desired CORS policy in
  `apps/workshop/tooling/storage/sync-public-bucket-cors.ts` to allow `GET` from
  the canonical `https://preview.daoyuan.mayuworld.com` **and** the local workshop
  dev origins `http://127.0.0.1:3001` and `http://localhost:3001`.
- Each target configures an explicit `origins` list; the production target keeps
  its canonical-only list (`https://daoyuan.mayuworld.com`) and no production
  bucket is touched.
- The existing plan/apply/exact-readback flow, fail-closed fingerprint comparison,
  and explicit `--apply` gate stay unchanged; only the desired origins list per
  target changes.
- Registry trust, descriptor URLs, the client fetch flow, SSR rendering, and the
  wiki's server-side `/workshop-static/*` proxy are unchanged.
- Public content is content-addressed and immutable; CORS only gates browser JS
  reads, so dev origins add no material exposure.

## [S3] Out of Scope

- Changing the production bucket CORS policy.
- Changing the snapshot client, descriptor/index schemas, object keys, or the
  trust root contract (the browser must fetch the Index from `contentBaseUrl`).
- Adding dev origins for the wiki (3000) or scripts (3002) zones: neither fetches
  registry content from the browser.
- The `favicon.ico` 404 console noise: no zone ships an icon asset, and inventing
  brand artwork is a product decision.

## Tasks

- [x] T1: Extend the preview CORS desired policy with local dev origins and update
  regression tests — acceptance: `publicBucketCorsTarget('preview')` resolves to
  the preview bucket with the three origins, production resolves canonical-only,
  multi-origin Wrangler output decodes, and plan/apply/readback behavior still
  holds with the extended list (covers: S2)
- [x] T2: Amend the architecture documents — acceptance:
  `workshop-cloudflare-runtime.md` §5.2 and
  `workshop-vinext-cloudflare-migration-spec.md` §6.3 record that the preview
  bucket additionally allows the local dev origins (covers: S2)
- [x] T3: Apply and verify the preview policy — acceptance: after explicit
  authorization, `sync:public-cors:preview --apply` reports `VERIFIED`, and an
  `Origin: http://127.0.0.1:3001` request to the preview Index returns
  `access-control-allow-origin: http://127.0.0.1:3001` (covers: S2; depends: T1)
- [x] T4: Run repository verification and independent review — acceptance:
  relevant unit tests, typecheck, and lint pass, the review finds no critical
  issue, and the feature document is finalized (covers: S2; depends: T1, T2, T3)
